import { it, expect } from "vitest";
import { routeSequence } from "../src/guided-learning/v2/selection.js";

it("uses published unit order, keeps optional activities accessible and avoids an empty optional-only plan", () => {
  const item = { key: "b", objectiveKey: "intro", kind: "single_choice" as const, phase: "retrieve" as const, required: true };
  const first = { key: "first", title: "First", objectives: [], activities: [item, { ...item, key: "extra", required: false }] };
  const second = { ...first, key: "second", activities: [{ ...item, key: "a" }] };
  const sequence = routeSequence([first, second]);
  expect(sequence.activities.map(a => a.key)).toEqual(["b","extra","a"]);
  expect(sequence.plan.map(a => a.key)).toEqual(["b","a"]);
  expect(routeSequence([{ ...first, activities: [{ ...item, required: false }] }]).plan).toHaveLength(1);
});
