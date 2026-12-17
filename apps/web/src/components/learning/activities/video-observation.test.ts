import { expect, it } from "vitest";
import { LearningAttemptResumeRequestSchema } from "@cediah/contracts";

it("rejects retired playback updates", () => {
  expect(LearningAttemptResumeRequestSchema.safeParse({
    kind: "video", expectedVersion: 1, positionSeconds: 10, observedRanges: [],
  }).success).toBe(false);
});
