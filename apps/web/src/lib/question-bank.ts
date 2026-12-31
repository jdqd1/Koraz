import type { QuestionBank } from "@cediah/contracts";
import { normalizeSearchText } from "./content-search";

type Guide = QuestionBank["guides"][number];
export type Entry = Guide["questions"][number];
type Group = { name: string; entries: Map<string, Entry> };

type Unit = Group & { topics: Map<string, Group> };

export function groupBank(guides: Guide[], search: string) {
  const query = normalizeSearchText(search.trim());
  const subjects = new Map<string, Group & { units: Map<string, Unit> }>();
  const matches = new Map<string, Entry>();
  for (const guide of guides) {
    for (const name of guide.subjects) {
      for (const topic of guide.topics) {
        const unitName = guide.units?.find(u => u.subject === name && u.topic === topic)?.unit ?? "";
        const whole = !query || normalizeSearchText([name, topic, guide.title, unitName || "Sin unidad"].join(" ")).includes(query);
        if (!whole) continue;
        const entries = guide.questions;
        if (!entries.length) continue;
        if (!subjects.has(name)) subjects.set(name, { name, units: new Map(), entries: new Map() });
        const subject = subjects.get(name)!;
        if (!subject.units.has(unitName)) {
          subject.units.set(unitName, { name: unitName, topics: new Map(), entries: new Map() });
        }
        const unit = subject.units.get(unitName)!;
        const key = normalizeSearchText(topic.trim());
        if (!unit.topics.has(key)) unit.topics.set(key, { name: topic, entries: new Map() });
        const group = unit.topics.get(key)!;
        for (const entry of entries) {
          matches.set(entry.key, entry);
          subject.entries.set(entry.key, entry);
          unit.entries.set(entry.key, entry);
          group.entries.set(entry.key, entry);
        }
      }
    }
  }
  const byName = (a: Group, b: Group) => a.name.localeCompare(b.name, "es");
  return {
    matches,
    subjects: [...subjects.values()].sort(byName).map((subject) => ({
      ...subject,
      units: [...subject.units.values()].sort(byName).map(unit => ({
        ...unit,
        topics: [...unit.topics.values()].sort(byName),
      })),
    })),
  };
}

export function countEntries(entries: Map<string, Entry>) {
  let count = 0;
  for (const item of entries.values()) count += item.count;
  return count;
}
