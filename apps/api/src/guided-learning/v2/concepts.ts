import { sql, type Kysely } from "kysely";
import type { AcademicResourceSchema, ConceptReportSchema, RoutePackage } from "@cediah/contracts";
import type { z } from "zod";
import type { CediahDatabase } from "../../db/database.js";
import type { GuidedV2EvidenceEvent } from "./evidence.js";

type Resource = z.infer<typeof AcademicResourceSchema>;
type Report = z.infer<typeof ConceptReportSchema>;
type Reference = Pick<Resource, "contentId" | "sectionId">;
export const referenceKey = (item: Reference) => item.contentId + "/" + (item.sectionId ?? "");

export async function academicResources(db: Kysely<CediahDatabase>, query: string | Reference[]) {
  if (!query.length) return [];
  const search = typeof query === "string";
  const filter = search
    ? sql`(c.title ilike ${"%" + query.replace(/[\\%_]/g, "\\$&") + "%"} or s.heading ilike ${"%" + query.replace(/[\\%_]/g, "\\$&") + "%"} or c.id::text = ${query})`
    : sql`true`;
  const join = search
    ? sql`cross join lateral (select id, heading, anchor from public.guide_sections where content_item_id = c.id
           union all select null::uuid, null::text, null::text) s`
    : sql`join jsonb_to_recordset(${JSON.stringify(query)}::jsonb) ref("contentId" uuid, "sectionId" uuid) on ref."contentId" = c.id
           left join public.guide_sections s on s.id = ref."sectionId" and s.content_item_id = c.id`;
  const result = await sql<Resource>`
    select c.id as "contentId", c.title, c.kind, c.slug, s.id as "sectionId", s.heading, s.anchor
    from public.content_items c ${join}
    where c.status = 'published' and c.catalog_visibility = 'catalog' and not c.requires_subscription
      and c.kind in ('guide', 'quiz', 'flashcards') and ${filter}
      ${search ? sql`order by (s.id is null) desc, c.title, s.heading, c.id limit 100` : sql`and (ref."sectionId" is null or s.id is not null)`}
  `.execute(db);
  return result.rows;
}

// Rules for formative guidance only. Certification, scheduling and XP stay in the existing engine.
export const conceptPolicy = { window: 6, minEvidence: 2, minMastery: 4, minFamilies: 3, staleDays: 30, familyHours: 24 };
type Sample = { time: number; family: string; correct: boolean; applied: boolean; error: string };
function classify(history: Sample[], now: number, policy: typeof conceptPolicy): Report["level"] {
  if (history.length < policy.minEvidence) return "unrated";
  const recent = history.slice(-policy.window);
  const errors = recent.filter(item => !item.correct).length;
  if (recent.slice(-2).every(item => !item.correct)) return "priority";
  if (!recent.at(-1)!.correct || errors * 2 >= recent.length) return "review";
  if (recent.length >= policy.minMastery && errors * 5 <= recent.length &&
      new Set(recent.map(item => item.family)).size >= policy.minFamilies &&
      recent.some(item => item.correct && item.applied) &&
      now - recent.at(-1)!.time <= policy.staleDays * 86400000) return "mastered";
  return "developing";
}

export function conceptReports(pkg: RoutePackage, events: GuidedV2EvidenceEvent[], at: Date,
  hidden: Set<string>, resources: Resource[], policy = conceptPolicy, practice: string[] = []): Report[] {
  const objectives = new Map(pkg.objectives.map(item => [item.key, item]));
  const activities = new Map(pkg.activities.map(item => [item.key, item]));
  const links = new Map(resources.map(item => [referenceKey(item), item]));
  const groups = new Map<string, { title: string; owners: Set<string>; refs: Reference[]; history: Sample[]; last: Map<string, number> }>();
  const definitions = new Map(pkg.concepts?.map(item => [item.id, item]));
  function add(id: string, owner: string) {
    const concept = definitions.get(id);
    if (!groups.has(id)) groups.set(id, { title: concept?.title ?? objectives.get(owner)!.title, owners: new Set(), refs: concept?.resources ?? [], history: [], last: new Map() });
    groups.get(id)!.owners.add(owner);
  }
  const assignment = new Map<string, string[]>();
  for (const activity of pkg.activities) {
    const owner = objectives.get(activity.objectiveKey);
    if (!owner || ["study", "case", "constructed_response"].includes(activity.kind)) continue;
    const ids = activity.conceptIds?.length ? activity.conceptIds : owner.conceptIds?.length ? owner.conceptIds : ["objective:" + owner.key];
    assignment.set(activity.key, ids);
    // Reserved questions must not reveal their concepts before submission.
    if (["learning", "gate"].includes(activity.use)) for (const id of ids) add(id, owner.key);
  }
  const seen = new Set<string>();
  for (const event of [...events].sort((a, b) => a.at.localeCompare(b.at))) {
    if (event.kind !== "response" || event.purpose === "preview" || hidden.has(event.attemptId) || !event.valid || event.assisted ||
        event.gradingSource !== "server" || event.score01 === null || seen.has(event.id)) continue;
    seen.add(event.id);
    const activity = activities.get(event.activityKey);
    const time = Date.parse(event.at);
    if (!activity || activity.objectiveKey !== event.objectiveKey || time > at.getTime()) continue;
    for (const id of assignment.get(activity.key) ?? []) {
      add(id, event.objectiveKey);
      const group = groups.get(id)!;
      if (time - (group.last.get(event.equivalenceKey) ?? -Infinity) < policy.familyHours * 3600000) continue;
      group.last.set(event.equivalenceKey, time);
      group.history.push({ family: event.equivalenceKey, time, correct: event.score01 === 1,
        applied: event.phase === "apply", error: activity.feedback.commonError.trim() });
    }
  }
  const opportunities = new Map<string, string>();
  for (const key of practice) for (const id of assignment.get(key) ?? []) opportunities.set(id, key);
  const rank = { priority: 0, review: 1, developing: 2, mastered: 3, unrated: 4 };
  return [...groups].map(([id, { title, owners, refs, history }]): Report => {
    const level = classify(history, at.getTime(), policy);
    const mistakes = history.slice(-policy.window).filter(item => !item.correct);
    const weak = level === "priority" || level === "review" || (level === "developing" && mistakes.length > 0);
    const resource = weak ? refs.map(item => links.get(referenceKey(item))).filter(item => item !== undefined)
      .sort((a, b) => Number(Boolean(b.sectionId)) - Number(Boolean(a.sectionId)))[0] : null;
    const frequent = mistakes.filter(item => item.error).reverse().sort((a, b) =>
      mistakes.filter(item => item.error === b.error).length - mistakes.filter(item => item.error === a.error).length)[0];
    return { title, ...(weak && opportunities.has(id) ? { practiceKey: opportunities.get(id) } : {}), objectiveKeys: [...owners], level, recurring: weak && mistakes.length >= 2,
      suggestion: weak && frequent ? frequent.error : null,
      resource: resource ? { kind: resource.kind, title: resource.title, slug: resource.slug, anchor: resource.anchor, heading: resource.heading } : null };
  }).sort((a, b) => rank[a.level] - rank[b.level]);
}
