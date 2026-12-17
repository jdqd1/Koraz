import { expect, it } from "vitest";
import { ContentAssetKindSchema, ContentAssetMimeTypeSchema } from "@cediah/contracts";

it("rejects video uploads", () => {
  expect(ContentAssetKindSchema.safeParse("video").success).toBe(false);
  expect(ContentAssetMimeTypeSchema.safeParse("video/mp4").success).toBe(false);
});
