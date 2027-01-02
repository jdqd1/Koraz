import { V2PublicPathSchema, V2PathCardSchema, V2RouteStateSchema, V2HomeSnapshotSchema, V2AttemptManifestSchema } from "@cediah/contracts";
export const fixtureId = (n: number) => `b2800000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const time = "2026-10-03T12:00:00.000Z";
export function studentFixture(mode = "ready") {
  const unenrolled = mode === "available" || mode === "empty";
  const completed = ["completed", "mastered", "consolidated", "review", "critical"].includes(mode);
  const mastered = ["mastered", "consolidated", "review", "critical"].includes(mode);
  const consolidated = mode === "consolidated";
  const path = V2PublicPathSchema.parse({ engineVersion: "guided-v2", policyVersion: "guided-v2.0", pathId: fixtureId(1), pathVersionId: fixtureId(2), slug: "practica-por-objetivos", title: "Práctica por objetivos", summary: "Ruta sintética para comprobar navegación, evidencia y repaso.", topicLabel: "Fisiología", coverKey: "heart", access: mode === "revoked" ? "revoked" : unenrolled ? "available" : "enrolled", enrollmentId: unenrolled ? null : fixtureId(3),
    units: mode === "empty" ? [] : [{ key: "unit-a", title: "Comprender y recuperar", objectives: [{ key: "objective-a", title: "Explicar la relación entre los conceptos A y B", criticality: "core" }], activities: [
      { key: "study-a", objectiveKey: "objective-a", kind: "study", phase: "learn", required: true, scaffold: "explanation" },
      { key: "relate-a", objectiveKey: "objective-a", kind: "match", phase: "elaborate", required: true },
      { key: "practice-a", objectiveKey: "objective-a", kind: "single_choice", phase: "retrieve", required: true }],
      resources: [{ key: "source-a", title: "Guía de conceptos A y B", citation: "Referencia sintética de prueba.", locator: { heading: "Conceptos A y B", sectionPath: [], page: 2 }, url: "https://example.test/source-a" }] },
      { key: "unit-b", title: "Aplicar y comprobar", objectives: [{ key: "objective-b", title: "Comparar dos situaciones nuevas", criticality: "high_yield" }], activities: [
        { key: "study-b", objectiveKey: "objective-b", kind: "study", phase: "learn", required: true, scaffold: "worked_example" },
        { key: "practice-b", objectiveKey: "objective-b", kind: "short_answer", phase: "retrieve", required: true },
        { key: "apply-b", objectiveKey: "objective-b", kind: "case", phase: "apply", required: true }], resources: [] }] });
  const state = V2RouteStateSchema.parse({ engineVersion: "guided-v2", enrollmentId: fixtureId(3), pathVersionId: fixtureId(2), rowVersion: 4, completedActivities: completed ? 6 : 2, dispensedActivities: 0, plannedRequiredActivities: 6, completedAt: completed ? time : null, masteredAt: mastered ? time : null, consolidatedAt: consolidated ? time : null, dueReviews: mode === "review" ? 2 : 0,
    objectives: [{ objectiveKey: "objective-a", label: mode === "critical" ? "reinforce" : mastered ? "mastered" : "learning", objectiveScore: mastered ? 90 : 50, criticalErrorOpen: mode === "critical", assisted: false, applicationDemonstrated: mastered, reviewDue: mode === "review", firstMasteredAt: mastered ? time : null, firstConsolidatedAt: consolidated ? time : null }, { objectiveKey: "objective-b", label: mastered ? "mastered" : "new", objectiveScore: mastered ? 90 : null, criticalErrorOpen: false, assisted: false, applicationDemonstrated: mastered, reviewDue: mode === "review", firstMasteredAt: mastered ? time : null, firstConsolidatedAt: consolidated ? time : null }],
    activityProgress: path.units.flatMap(unit => unit.activities ?? []).map((activity, index) => ({ key: activity.key, status: completed || index < 2 ? "completed" : "pending" })),
    nextActionContext: { unitKey: "unit-a", objectiveKey: "objective-a" },
    nextAction: mode === "completed" ? { kind: "none", key: null, reason: "Ruta completada" } : mode === "review" ? { kind: "review", key: "review-a", reason: "Ofrecer hasta diez repasos; puedes continuar en otra rama" } : mode === "critical" ? { kind: "remediate", key: "practice-a", reason: "Refuerza el objetivo esencial antes de abrir sus actividades dependientes" } : mode === "none" ? { kind: "none", key: null, reason: "No hay una actividad elegible; puedes pausar o elegir otra rama" } : mode === "resume" ? { kind: "resume", key: fixtureId(4), reason: "Reanudar el intento abierto" } : { kind: "activity", key: "practice-a", reason: "Practica la relación entre los conceptos A y B" } });
  const card = V2PathCardSchema.parse({ engineVersion: "guided-v2", policyVersion: "guided-v2.0", id: path.pathId, pathVersionId: path.pathVersionId, enrollmentId: path.enrollmentId, slug: path.slug, title: path.title, summary: path.summary, coverKey: path.coverKey, topicLabel: path.topicLabel, unitCount: 2, completed, mastered, consolidated });
  state.maintenance = { generatedAt: time, timeZone: "UTC", diagnostic: { status: "unavailable", assessmentKey: null },
    activities: path.units.flatMap(unit => (unit.activities ?? []).map(({ key, objectiveKey }) => ({ key, objectiveKey, reason: "Abrir" }))),
    reviewBatch: [], agenda: [], gates: [], blockers: [], remediation: [], exhaustedBanks: [] };
  const home = V2HomeSnapshotSchema.parse({ engineVersion: "guided-v2", generatedAt: time, activePath: unenrolled ? null : card, dueReviews: state.dueReviews, nextAction: unenrolled ? null : state.nextAction });
  const attempt = V2AttemptManifestSchema.parse({ engineVersion: "guided-v2", attemptId: fixtureId(4), enrollmentId: state.enrollmentId, pathVersionId: state.pathVersionId, policyVersion: "guided-v2.0", purpose: mode === "review" ? "review" : "activity", rowVersion: 1, status: "open", activeActivity: null, acceptedResponses: [] });
  return { path, state, card, home, attempt };
}
