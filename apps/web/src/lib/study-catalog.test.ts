import { describe, expect, it } from "vitest";
import type { StudyCatalogItem } from "@cediah/contracts";
import { getStudySummaryCatalog, getSubjectStudySummaryCatalog } from "./study-catalog";
const item = (id: string, kind: StudyCatalogItem["kind"], extra: Partial<StudyCatalogItem> = {}): StudyCatalogItem => ({
  id, kind, title: id, slug: id, estimatedMinutes: null, featured: false,
  hasQuiz: false, hasFlashcards: false, publishedAt: null, regions: [], subjectIds: [],
  summary: "", topic: "", updatedAt: "2026-11-08T00:00:00Z", viewCount: 0, ...extra,
});
it.each(["guide", "quiz", "flashcards"] as const)("preserves subject membership for %s", kind => {
  const items = [item("a", "guide", { hasQuiz: true, hasFlashcards: true, subjectIds: ["anatomia"] }),
    item("b", "guide"), item("c", "quiz")];
  expect(getStudySummaryCatalog(items, kind).map(row => row.id)).toEqual(
    kind === "guide" ? ["a", "b"] : kind === "quiz" ? ["a", "c"] : ["a"]);
  expect(getSubjectStudySummaryCatalog(items, kind, "anatomia").map(row => row.id)).toEqual(["a"]);
});
