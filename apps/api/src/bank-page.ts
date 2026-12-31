import type { Pool } from "pg";
import { BankQuerySchema } from "@cediah/contracts";

export async function bankPage(pool: Pool, query: unknown) {
  const parsed = BankQuerySchema.safeParse(query);
  if (!parsed.success) return null;
  const { q, subject, topic, status, origin, sort, page } = parsed.data;
  if (parsed.data.view === "catalog") {
    const { rows: folders } = await pool.query(`select subject,topic,max(unit) as unit,count(id)::int as count from (
      select subject,topic,unit,null::uuid as id from bank_folders
      union all select subject,topic,null,id from bank_locations
    ) f group by subject,topic order by subject,topic`);
    const { rows: units } = await pool.query("select subject,name from bank_units order by subject,name");
    for (const row of folders) if (!row.unit) delete row.unit;
    return { folders, units, items: [], subjects: [], topics: [], total: 0, page: 1 };
  }
  const order =
    sort === "az" ? "question->>'prompt',b.id" : sort === "old" ? "b.updated_at,b.id" : "b.updated_at desc,b.id";
  const filters = `from bank_items b left join subjects s on s.id=b.subject_id
 where not b.removed and ($1='' or to_tsvector('simple',cediah_search_normalize(coalesce(question->>'prompt','') || ' ' || b.topic || ' ' || coalesce(source_title,'')))
   @@ to_tsquery('simple',coalesce((select string_agg(quote_literal(t)||':*',' & ') from unnest(tsvector_to_array(to_tsvector('simple',cediah_search_normalize($1)))) t),'')))
 and ($2='' or s.name=$2 or $2=any(source_subjects) or ($2='Sin materia' and s.id is null and cardinality(source_subjects)=0))
 and ($3='' or b.topic=$3 or $3=any(source_topics) or ($3='Sin tema' and b.topic='' and cardinality(source_topics)=0))
 and ($4='all' or ($4='reported' and reported) or ($4='archive' and archived) or ($4='active' and not archived and not source_hidden) or ($4='hidden' and source_hidden and not archived))
 and ($5='all' or ($5='guide')=(source_guide is not null))`;
  const params = [q, subject, topic, status, origin];
  if (parsed.data.view === "selection") {
    if (!subject || !topic) return null;
    const { rows: selection } = await pool.query("select b.id,b.version,b.archived " + filters, params);
    return { selection, total: selection.length, items: [], subjects: [], topics: [], page: 1 };
  }
  const total = (await pool.query("select count(*)::int as n " + filters, params)).rows[0].n;
  const current = Math.min(page, Math.max(1, Math.ceil(total / 25)));
  const { rows } = await pool.query(
    `select b.id,b.reported,b.version,b.topic,b.image,b.question,b.archived,b.source_title as guide,b.source_hidden as hidden,
 coalesce(s.name,b.source_subjects[1]) as subject,case when s.id is null then b.source_subjects else array[s.name] end as subjects
 ${filters} order by ${order} limit 25 offset $6`,
    [...params, (current - 1) * 25],
  );
  const subjects = (
    await pool.query("select subject as name from bank_folders union select subject from bank_locations order by name")
  ).rows.map((s) => s.name);
  const topics = (
    await pool.query(
      "select topic as name from bank_folders where topic<>'' union select topic from bank_locations order by name limit 500",
    )
  ).rows
    .map((t) => t.name)
    .filter(Boolean);
  return { total, page: current, subjects, topics, items: rows.map((r) => ({ ...r, image: r.image ?? undefined })) };
}
