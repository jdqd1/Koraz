import { describe, expect, it } from "vitest";
import type { ContentDraft } from "@cediah/contracts";
import { isPublishedPermittedDraftUpdate } from "./content-editing";

const guideDraft: ContentDraft = {
  content: {
    document: null,
    keyPoints: [],
    quiz: { questions: [] },
    regions: ["Cuello"],
    sections: [],
  },
  estimatedMinutes: 5,
  featured: false,
  kind: "guide",
  slug: "guia-de-cuello",
  subjectIds: [],
  summary: "Resumen",
  title: "Guía de cuello",
  topic: "Cuello",
};

describe("published content edits", () => {
  it.each([
    ["guide", guideDraft],
  ])("allows changing the title of a published %s", (_kind, baseline) => {
    expect(isPublishedPermittedDraftUpdate(
      { ...baseline, title: "Título actualizado" } as ContentDraft,
      baseline,
    )).toBe(true);
  });

  it("allows combining a title change with organization changes", () => {
    expect(isPublishedPermittedDraftUpdate(
      {
        ...guideDraft,
        title: "Título actualizado",
        topic: "Cabeza",
        content: { ...guideDraft.content, regions: ["Cabeza"] },
      },
      guideDraft,
    )).toBe(true);
  });

  it("allows editing the full content of a published guide", () => {
    expect(isPublishedPermittedDraftUpdate(
      {
        ...guideDraft,
        summary: "Resumen actualizado",
        estimatedMinutes: 8,
        content: {
          ...guideDraft.content,
          keyPoints: ["Nuevo punto clave"],
        },
      },
      guideDraft,
    )).toBe(true);
  });

  it("keeps the published guide slug stable while editing", () => {
    expect(isPublishedPermittedDraftUpdate(
      { ...guideDraft, slug: "otro-slug" },
      guideDraft,
    )).toBe(false);
  });

});
