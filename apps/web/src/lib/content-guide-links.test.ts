import { expect, it } from "vitest";
import type { ContentItem } from "@cediah/contracts";
import { getGuideCatalog } from "./content-guide-links";

it("lists only published guides even with a legacy embedded document", () => {
  const guide = { kind: "guide", status: "published" };
  const items = [guide, { ...guide, status: "archived" }, { ...guide, status: "draft" },
    { kind: "video", status: "published", content: { guide: { sections: [{ body: "Legacy" }] } } }];
  expect(getGuideCatalog(items as ContentItem[])).toEqual([guide]);
});
