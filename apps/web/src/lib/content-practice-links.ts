import type { ContentItem } from "@cediah/contracts";
import { getGuideCatalog } from "./content-guide-links";
import type { StudyContentKind } from "./content-navigation";

export type PracticeKind = "quiz" | "flashcards";
type PracticeItem = Extract<ContentItem, { kind: PracticeKind }>;

/** A read-only view of the requested companion. Never save this as a publication. */
export function projectPracticeContent(
  item: ContentItem,
  kind: PracticeKind,
): PracticeItem | null {
  if (item.status !== "published") return null;
  if (item.kind === kind) return item as PracticeItem;
  if (item.kind !== "guide") return null;
  const content = item.content;
  const record = { ...item, asset: null };
  if (kind === "quiz") {
    const questions = content.quiz.questions;
    return questions.length ? { ...record, kind, content: { questions, regions: content.regions } } : null;
  }
  const cards = content.cards;
  return cards?.length ? { ...record, kind, content: { cards, regions: content.regions } } : null;
}

export function getPracticeCatalog(items: readonly ContentItem[], kind: PracticeKind): PracticeItem[] {
  return items.flatMap(item => projectPracticeContent(item, kind) ?? []);
}

export function getStudyCatalog(items: readonly ContentItem[], kind: StudyContentKind): ContentItem[] {
  if (kind === "guide") return getGuideCatalog(items);
  if (kind === "quiz" || kind === "flashcards") return getPracticeCatalog(items, kind);
  return items.filter((item) => item.kind === kind);
}

export function getSubjectStudyCatalog(
  items: readonly ContentItem[],
  kind: StudyContentKind,
  subjectId: string,
): ContentItem[] {
  return getStudyCatalog(items, kind).filter((item) => item.subjectIds.includes(subjectId));
}
