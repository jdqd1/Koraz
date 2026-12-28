import type { ContentItem, StudyCatalogItem } from "@cediah/contracts";
import type { StudyContentKind } from "./content-navigation";
import { uniqueRegions } from "./content-regions";

export function summarizeContentItem(item: ContentItem): StudyCatalogItem {
  const regions = uniqueRegions(item.content.regions);
  const common = {
    estimatedMinutes: item.estimatedMinutes,
    requiresSubscription: item.requiresSubscription,
    featured: item.featured,
    id: item.id,
    kind: item.kind,
    publishedAt: item.publishedAt,
    regions,
    slug: item.slug,
    subjectIds: item.subjectIds,
    summary: item.summary,
    title: item.title,
    topic: item.topic,
    updatedAt: item.updatedAt,
    viewCount: item.viewCount ?? 0,
  };

  if (item.kind === "guide") {
    const hasQuestions = item.content.quiz.questions.length > 0;
    return {
      ...common,
      hasFlashcards: Boolean(item.content.cards?.length),
      hasQuiz: hasQuestions,
    };
  }
  return {
    ...common,
    hasFlashcards: item.kind === "flashcards" && item.content.cards.length > 0,
    hasQuiz: item.kind === "quiz" && item.content.questions.length > 0,
  };
}

export function studyItemTopics(item: StudyCatalogItem) {
  return uniqueRegions(item.regions.length > 0 ? item.regions : item.topic ? [item.topic] : []);
}

export function studyItemSearchText(item: StudyCatalogItem) {
  return [item.title, item.summary, item.topic, ...studyItemTopics(item)]
    .filter(Boolean)
    .join(" ");
}

export function getStudySummaryCatalog(
  items: readonly StudyCatalogItem[],
  kind: StudyContentKind,
): StudyCatalogItem[] {
  if (kind === "guide") return items.filter(item => item.kind === "guide");
  return items.flatMap((item): StudyCatalogItem[] => {
    if (item.kind === kind) return [item];
    if (item.kind !== "guide" || !(kind === "quiz" ? item.hasQuiz : item.hasFlashcards)) return [];
    return [{ ...item, kind }];
  });
}

export function getSubjectStudySummaryCatalog(
  items: readonly StudyCatalogItem[],
  kind: StudyContentKind,
  subjectId: string,
) {
  return getStudySummaryCatalog(items, kind).filter((item) => item.subjectIds.includes(subjectId));
}
