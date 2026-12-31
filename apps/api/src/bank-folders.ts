import { sql } from "kysely";
import type { DatabaseClient } from "./db/database.js";
import { BankReviewImportSchema, BankUnitSchema, BankFolderSchema, BankImportSchema } from "@cediah/contracts";

import { retainImages } from "./guide-image-cleanup.js";

export async function manageBank(db: DatabaseClient, body: unknown) {
  const reviewed = BankReviewImportSchema.safeParse(body);
  const folder = BankFolderSchema.safeParse(body);
  const batch = BankImportSchema.safeParse(body);
  const unit = BankUnitSchema.safeParse(body);
  if (!reviewed.success && !unit.success && !folder.success && !batch.success) return null;
  return db.transaction().execute(async (tx) => {
    // Serialize catalog changes and overlapping imports across API processes.
    await sql`select pg_advisory_xact_lock(510051)`.execute(tx);
    if (unit.success) {
      const input = unit.data;
      const { subject, action } = input;
      if (action === "createUnit") {
        const result = await sql`insert into bank_units(subject,name) select ${subject},${input.name}
          where exists(select from bank_folders where subject=${subject} union all select from bank_locations where subject=${subject})
          on conflict do nothing`.execute(tx);
        return !!result.numAffectedRows;
      }
      const label = input.unit;
      if (action === "assignUnit") {
        const result = await sql`insert into bank_folders(subject,topic,unit)
          select ${subject},${input.topic},${label} where
          (${label}::text is null or exists(select from bank_units where subject=${subject} and name=${label}))
          and exists(select from bank_folders where subject=${subject} and topic=${input.topic}
            union all select from bank_locations where subject=${subject} and topic=${input.topic})
          on conflict(subject,topic) do update set unit=excluded.unit`.execute(tx);
        return !!result.numAffectedRows;
      }
      const result = action === "renameUnit"
        ? await sql`update bank_units set name=${input.name} where subject=${subject} and name=${label}
          and not exists(select from bank_units where subject=${subject} and name<>${label} and lower(name)=lower(${input.name}))`.execute(tx)
        : await sql`delete from bank_units where subject=${subject} and name=${label}
          and not exists(select from bank_folders where subject=${subject} and unit=${label})`.execute(tx);
      return !!result.numAffectedRows;
    }
    if (reviewed.success) {
      const { items } = reviewed.data;
      const images = items.flatMap(({ image, question }) =>
        image ? [image, ...(question.moreImages ?? [])].map(src => ({ type: "image", attrs: { src } })) : []);
      const root = process.env.GUIDE_IMAGE_DIR;
      if (images.length && (!root || !(await retainImages(tx, root, images)))) return false;
      const result = await sql`with incoming as (
        select * from jsonb_to_recordset(${JSON.stringify(items)}::jsonb)
          as i(subject text,topic text,question jsonb,archived boolean,image text)
      ), targets as (
        select subject,topic from bank_folders union select subject,topic from bank_locations
      )
      insert into bank_items(source_subjects,topic,question,archived,image)
      select array[subject],topic,question,archived,image from incoming
      where not exists (select from incoming i left join targets t using(subject,topic) where t.subject is null)
        and not exists (select from incoming i join bank_locations l using(subject,topic)
          join bank_items b on b.id=l.id where lower(b.question->>'prompt')=lower(i.question->>'prompt'))`.execute(tx);
      return result.numAffectedRows === BigInt(items.length);
    }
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
      const destination = folder.data.unit;
      if (destination && (!topic || !(await sql`select from bank_units where subject=${subject} and name=${destination}`.execute(tx)).rows.length)) return false;
      await sql`insert into bank_folders(subject,topic,unit) values(${subject},'',null),(${subject},${topic},${destination ?? null}) on conflict do nothing`.execute(
        tx,
      );
      return true;
    }
    if (!(await exists(subject, topic))) return false;
    const affected = sql`select id from bank_locations where subject=${subject} and (${topic}='' or topic=${topic})`;
    if (action === "remove") {
      if ((await sql`select 1 from bank_locations where id in (${affected}) limit 1`.execute(tx)).rows.length)
        return false;
      if (!topic && (await sql`select from bank_units where subject=${subject}`.execute(tx)).rows.length) return false;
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
      const destination = folder.data.unit;
      if (destination && !(await sql`select from bank_units where subject=${subject} and name=${destination}`.execute(tx)).rows.length) return false;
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
      if (destination !== undefined) await sql`insert into bank_folders(subject,topic,unit)
        values(${subject},${name},${destination}) on conflict(subject,topic) do update set unit=excluded.unit`.execute(tx);
    } else {
      await sql`update bank_items set subject_id=null,topic=coalesce(nullif(topic,''),'Sin tema'),
   source_subjects=case when cardinality(source_subjects)>0 then array_replace(source_subjects,${subject},${name}) else array[${name}]::text[] end,
   version=version+1 where id in (${affected})`.execute(tx);
      await sql`update bank_units set subject=${name} where subject=${subject}`.execute(tx);
      await sql`update bank_folders set subject=${name} where subject=${subject}`.execute(tx);
    }
    return true;
  });
}
