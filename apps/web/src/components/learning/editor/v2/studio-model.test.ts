import { describe, expect, it } from "vitest";
import { RoutePackageSchema } from "@cediah/contracts";
import { addObjective, copyContent, moveContent, planRemoval } from "./studio-model";
import { editorV2FixturePackage } from "./editor-fixtures";
import { addActivityV2 } from "./activity-model";

import { newEditorV2Draft } from "./new-draft";

describe("objective authoring", () => {
  it("creates a unit without a review plan and supports cross-objective moves", () => {
    const pkg = addObjective(addObjective(newEditorV2Draft("test").package));
    expect(pkg.units).toHaveLength(1);
    const [one, two] = pkg.objectives.map(o => o.key);
    expect(pkg.reviewPlan.objectiveKeys).toEqual([]);
    const withQuestion = addActivityV2(pkg, "single_choice", one!);
    const moved = moveContent(withQuestion, withQuestion.activities[0]!.key, two!);
    expect(moved.activities[0]!.objectiveKey).toBe(two);
    expect(moved.units[0]!.activityKeys).toHaveLength(1);
    expect(moveContent(moved, two!, one!, undefined, true).units[0]!.objectiveKeys).toEqual([two, one]);
    expect(planRemoval(moved, {kind: "objetivo", key: two!})?.next.activities).toHaveLength(0);
  });
  it("copies nested references without creating independent evidence or changing existing controls", () => {
    const original = editorV2FixturePackage();
    const pkg = copyContent(original, "objective");
    const copy = pkg.objectives[1]!;
    const items = pkg.activities.filter(a => a.objectiveKey === copy.key);
    const clinical = items.find(a => a.kind === "case")!;
    expect(items).toHaveLength(original.activities.length);
    expect(items.map(a => a.equivalenceKey)).toEqual(original.activities.map(a => a.equivalenceKey));
    expect(clinical.payload.stages.map(stage => stage.childActivityKey)).toEqual([items[1]!.key, items[2]!.key]);
    expect(pkg.assessments).toEqual(original.assessments);
    expect(RoutePackageSchema.safeParse(pkg).success).toBe(true);
    expect(planRemoval(pkg, {kind: "objetivo", key: "objective"})?.next.objectives).toEqual([copy]);
    expect(planRemoval(pkg, {kind: "objetivo", key: copy.key})?.next.activities).toEqual(original.activities);
  });
  it("removes a complete unit atomically and preserves external dependencies", () => {
    const pkg = editorV2FixturePackage();
    const target = { kind: "unidad", key: "unit" } as const;
    expect(planRemoval(pkg, target)?.next.units).toHaveLength(0);
    expect(planRemoval(pkg, { kind: "actividad", key: "choice" })?.next).toBe(pkg);
    pkg.assessments = [];
    pkg.units.push({ ...pkg.units[0]!, key: "other", objectiveKeys: [], activityKeys: [] });
    const next = addObjective(pkg, "other");
    const other = next.objectives[1]!;
    other.prerequisiteKeys = ["objective"];
    const before = structuredClone(next);
    const result = planRemoval(next, target)!.next;
    expect(next).toEqual(before);
    expect(result.units.map(u => u.key)).toEqual(["other"]);
    expect(result.objectives).toEqual([{ ...other, prerequisiteKeys: [] }]);
    expect(result.reviewPlan.objectiveKeys).toEqual([]);
    expect(result.activities).toEqual([]);
    const linked = addActivityV2(next, "study", other.key);
    linked.activities.at(-1)!.alternativeActivityKey = "study";
    expect(planRemoval(linked, target)?.next).toBe(linked);
  });
});
