import type { FastifyInstance, FastifyRequest } from "fastify";
import type { Pool } from "pg";
import { z } from "zod";
import { FlashcardChangeSchema, FlashcardCollectionSchema, nextReview, type FlashcardChange } from "@cediah/contracts";

// Keep a reference, never a copy of subscription content. A changed answer restarts its schedule.
const sources = `
  select i.id, i.title, c->>'id' as card_id, c->>'front' as front, c->>'back' as back,
    coalesce((c->>'memoryVersion')::int, 1) as revision
  from content_items i cross join lateral jsonb_array_elements(i.content->'cards') c
  where i.kind in ('guide','flashcards') and i.status='published' and i.catalog_visibility='catalog'
    and (not i.requires_subscription or $2) and c->>'id' is not null
`;
export const flashcardCollectionSql = `
  select f.id, f.version, f.enrollment_id as "enrollmentId", f.unit_key as "unitKey", f.route_card_id as "routeCardId", f.source_id as "sourceId", f.catalog_card_id is not null as catalog, coalesce(f.source_card_id, f.catalog_card_id) as "sourceCardId",
    coalesce(f.deck, s.title) as deck, coalesce(s.front, f.front) as front, coalesce(s.back, f.back) as back,
    f.added_at as "addedAt", coalesce(s.revision, 1) as revision,
    case when f.revision <> coalesce(s.revision,1) then 0 else f.box end as box,
    case when f.revision <> coalesce(s.revision,1) then now() else f.due_at end as "dueAt"
  from study_flashcards f
  left join (
    ${sources}
      and i.id in (select source_id from study_flashcards where user_id=$1 and source_id is not null)
  ) s on s.id=f.source_id and s.card_id=coalesce(f.source_card_id,f.catalog_card_id)::text
  where f.user_id=$1 and (f.enrollment_id is null or exists (
    select 1 from learning_enrollments e where e.id=f.enrollment_id and e.user_id=$1 and e.status='active'
  )) and (f.source_id is null or s.id is not null)
`;

async function readSelection(pool: Pool, owner: string) {
  const result = await pool.query("select version, excluded from flashcard_review_preferences where user_id=$1", [owner]);
  return result.rows[0] ?? { version: 0, excluded: [] };
}

export async function changeFlashcard(pool: Pool, owner: string, paid: boolean, input: FlashcardChange) {
  if (input.action === "selectDecks") {
    const values = [owner, [...new Set(input.excluded)]];
    const result = input.version === 0
      ? await pool.query(`insert into flashcard_review_preferences(user_id, excluded) values ($1,$2)
          on conflict do nothing returning version, excluded`, values)
      : await pool.query(`update flashcard_review_preferences set excluded=$2, version=version+1
          where user_id=$1 and version=$3 returning version, excluded`, [...values, input.version]);
    return result.rowCount ? { affected: 1, selection: result.rows[0] } : null;
  }
  if (input.action === "createDeck") {
    const result = await pool.query("insert into study_decks(user_id,name) values ($1,$2) on conflict do nothing", [owner, input.deck]);
    return result.rowCount ? { affected: 1 } : null;
  }
  if (input.action === "transferDeck" || input.action === "renameDeck" || input.action === "deleteDeck") {
    const rename = input.action === "renameDeck";
    const client = await pool.connect();
    try {
      await client.query("begin");
      const transfer = input.action === "transferDeck";
      if (transfer) {
        const locked = await client.query(
          "select name from study_decks where user_id=$1 and name in ($2,$3) order by name for update",
          [owner, input.deck, input.name]);
        if (locked.rowCount !== 2) {
          await client.query("rollback");
          return null;
        }
      }
      const keepSource = transfer && !input.merge;
      const deck = keepSource ? null : await client.query(rename
        ? "update study_decks set name=$3 where user_id=$1 and name=$2"
        : "delete from study_decks where user_id=$1 and name=$2",
        rename ? [owner, input.deck, input.name] : [owner, input.deck]);
      const personal = "where user_id=$1 and deck=$2 and enrollment_id is null";
      const cards = await client.query(rename || transfer
        ? "update study_flashcards set deck=$3, version=version+1 " + personal
        : "delete from study_flashcards " + personal,
        rename || transfer ? [owner, input.deck, input.name] : [owner, input.deck]);
      if ((deck && !deck.rowCount) || (!rename && cards.rowCount !== input.count)) {
        await client.query("rollback");
        return null;
      }
      if (!keepSource) {
        await client.query(`update flashcard_review_preferences set version=version+1,
          excluded=case when $3::text is null then array_remove(excluded,$2) else array_replace(excluded,$2,$3) end
          where user_id=$1`, [owner, "personal:" + input.deck, rename ? "personal:" + input.name : null]);
      }
      await client.query("commit");
      return { affected: cards.rowCount ?? 0 };
    } catch (error) {
      await client.query("rollback");
      if ((error as { code?: string }).code === "23505") return null;
      throw error;
    } finally {
      client.release();
    }
  }
  if (input.action === "importGuide") {
    const ids = [...new Set(input.cardIds)];
    const result = await pool.query(`
      with available as (
        ${sources} and i.kind='guide' and i.id=$3 and c->>'id'=any($4::text[])
      ), destination as (
        ${input.create
          ? "insert into study_decks(user_id,name) select $1,$5 where (select count(*) from available)=cardinality($4::text[]) on conflict do nothing returning name"
          : "select name from study_decks where user_id=$1 and name=$5 for update"}
      ), added as (
        insert into study_flashcards(user_id,source_id,catalog_card_id,revision,deck)
        select $1,id,card_id::uuid,revision,name from available cross join destination
        where (select count(*) from available)=cardinality($4::text[])
        on conflict do nothing returning id
      ) select count(*)::int as affected from added having exists(select from destination)
        and (select count(*) from available)=cardinality($4::text[])
    `, [owner, paid, input.sourceId, ids, input.deck]);
    return result.rows[0] ?? null;
  }
  if (input.action === "add") {
    const result = await pool.query(`
      with available as (select * from (${sources}) s where id=$3 and ($4::text is null or card_id=$4)),
      added as (
        insert into study_flashcards (user_id, source_id, source_card_id, revision)
        select $1, id, card_id::uuid, revision from available
        on conflict (user_id,source_id,source_card_id) do nothing returning id
      ) select count(*)::int as affected from added having exists (select 1 from available)
    `, [owner, paid, input.sourceId, input.cardId ?? null]);
    return result.rows[0] ?? null;
  }
  if (input.action === "create") {
    const result = await pool.query(`insert into study_flashcards (user_id,id,deck,front,back)
      values ($1,$2,$3,$4,$5) on conflict(id) do nothing`,
    [owner, input.id, input.deck, input.front, input.back]);
    return result.rowCount ? { affected: 1 } : null;
  }
  const key = [owner, input.id, input.version];
  if (input.action === "remove") {
    const result = await pool.query("delete from study_flashcards where user_id=$1 and id=$2 and version=$3", key);
    return result.rowCount ? { affected: 1 } : null;
  }
  if (input.action === "edit") {
    const result = await pool.query(`update study_flashcards set version=version+1,deck=$4,front=$5,back=$6,
      box=case when front=$5 and back=$6 then box else 0 end,
      due_at=case when front=$5 and back=$6 then due_at else now() end
      where user_id=$1 and id=$2 and version=$3 and source_id is null and enrollment_id is null`,
    [...key, input.deck, input.front, input.back]);
    return result.rowCount ? { affected: 1 } : null;
  }
  const current = await pool.query<{ box: number }>(`${flashcardCollectionSql}
    and f.id=$3 and f.version=$4`, [owner, paid, input.id, input.version]);
  if (!current.rows[0]) return null;
  const next = nextReview(current.rows[0].box, input.recall);
  const result = await pool.query(`update study_flashcards f set box=$6, due_at=now()+$7 * interval '1 minute',
    revision=$5, version=f.version+1 from (${flashcardCollectionSql}) candidate
    where f.id=candidate.id and f.user_id=$1 and f.id=$3 and f.version=$4 and candidate.revision=$5
      and candidate."dueAt" <= now()
    returning f.version, f.box, f.due_at as "dueAt"`,
  [owner, paid, input.id, input.version, input.revision, next.box, next.minutes]);
  return result.rows[0] ? { affected: 1, review: result.rows[0] } : null;
}

const collectionQuery = z.union([z.strictObject({ view: z.literal("catalog"), sourceId: z.uuid().optional() }), z.strictObject({ sourceId: z.uuid().optional(), enrollmentId: z.uuid().optional() }), z.strictObject({ view: z.enum(["status", "selection"]) })]);

export function registerFlashcards(app: FastifyInstance, pool: Pool | undefined,
  authenticate: (request: FastifyRequest) => Promise<string | 401 | 503>,
  canReadPaid: (request: FastifyRequest) => Promise<boolean>) {
  app.route({ url: "/v1/me/flashcards", method: ["GET", "POST"], async handler(request, reply) {
    reply.header("Cache-Control", "private, no-store");
    try {
      const owner = await authenticate(request);
      if (typeof owner === "number") return reply.code(owner).send({ error: "session_unavailable" });
      if (!pool) return reply.code(503).send({ error: "flashcards_unavailable" });
      if (request.method === "GET") {
        const filter = collectionQuery.safeParse(request.query);
        if (!filter.success) return reply.code(400).send({ error: "invalid_request" });
        if ("view" in filter.data) {
          if (filter.data.view === "catalog") {
            const paid = await canReadPaid(request);
            if (!filter.data.sourceId) {
              return (await pool.query(`select i.id,i.title,i.topic,count(*)::int as count
                from content_items i cross join lateral jsonb_array_elements(i.content->'cards') c
                where i.kind='guide' and i.status='published' and i.catalog_visibility='catalog'
                  and (not i.requires_subscription or $1) and c->>'id' is not null
                group by i.id order by i.title,i.id`, [paid])).rows;
            }
            const result = await pool.query(`select card_id as id, front, back, title as deck, revision,
                id as "sourceId", card_id as "sourceCardId", 1 as version, 0 as box, now() as "dueAt"
              from (${sources} and i.kind='guide' and i.id=$1) guide`, [filter.data.sourceId, paid]);
            if (!result.rowCount) return reply.code(404).send({ error: "card_unavailable" });
            return { now: new Date(), cards: result.rows };
          }
          if (filter.data.view === "selection") return readSelection(pool, owner);
          const result = await pool.query(`select now() as "serverNow",min("dueAt") as "nextDueAt" from (${flashcardCollectionSql}) visible
            where not exists (select 1 from flashcard_review_preferences p where p.user_id=$1
              and coalesce("enrollmentId"::text || ':' || "unitKey", case when not catalog then "sourceId"::text end, 'personal:' || deck) = any(p.excluded))`,
            [owner, await canReadPaid(request)]);
          return { now: result.rows[0].serverNow.toISOString(), nextDueAt: result.rows[0].nextDueAt?.toISOString() ?? null };
        }
        const result = await pool.query(`select visible.*, now() as "serverNow" from (${flashcardCollectionSql}
          and ($3::uuid is null or f.source_id=$3) and ($4::uuid is null or f.enrollment_id=$4)) visible order by "dueAt", id`,
        [owner, await canReadPaid(request), filter.data.sourceId ?? null, filter.data.enrollmentId ?? null]);
        const cards = result.rows.map(row => ({ ...row, addedAt: row.addedAt?.toISOString(), dueAt: row.dueAt.toISOString() }));
        const decks = "sourceId" in filter.data || "enrollmentId" in filter.data ? undefined :
          (await pool.query("select name from study_decks where user_id=$1 order by name", [owner])).rows.map(row => row.name);
        const selection = decks ? await readSelection(pool, owner) : undefined;
        return FlashcardCollectionSchema.parse({ decks, selection, now: (result.rows[0]?.serverNow ?? new Date()).toISOString(), cards });
      }
      const parsed = FlashcardChangeSchema.safeParse(request.body);
      if (!parsed.success) return reply.code(400).send({ error: "invalid_request" });
      const { action } = parsed.data;
      const paid = (action === "importGuide" || action === "add" || action === "review") && await canReadPaid(request);
      const result = await changeFlashcard(pool, owner, paid, parsed.data);
      if (!result && action === "selectDecks") return reply.code(409).send({ error: "selection_changed" });
      if (!result) return reply.code(action === "add" ? 404 : 409).send({ error: "card_unavailable" });
      return result;
    } catch {
      request.log.error("Flashcard request failed");
      return reply.code(503).send({ error: "flashcards_unavailable" });
    }
  } });
}
