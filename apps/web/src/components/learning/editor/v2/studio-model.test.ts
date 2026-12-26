import { describe, expect, it } from "vitest";
import { RoutePackageSchema } from "@cediah/contracts";
import { addObjective, copyContent, moveContent, removeObjective } from "./studio-model";
import { editorV2FixturePackage } from "./editor-fixtures";
import { addActivityV2 } from "./activity-model";
import { prepareAssessments } from "./assessment-editor";
import { newEditorV2Draft } from "./new-draft";

describe("objective authoring", () => {
  it("creates a unit and review plan once and supports cross-objective moves", () => {
    const pkg = addObjective(addObjective(newEditorV2Draft("test").package));
    expect(pkg.units).toHaveLength(1);
    const [one, two] = pkg.objectives.map(o => o.key);
    expect(pkg.reviewPlan.objectiveKeys).toEqual([one, two]);
    const withQuestion = addActivityV2(pkg, "single_choice", one!);
    const moved = moveContent(withQuestion, withQuestion.activities[0]!.key, two!);
    expect(moved.activities[0]!.objectiveKey).toBe(two);
    expect(moved.units[0]!.activityKeys).toHaveLength(1);
    expect(moveContent(moved, two!, one!, undefined, true).units[0]!.objectiveKeys).toEqual([two, one]);
    expect(removeObjective(moved, two!).activities).toHaveLength(0);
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
    expect(removeObjective(pkg, "objective")).toBe(pkg);
    expect(removeObjective(pkg, copy.key).activities).toEqual(original.activities);
  });
  it("prepares only missing controls without fabricating questions or overwriting editorial choices", () => {
    const original = editorV2FixturePackage();
    const prepared = prepareAssessments(original);
    expect(prepareAssessments(prepared)).toEqual(prepared);
    expect(prepared.assessments).toHaveLength(5);
    expect(prepared.assessments[0]).toEqual(original.assessments[0]);
    expect(prepared.activities).toBe(original.activities);
    expect(prepared.assessments.find(a => a.kind === "unit_gate")?.candidateActivityKeys).toHaveLength(1);
  });
});
