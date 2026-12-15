import { describe, expect, it } from "vitest";
import { pastedContent } from "./guide-editor-screen-base";

describe("guide Markdown paste", () => {
  it("keeps Markdown tables and normalizes citations in their cells", () => {
    const [table] = pastedContent("| A | B |\n| --- | --- |\n| Dato | \\[1,2\\] |", "");
    expect(table?.type).toBe("table");
    expect(table?.content?.[1]?.content?.[1]).toMatchObject({
      type: "tableCell",
      content: [{ type: "paragraph", content: [{ text: "[1,2]" }] }],
    });
  });

  it("unescapes Vancouver citations while preserving links and literal code", () => {
    expect(pastedContent("Dato \\[1,2\\] [Fuente](https://example.org) `\\[3\\]`", "")).toMatchObject([
      { type: "paragraph", content: [
        { text: "Dato [1,2] " },
        { text: "Fuente", marks: [{ type: "link", attrs: { href: "https://example.org" } }] },
        { text: " " },
        { text: "\\[3\\]", marks: [{ type: "code" }] },
      ] },
    ]);
  });

  it("groups Google Docs bullets and keeps adjacent blockquotes separate", () => {
    expect(pastedContent("Texto\n> * **Dato:** valor", "").map(block => block.type)).toEqual(["paragraph", "bulletList"]);
    const blocks = pastedContent("> Cita\n> * **Término:** descripción\n> * **Otro:** dato\n> Otra cita", "");
    expect(blocks.map(block => block.type)).toEqual(["blockquote", "bulletList", "blockquote"]);
    expect(blocks[1]?.content).toHaveLength(2);
    expect(blocks[1]?.content?.[0]).toMatchObject({
      type: "listItem",
      content: [{ type: "paragraph", content: [
        { text: "Término:", marks: [{ type: "bold" }] },
        { text: " descripción" },
      ] }],
    });
  });
});
