import type { QuestionBank } from "@cediah/contracts";
import { normalizeSearchText } from "./content-search";

type Guide = QuestionBank["guides"][number];
export type Entry = Guide["questions"][number];
type Group = { name: string; entries: Map<string, Entry> };

export function groupBank(guides: Guide[], search: string) {
  const query = normalizeSearchText(search.trim());
  const subjects = new Map<string, Group & { topics: Map<string, Group> }>();
  const matches = new Map<string, Entry>();
  for (const guide of guides) {
    for (const name of guide.subjects) {
      for (const topic of guide.topics) {
        const whole = !query || normalizeSearchText([name, topic, guide.title].join(" ")).includes(query);
        const entries = whole ? guide.questions : guide.questions.filter(q => normalizeSearchText(q.question.prompt).includes(query));
        if (!entries.length) continue;
        if (!subjects.has(name)) subjects.set(name, { name, topics: new Map(), entries: new Map() });
        const subject = subjects.get(name)!;
        const key = normalizeSearchText(topic.trim());
        if (!subject.topics.has(key)) subject.topics.set(key, { name: topic, entries: new Map() });
        const group = subject.topics.get(key)!;
        for (const entry of entries) {
          matches.set(entry.key, entry);
          subject.entries.set(entry.key, entry);
          group.entries.set(entry.key, entry);
        }
      }
    }
  }
  const byName = (a: Group, b: Group) => a.name.localeCompare(b.name, "es");
  return { matches, subjects: [...subjects.values()].sort(byName).map(subject => ({
    ...subject, topics: [...subject.topics.values()].sort(byName),
  })) };
}

export function drawExam(selected: Map<string, Entry>, count: number) {
  const pool = [...selected.values()];
  for (let i = pool.length - 1; i > 0; i--) {
    const next = Math.floor(Math.random() * (i + 1));
    [pool[i], pool[next]] = [pool[next]!, pool[i]!];
  }
  return pool.slice(0, count);
}
