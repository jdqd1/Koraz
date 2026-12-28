import { expect, it } from "vitest";
import { CurrentUserResponseSchema } from "@cediah/contracts";

it("ignores the retired display preference on older session responses", () => {
  const session = CurrentUserResponseSchema.parse({
    user: { id: "32eb7fed-d9bd-4a21-a410-f8df41cf9422", email: "alumno@example.test" },
    features: { guidedLearning: true, guidedLearningMap: true },
  });
  expect(session.features).toEqual({ guidedLearning: true });
});
