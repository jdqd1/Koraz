import { sql } from "kysely";
import type { DatabaseClient } from "./db/database.js";
import { BankFolderSchema, BankImportSchema } from "@cediah/contracts";

export async function manageBank(db: DatabaseClient, body: unknown) {
  const folder = BankFolderSchema.safeParse(body);
  const batch = BankImportSchema.safeParse(body);
  if (!folder.success && !batch.success) return null;
  return db.transaction().execute(async (tx) => {
    // Serialize catalog changes and overlapping imports across API processes.
    await sql`select pg_advisory_xact_lock(510051)`.execute(tx);
    if (batch.success) {
      const { subject, topic, questions } = batch.data;
      const result =
        await sql`with incoming as (select value as q from jsonb_array_elements(${JSON.stringify(questions)}::jsonb)),
   occupied as (select b.question->>'prompt' as prompt from bank_locations l join bank_items b using(id)
      where l.subject=${subject} and l.topic=${topic})
   insert into bank_items(source_subjects,topic,question,archived)
   select array[${subject}]::text[],${topic},q,false from incoming
   where exists(select from bank_folders where subject=${subject} and topic=${topic}
                union all select from bank_locations where subject=${subject} and topic=${topic})
   and not exists(select from occupied join incoming on lower(prompt)=lower(q->>'prompt')) returning id`.execute(tx);
      return result.rows.length === questions.length;
    }
    if (!folder.success) return false;
    const { action, subject, topic, name } = folder.data;
    const labels = sql`(select subject,topic from bank_folders union select subject,topic from bank_locations) f`;
    const exists = async (s: string, t: string) =>
      !!(
        await sql`select 1 from ${labels} where lower(subject)=lower(${s}) and (${t}='' or lower(topic)=lower(${t})) limit 1`.execute(
          tx,
        )
      ).rows.length;
    if (action === "create") {
      if ((await exists(subject, topic)) || (topic && !(await exists(subject, "")))) return false;
      await sql`insert into bank_folders values(${subject},''),(${subject},${topic}) on conflict do nothing`.execute(
        tx,
      );
      return true;
    }
    if (!(await exists(subject, topic))) return false;
    const affected = sql`select id from bank_locations where subject=${subject} and (${topic}='' or topic=${topic})`;
    if (action === "remove") {
      if ((await sql`select 1 from bank_locations where id in (${affected}) limit 1`.execute(tx)).rows.length)
        return false;
      const result = await sql`delete from bank_folders where subject=${subject} and topic=${topic}
     and (${topic}<>'' or not exists(select from bank_folders where subject=${subject} and topic<>'')) returning subject`.execute(
        tx,
      );
      return !!result.rows.length;
    }
    if (
      !name ||
      (name.toLowerCase() !== (topic || subject).toLowerCase() &&
        (await exists(topic ? subject : name, topic ? name : "")))
    )
      return false;
    if (topic) {
      // A multi-subject guide shares its topics. Do not rename them in other subjects.
      if (
        (
          await sql`select 1 from bank_items where id in (${affected}) and cardinality(source_subjects)>1 limit 1`.execute(
            tx,
          )
        ).rows.length
      )
        return false;
      await sql`update bank_items set topic=case when topic=${topic} or topic='' then ${name} else topic end,
   source_topics=array_replace(source_topics,${topic},${name}),version=version+1 where id in (${affected})`.execute(tx);
      await sql`update bank_folders set topic=${name} where subject=${subject} and topic=${topic}`.execute(tx);
    } else {
      await sql`update bank_items set subject_id=null,topic=coalesce(nullif(topic,''),'Sin tema'),
   source_subjects=case when cardinality(source_subjects)>0 then array_replace(source_subjects,${subject},${name}) else array[${name}]::text[] end,
   version=version+1 where id in (${affected})`.execute(tx);
      await sql`update bank_folders set subject=${name} where subject=${subject}`.execute(tx);
    }
    return true;
  });
}
