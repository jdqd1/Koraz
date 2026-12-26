import { describe, expect, it } from "vitest";
import { RoutePackageSchema } from "@cediah/contracts";
import { guidedV2Fixture, guidedV2FixtureId as id } from "./helpers/guided-v2-fixtures.js";
import { conceptReports } from "../src/guided-learning/v2/concepts.js";
import type { GuidedV2EvidenceResponse } from "../src/guided-learning/v2/evidence.js";

const pkg = guidedV2Fixture();
const guide = { kind: "guide" as const, title: "Anatomía", slug: "anatomia", contentId: id(60), sectionId: null, anchor: null, heading: null };
const section = { ...guide, sectionId: id(61), anchor: "maxilar", heading: "Arteria maxilar" };
pkg.concepts = [{ id: id(40), title: "Arteria maxilar", resources: [guide, section].map(({ contentId, sectionId }) => ({ contentId, sectionId })) },
  { id: id(41), title: "Arteria facial", resources: [] }];
pkg.objectives[0]!.conceptIds = [id(40)];
pkg.activities.find(a => a.key === "short-1")!.conceptIds = [id(41)];
const time = (day: number) => new Date(Date.UTC(2026, 5, day));
function answer(n: number, key: string, score01 = 1): GuidedV2EvidenceResponse {
  const a = pkg.activities.find(item => item.key === key + "-1")!;
  return { kind: "response", id: id(n), attemptId: id(n + 100), semanticKey: "r" + n, at: time(n).toISOString(),
    objectiveKey: a.objectiveKey, activityKey: a.key, equivalenceKey: a.equivalenceKey, modality: a.representation,
    phase: a.phase, purpose: "learning", gradingSource: "server", score01, valid: true, assisted: false, responseKey: null };
}
function report(events: GuidedV2EvidenceResponse[], day = 12, hidden = new Set<string>()) {
  return conceptReports(pkg, events, time(day), hidden, [guide, section]).find(r => r.title === "Arteria maxilar")!;
}
describe("formative feedback by concept", () => {
  it("ignores studies, assisted, private, duplicate, self-graded and unrelated evidence", () => {
    const miss = answer(1, "choice", 0);
    expect(report([miss, miss, answer(2, "short", 0), answer(3, "study"), { ...answer(4, "apply"), assisted: true },
      { ...answer(5, "match"), gradingSource: "self" }, answer(6, "sequence")], 12, new Set([id(106)]))).toMatchObject({ level: "unrated", resource: null });
  });
  it("prioritizes the section, re-evaluates review and ages mastery", () => {
    const errors = [answer(1, "choice", 0), answer(2, "apply", 0)];
    expect(report(errors)).toMatchObject({ level: "priority", recurring: true, resource: { anchor: "maxilar" } });
    const reviewed = [...errors, ...["match", "sequence", "choice", "apply", "match", "sequence"].map((key, i) =>
      ({ ...answer(i + 3, key), purpose: "review" as const }))];
    expect(report(reviewed.slice(0, 3)).level).toBe("review");
    expect(report(reviewed.slice(0, 5)).level).toBe("developing");
    expect(report(reviewed)).toMatchObject({ level: "mastered", resource: null });
    expect(report(reviewed, 50).level).toBe("developing");
  });
  it("rejects broken references and duplicate normalized names", () => {
    expect(RoutePackageSchema.safeParse(pkg).success).toBe(true);
    expect(RoutePackageSchema.safeParse({ ...pkg, concepts: [] }).success).toBe(false);
    expect(RoutePackageSchema.safeParse({ ...pkg, concepts: [...pkg.concepts!, { id: id(56), title: " ARTERÍA   maxilar ", resources: [] }] }).success).toBe(false);
  });
});
