import { describe, expect, it } from "vitest";
import type { ContentItem } from "@cediah/contracts";
import {
  getPracticeCatalog,
  getStudyCatalog,
  getSubjectStudyCatalog,
  projectPracticeContent,
} from "./content-practice-links";
import { publishedContentHref } from "./content-navigation";

const question = {
  correctOptionIndex: 1,
  explanation: "Explicación",
  id: "10000000-0000-4000-8000-000000000010",
  memoryVersion: 1,
  optionIds: [
    "10000000-0000-4000-8000-000000000011",
    "10000000-0000-4000-8000-000000000012",
  ],
  options: ["Distractor", "Respuesta"],
  prompt: "Pregunta de la guía",
};
const guide: Extract<ContentItem, { kind: "guide" }> = {
  id: "guide", kind: "guide", title: "Peritoneo", slug: "peritoneo", summary: "Resumen", topic: "Abdomen",
  subjectIds: ["anatomia"], status: "published", asset: null, authorUserId: "author", featured: false,
  estimatedMinutes: null, createdAt: "2026-09-01T00:00:00Z", updatedAt: "2026-09-01T00:00:00Z", publishedAt: "2026-09-01T00:00:00Z",
  content: {
    document: null, sections: [], regions: ["Abdomen"], keyPoints: [], quiz: { questions: [question] },
  },
};
describe("shared practice catalogs", () => {
  it("exposes guide questions in both sections without altering or cloning stored content", () => {
    const before = JSON.stringify(guide);
    const [quiz] = getPracticeCatalog([guide], "quiz");
    const [cards] = getPracticeCatalog([guide], "flashcards");
    expect(quiz).toMatchObject({ id: guide.id, slug: guide.slug, kind: "quiz", asset: null });
    expect(quiz?.kind === "quiz" && quiz.content.questions).toBe(guide.content.quiz.questions);
    expect(cards).toMatchObject({ id: guide.id, kind: "flashcards", content: { cards: [{ front: question.prompt, back: "Respuesta" }] } });
    expect(cards?.kind === "flashcards" && cards.content.cards[0]).toMatchObject({
      id: question.id,
      memoryVersion: question.memoryVersion,
    });
    expect(JSON.stringify(guide)).toBe(before);
  });

  it("preserves independent practice sets while skipping drafts and empty companions", () => {
    const standalone = { ...projectPracticeContent(guide, "quiz")!, id: "standalone", slug: "repaso" };
    const empty = { ...guide, id: "empty", content: { ...guide.content, quiz: { questions: [] } } };
    const draft = { ...guide, id: "draft", status: "draft" as const };
    expect(getPracticeCatalog([standalone, guide, empty, draft], "quiz").map(({ id }) => id)).toEqual(["standalone", "guide"]);
    expect(getStudyCatalog([guide], "guide")).toHaveLength(1);
    expect(getSubjectStudyCatalog([guide], "quiz", "anatomia")).toHaveLength(1);
    expect(projectPracticeContent(draft, "quiz")).toBeNull();
  });

});
