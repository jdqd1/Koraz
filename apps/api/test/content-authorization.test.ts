import { describe, expect, it } from "vitest";
import type { ContentDraft, ContentItem } from "@cediah/contracts";
import { isPublishedPermittedUpdate } from "../src/content-authorization.js";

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

const publishedItem = (draft: ContentDraft) => ({
  ...draft,
  status: "published",
}) as unknown as ContentItem;

describe("published content authorization", () => {
  it("allows full updates to an already published guide", () => {
    expect(isPublishedPermittedUpdate(
      publishedItem(guideDraft),
      {
        ...guideDraft,
        summary: "Resumen actualizado",
        estimatedMinutes: 8,
        content: {
          ...guideDraft.content,
          keyPoints: ["Nuevo punto clave"],
        },
      },
    )).toBe(true);
  });

  it("does not allow changing the slug of a published guide", () => {
    expect(isPublishedPermittedUpdate(
      publishedItem(guideDraft),
      { ...guideDraft, slug: "otro-slug" },
    )).toBe(false);
  });

});
