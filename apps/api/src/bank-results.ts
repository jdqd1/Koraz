import { flashcardCollectionSql } from "./flashcards.js";
import type { Pool } from "pg";
import { createHash } from "node:crypto";

// The first non-omitted exam response is one vote. An exam set has a separate key.
export const summary =
  "id,title,mode,completed_at as date,seconds,answered,correct,omitted,question_keys is not null as reviewable";

export async function review(pool: Pool, owner: string, id: string) {
  const { rows } = await pool.query(
    `
 with exam as (select * from question_bank_exams where user_id=$1 and id=$2 and question_keys is not null)
 select k.ord,e.mode,r.question,r.image,r.topics,r.subjects,e.choices[k.ord] as choice, e.outcomes ? k.key as graded,
 case when t.participants-(v.key is not null)::int >= 10 then
   round(100*(t.points-coalesce(v.score,0))/(t.participants-(v.key is not null)::int))::int end as peers
 from exam e cross join lateral unnest(array_append(e.question_keys,e.cohort)) with ordinality k(key,ord)
 left join bank_revisions r on r.key=k.key
 left join bank_totals t on t.key=k.key
 left join bank_votes v on v.user_id=e.user_id and v.key=k.key order by k.ord`,
    [owner, id],
  );
  if (!rows.length) return null;
  const average = rows.pop()!.peers;
  const cards = rows.filter((r) => r.graded && r.question.bankItemId && r.question.card).length;
  const decks = cards
    ? (
        await pool.query<{ deck: string }>(
          "select distinct deck from study_flashcards where user_id=$1 and source_id is null and enrollment_id is null and deck is not null order by deck",
          [owner],
        )
      ).rows.map((row) => row.deck)
    : [];
  return {
    average,
    cards,
    decks,
    items: rows.map((r) => ({
      prompt: r.question.prompt,
      ...(!r.graded ? { options: [], explanation: "" } : {
        moreImages: r.question.moreImages,
        explanationImages: r.mode === "study" ? r.question.explanationImages : undefined,
        difficulty: r.question.difficulty,
        rationales: r.mode === "study" ? r.question.rationales : undefined,
        links: r.question.links,
        options: r.question.options,
        correctOptionIndex: r.question.correctOptionIndex,
        explanation: r.mode === "study" ? r.question.explanation ?? "" : "",
        image: r.image ?? undefined,
      }),
      subjects: r.subjects,
      topics: r.topics,
      choice: r.choice,
      peers: r.peers,
    })),
  };
}

export async function finish(pool: Pool, owner: string, id: string, answers: (number | null)[], paid: boolean) {
  const c = await pool.connect();
  try {
    await c.query("begin");
    const session = (
      await c.query<{ keys: string[]; mode: string; checked: Record<string, number | null> }>(
        "select keys,mode,checked from bank_sessions where user_id=$1 and id=$2 for update",
        [owner, id],
      )
    ).rows[0];
    if (!session) {
      const prior = await c.query(`select ${summary} from question_bank_exams where user_id=$1 and id=$2`, [owner, id]);
      await c.query("commit");
      return prior.rows[0];
    }
    const { keys, mode, checked } = session;
    const invalid = async () => {
      await c.query("rollback");
      return null;
    };
    if (keys.length !== answers.length) return await invalid();
    const { rows } = await c.query(
      `select b.revision,b.question from bank_items b
     where revision=any($1) and not archived and not source_hidden and ($2 or not source_paid)
     order by revision for share`,
      [keys, paid],
    );
    if (rows.length !== keys.length) return await invalid();
    const available = new Map(rows.map((q) => [q.revision, q.question]));
    const outcomes: Record<string, boolean> = {};
    let correct = 0,
      omitted = 0;
    for (const [i, key] of keys.entries()) {
      const q = available.get(key);
      const answer = answers[i]!;
      if (!q || ((mode === "study" || key in checked) && (checked[key] ?? null) !== answer)) return await invalid();
      if (answer === null && !(key in checked)) {
        omitted++;
        continue;
      }
      if (answer !== null && answer >= q.options.length) return await invalid();
      outcomes[key] = answer === q.correctOptionIndex;
      if (outcomes[key]) correct++;
    }
    const cohort =
      mode === "exam"
        ? "exam:" +
          createHash("sha256")
            .update([...keys].sort().join(""))
            .digest("hex")
        : null;
    await c.query(
      `insert into bank_revisions(key,question,image,subjects,topics)
     select revision,case when question ? 'card' then question||jsonb_build_object('bankItemId',b.id) else question end,image,case when s.id is null then source_subjects else array[s.name] end,
       case when cardinality(source_topics)>0 then source_topics else array[b.topic] end
     from bank_items b left join subjects s on s.id=b.subject_id where revision=any($1)
     order by revision on conflict do nothing`,
      [keys],
    );
    const result = await c.query(
      `with finished as (
     delete from bank_sessions where user_id=$1 and id=$2 returning *)
     insert into question_bank_exams(user_id,id,title,mode,completed_at,seconds,answered,correct,outcomes,omitted,question_keys,choices,cohort)
     select user_id,id,title,mode,clock_timestamp(),greatest(0,extract(epoch from clock_timestamp()-started_at)::int),
       cardinality(keys),$3,$4,$5,keys,$6,$7 from finished returning ${summary}`,
      [owner, id, correct, outcomes, omitted, answers, cohort],
    );
    await c.query(
      `insert into bank_progress as p(user_id,key,last,correct,incorrect)
     select $1,key,value::boolean,value::boolean,not value::boolean from jsonb_each_text($2) order by key
     on conflict(user_id,key) do update set last=excluded.last,correct=p.correct or excluded.correct,
     incorrect=p.incorrect or excluded.incorrect`,
      [owner, outcomes],
    );
    if (cohort) {
      await c.query(
        `insert into bank_votes(user_id,key,score)
       select $1,key,score from (
         select key,value::boolean::int as score from jsonb_each_text($2)
         union all select $3::text,$4::numeric/$5::int
       ) votes order by key on conflict do nothing`,
        [owner, outcomes, cohort, correct, keys.length],
      );
    }
    await c.query("commit");
    return result.rows[0];
  } catch (error) {
    await c.query("rollback");
    throw error;
  } finally {
    c.release();
  }
}

// Stable personal card identity across exams, question edits and concurrent retries.
export async function addCards(pool: Pool, owner: string, id: string, deck: string, paid: boolean) {
  const result = await pool.query(
    `with exam as (
 select question_keys, outcomes from question_bank_exams where user_id=$1 and id=$4 and question_keys is not null
 ), candidates as (
 select distinct on (lower(question#>>'{card,front}'),lower(question#>>'{card,back}'))
   (question->>'bankItemId')::uuid as id,
   question#>>'{card,front}' as front,question#>>'{card,back}' as back
 from exam cross join lateral unnest(question_keys) with ordinality k(item_key,ord)
 join bank_revisions on key=k.item_key
 where outcomes ? k.item_key and question ? 'card' and question ? 'bankItemId'
 order by lower(question#>>'{card,front}'),lower(question#>>'{card,back}'),key
 ), inserted as (
 insert into study_flashcards(user_id,bank_item_id,deck,front,back)
 select $1,c.id,$3,c.front,c.back from candidates c where not exists(
   select from (${flashcardCollectionSql}) f where lower(trim(f.front))=lower(trim(c.front)) and lower(trim(f.back))=lower(trim(c.back))
 ) order by c.id on conflict do nothing returning id
 ) select count(*)::int as added from inserted having exists(select from exam)`,
    [owner, paid, deck, id],
  );
  return result.rows[0];
}
