import { describe, expect, it } from "vitest";
import type { RichTextDocument } from "@cediah/contracts";
import {
  markdownHighlightInputMatch,
  markdownInlineContent,
  normalizeDocsListLine,
  normalizeMarkdownHighlights,
} from "./guide-markdown";

describe("guide Markdown highlights", () => {
  it("converts ==text== into the native highlight mark while parsing pasted Markdown", () => {
    expect(markdownInlineContent("La ==información clave== debe destacar.")).toEqual([
      { type: "text", text: "La " },
      { type: "text", text: "información clave", marks: [{ type: "highlight" }] },
      { type: "text", text: " debe destacar." },
    ]);
  });

  it("recognizes the second closing equals sign while typing", () => {
    expect(markdownHighlightInputMatch("La ==información clave=", "=")).toEqual({
      text: "información clave",
      replacementLengthBeforeInput: "==información clave==".length - 1,
    });
  });

  it("normalizes raw highlight markers already stored in rich-text documents", () => {
    const document = {
      type: "doc",
      content: [{
        type: "paragraph",
        content: [{ type: "text", text: "Antes ==dato esencial== después" }],
      }],
    } as RichTextDocument;

    expect(normalizeMarkdownHighlights(document)).toEqual({
      type: "doc",
      content: [{
        type: "paragraph",
        content: [
          { type: "text", text: "Antes " },
          { type: "text", text: "dato esencial", marks: [{ type: "highlight" }] },
          { type: "text", text: " después" },
        ],
      }],
    });
  });

  it("does not interpret highlight markers inside code", () => {
    const document = {
      type: "doc",
      content: [{
        type: "codeBlock",
        content: [{ type: "text", text: "==literal==" }],
      }],
    } as RichTextDocument;

    expect(normalizeMarkdownHighlights(document)).toEqual(document);
  });
});

describe("Google Docs Markdown", () => {
  it("unescapes numeric citations but preserves code and unrelated escapes", () => {
    expect(markdownInlineContent("Texto \\[6,7\\] \\[2, 4–5\\] \\[nota\\]")).toEqual([
      { type: "text", text: "Texto [6,7] [2, 4–5] \\[nota\\]" },
    ]);
    expect(markdownInlineContent("`\\[1\\]`")[0]?.text).toBe("\\[1\\]");
  });

  it("restores glossary bullets without rewriting regular callouts", () => {
    expect(normalizeDocsListLine("> * **Canino:** término")).toBe("* **Canino:** término");
    expect(normalizeDocsListLine("> **Punto clave:** texto")).toBe("> **Punto clave:** texto");
    expect(normalizeDocsListLine("> * cita")).toBe("> * cita");
  });
});
