import type { ContentItem, RichTextDocument } from "@cediah/contracts";
import { describe, expect, it } from "vitest";
import {
  contentItemSearchText,
  getContentSearchExcerpt,
  getSearchMatchRanges,
  searchPublishedContent,
} from "./content-search";

type GuideItem = Extract<ContentItem, { kind: "guide" }>;

function sharedItem(input: {
  id: string;
  slug: string;
  summary: string;
  title: string;
  topic?: string;
}) {
  return {
    asset: null,
    authorUserId: "00000000-0000-4000-8000-000000000001",
    createdAt: "2026-08-01T10:00:00.000Z",
    estimatedMinutes: 8,
    featured: false,
    id: input.id,
    publishedAt: "2026-08-02T10:00:00.000Z",
    slug: input.slug,
    status: "published" as const,
    subjectIds: [],
    summary: input.summary,
    title: input.title,
    topic: input.topic ?? "Anatomía",
    updatedAt: "2026-08-02T10:00:00.000Z",
  };
}

function guideItem(input: {
  body: string;
  id?: string;
  slug?: string;
  summary?: string;
  title?: string;
}): GuideItem {
  const document: RichTextDocument = {
    content: [
      {
        content: [{ text: input.body, type: "text" }],
        type: "paragraph",
      },
    ],
    type: "doc",
  };

  return {
    ...sharedItem({
      id: input.id ?? "00000000-0000-4000-8000-000000000010",
      slug: input.slug ?? "guia-anatomica",
      summary: input.summary ?? "Material de estudio general.",
      title: input.title ?? "Guía anatómica",
    }),
    content: {
      document,
      keyPoints: [],

      quiz: { questions: [] },
      regions: [],
      sections: [],
    },
    kind: "guide",
  };
}

describe("published content search", () => {
  it("finds accent-insensitive matches inside a guide and returns a short context", () => {
    const response = searchPublishedContent(
      [
        guideItem({
          body: "El triángulo posterior del cuello contiene estructuras vasculares y nerviosas relevantes para la práctica clínica.",
        }),
      ],
      "triangulo cuello",
    );

    expect(response.guides).toHaveLength(1);
    expect(response.guides[0]).toMatchObject({
      excerptType: "content",
      kind: "guide",
      title: "Guía anatómica",
    });
    expect(response.guides[0]?.excerpt).toContain("triángulo posterior del cuello");
  });

  it("orders the strongest title match first and limits guides to four", () => {
    const guides = [
      guideItem({ body: "Texto", id: "1", slug: "introduccion-cuello", title: "Introducción al cuello" }),
      guideItem({ body: "Texto", id: "2", slug: "cuello", title: "Cuello" }),
      guideItem({ body: "Texto", id: "3", slug: "vasos-cuello", title: "Vasos del cuello" }),
      guideItem({ body: "Texto", id: "4", slug: "musculos-cuello", title: "Músculos del cuello" }),
      guideItem({ body: "Texto", id: "5", slug: "fascias-cuello", title: "Fascias cervicales" }),
      guideItem({ body: "Texto", id: "6", slug: "nervios-cuello", title: "Nervios cervicales" }),
    ];

    const response = searchPublishedContent(guides, "cuello");

    expect(response.guides).toHaveLength(4);
    expect(response.guides[0]?.title).toBe("Cuello");
  });

  it("maps normalized matches back to the accented source text", () => {
    const value = "Triángulo del cuello";
    const [range] = getSearchMatchRanges(value, "triangulo");

    expect(value.slice(range?.start, range?.end)).toBe("Triángulo");
  });

  it("exposes full guide text and a focused excerpt for catalog searches", () => {
    const guide = guideItem({
      body: "El peritoneo parietal tapiza la pared abdominopélvica y conserva sensibilidad somática.",
      summary: "Introducción al abdomen.",
    });
    const searchableText = contentItemSearchText(guide);

    expect(searchableText).toContain("sensibilidad somática");
    expect(getContentSearchExcerpt(searchableText, "sensibilidad somatica"))
      .toContain("sensibilidad somática");
  });
});
