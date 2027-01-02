import type { RouteActivity, RoutePackage } from "@cediah/contracts";
import { nextLocalKeyV2 } from "./editor-model";
import { activityDeletionBlockV2, deleteActivityV2, replaceActivityV2 } from "./activity-model";
import { deleteObjectiveV2, objectiveDeletionBlockV2 } from "./objectives";

export function addObjective(pkg: RoutePackage, unitKey = pkg.units.at(-1)?.key) {
  const next = structuredClone(pkg);
  if (!next.units.length) next.units.push({ key: "unidad-1", title: pkg.route.title || "Recorrido", objectiveKeys: [], activityKeys: [], support: "full", estimatedMinutes: null });
  const unit = next.units.find(item => item.key === unitKey) ?? next.units[0]!;
  const key = nextLocalKeyV2("objetivo", next.objectives.map(o => o.key));
  unit.objectiveKeys.push(key);
  next.objectives.push({ key, title: "", unitKey: unit.key, verb: "identify", criticality: "core", required: true,
    prerequisiteKeys: [], comparisonGroup: null, misconceptions: [], sourceKeys: next.sources.length === 1 ? [next.sources[0]!.key] : [] });
  return next;
}

export function copyContent(pkg: RoutePackage, owner: string, activityKey?: string) {
  const next = structuredClone(pkg);
  const original = next.objectives.find(o => o.key === owner)!;
  const unit = next.units.find(u => u.key === original.unitKey)!;
  const objective = activityKey ? original : structuredClone(original);
  const activities = new Map(next.activities.map(item => [item.key, item]));
  const source = activityKey && activities.get(activityKey);
  const children = new Set(source && source.kind==="case" ? source.payload.stages.map(stage=>stage.childActivityKey) : []);
  const copies = unit.activityKeys.map(key => activities.get(key)!).filter(item =>
    item && (activityKey ? item.key === activityKey || children.has(item.key) : item.objectiveKey === owner)).map(item => structuredClone(item));
  if (next.activities.length + copies.length > 2000 || (!activityKey && next.objectives.length === 200)) return pkg;
  const keys = new Map<string, string>();
  for (const item of copies) keys.set(item.key, nextLocalKeyV2("actividad", [...activities.keys(), ...keys.values()]));
  const mapKey = (key: string) => keys.get(key) ?? key;
  if (!activityKey) {
    objective.key = nextLocalKeyV2("objetivo", next.objectives.map(o => o.key));
    objective.title = ("Copia de " + original.title).slice(0, 240);
    for (const m of objective.misconceptions) {
      m.remediationActivityKey = mapKey(m.remediationActivityKey);
      m.verificationActivityKeys = m.verificationActivityKeys.map(mapKey);
    }
    next.objectives.push(objective);
    unit.objectiveKeys.splice(unit.objectiveKeys.indexOf(owner) + 1, 0, objective.key);
  }
  for (const item of copies) {
    // Copies remain in the same evidence family until genuinely new content is authored.
    item.key = mapKey(item.key);
    item.objectiveKey = objective.key;
    if (item.alternativeActivityKey) item.alternativeActivityKey = mapKey(item.alternativeActivityKey);
    if (item.kind === "case") for (const stage of item.payload.stages) stage.childActivityKey = mapKey(stage.childActivityKey);
    if (item.kind === "constructed_response" && item.payload.verificationActivityKey) item.payload.verificationActivityKey = mapKey(item.payload.verificationActivityKey);
    if (item.kind === "image_target") item.payload.accessibleAlternativeKey = mapKey(item.payload.accessibleAlternativeKey);
    if (item.kind === "sequence" && item.payload.whyActivityKey) item.payload.whyActivityKey = mapKey(item.payload.whyActivityKey);
    unit.activityKeys.push(item.key);
    next.activities.push(item);
  }
  return next;
}

export type RemovalTarget = { kind: "unidad" | "objetivo" | "actividad"; key: string };

export function planRemoval(pkg: RoutePackage, { kind, key }: RemovalTarget) {
  if (kind === "actividad") {
    const item = pkg.activities.find(a => a.key === key);
    if (!item) return null;
    let next = deleteActivityV2(pkg,key);
    if (next!==pkg && item.kind==="case") for (const stage of item.payload.stages) {
      const child=next.activities.find(entry=>entry.key===stage.childActivityKey);
      if (child?.representation==="case") next=deleteActivityV2(next,child.key);
    }
    return { title: item.displayTitle || item.prompt || "Actividad sin título", block: activityDeletionBlockV2(pkg,key), next };
  }
  const unit = kind === "unidad" ? pkg.units.find(u => u.key === key) : undefined;
  const objective = kind === "objetivo" ? pkg.objectives.find(o => o.key === key) : undefined;
  if (!unit && !objective) return null;
  const title = (unit ?? objective)?.title || (unit ? "Unidad sin título" : "Objetivo sin título");
  const owners = new Set(unit ? pkg.objectives.filter(o => o.unitKey === key).map(o => o.key) : [key]);
  const own = new Set(pkg.activities.filter(a => owners.has(a.objectiveKey)).map(a => a.key));
  // References within the deleted branch disappear together. Only external ones can block it.
  const assessments = pkg.assessments.filter(item => item.afterUnitKey !== key).map(item => ({ ...item,
    objectiveKeys: item.objectiveKeys.filter(id => !owners.has(id)), candidateActivityKeys: item.candidateActivityKeys.filter(id => !own.has(id)) }));
  const remaining = { ...pkg, assessments, objectives: pkg.objectives.filter(o => !owners.has(o.key)),
    activities: pkg.activities.filter(a => !own.has(a.key)) };
  for (const id of owners) {
    const block = objectiveDeletionBlockV2(remaining, id);
    if (block) return { title, block, next: pkg };
  }
  for (const id of own) {
    const block = activityDeletionBlockV2(remaining, id);
    if (block) return { title, block, next: pkg };
  }
  let next = { ...pkg, assessments, activities: remaining.activities };
  for (const id of owners) next = deleteObjectiveV2(next, id);
  next.units = next.units.filter(u => !unit || u.key !== key).map(u => ({ ...u, activityKeys: u.activityKeys.filter(id => !own.has(id)) }));
  return { title, block: null, next };
}

function reorder<T>(list: T[], key: T, target: T) {
  const from = list.indexOf(key), to = list.indexOf(target);
  if (from >= 0 && to >= 0) { list.splice(from, 1); list.splice(to, 0, key); }
}

export function moveContent(pkg: RoutePackage, key: string, owner: string, before?: string, objective = false) {
  const dest = pkg.objectives.find(o => o.key === owner);
  if (!dest || key === before) return pkg;
  const next = structuredClone(pkg);
  const unit = next.units.find(u => u.key === dest.unitKey)!;
  if (objective) {
    const source = next.objectives.find(o => o.key === key);
    if (!source) return pkg;
    if (source.unitKey !== unit.key) {
      const from = next.units.find(u => u.key === source.unitKey)!;
      const owned = new Set(next.activities.filter(a => a.objectiveKey === key).map(a => a.key));
      if (from.objectiveKeys.length === 1 || next.assessments.some(a => a.objectiveKeys.includes(key))) return pkg;
      unit.activityKeys.push(...from.activityKeys.filter(id => owned.has(id)));
      from.activityKeys = from.activityKeys.filter(id => !owned.has(id));
      from.objectiveKeys = from.objectiveKeys.filter(id => id !== key);
      unit.objectiveKeys.push(key);
      source.unitKey = unit.key;
    }
    reorder(unit.objectiveKeys, key, owner);
    const owners = new Map(next.activities.map(a => [a.key, unit.objectiveKeys.indexOf(a.objectiveKey)]));
    unit.activityKeys.sort((a, b) => owners.get(a)! - owners.get(b)!);
    return next;
  }
  const item = next.activities.find(a => a.key === key);
  if (!item) return pkg;
  if (item.objectiveKey === owner) {
    if (before) reorder(unit.activityKeys, key, before);
    return next;
  }
  if (activityDeletionBlockV2(pkg, key) || item.misconceptionMappings.length || item.kind === "case") return pkg;
  const moved = replaceActivityV2(next, { ...item, objectiveKey: owner,
    relatedObjectiveKeys: item.relatedObjectiveKeys.filter(id => id !== owner) } as RouteActivity);
  if (before) {
    const list = moved.units.find(u => u.key === dest.unitKey)!.activityKeys;
    reorder(list, key, before);
  }
  return moved;
}
