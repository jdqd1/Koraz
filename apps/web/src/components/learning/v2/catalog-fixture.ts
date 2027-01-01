import type { V2Card, V2Path, V2State } from "./model";

export const catalogId = (n: number) => "b2800000-0000-4000-8000-" + String(n).padStart(12, "0");
const subjects = ["Anatomía", "Fisiología", "Patología"];
const topics = ["Cabeza", "Abdomen", "Cardiovascular", "Inflamación"];
const examples: [string, number, number, number, number][] = [
  ["Neurocráneo", 0, 0, 7, 12], ["Viscerocráneo", 0, 0, 0, 8], ["Peritoneo", 0, 1, 6, 9],
  ["Ciclo cardíaco", 1, 2, 4, 6], ["Gasto cardíaco", 1, 2, 0, 6],
  ["Inflamación aguda", 2, 3, 4, 4], ["Inflamación crónica", 2, 3, 3, 3],
];

export const catalogUnits: V2Path["units"] = ["Huesos", "Vasos", "Nervios", "Linfáticos"].map((title, i) => ({
  key: "unit-" + i, title, objectives: [], flashcards: [],
  activities: Array.from({ length: i < 2 ? 4 : 2 }, (_, j) => ({
    key: "activity-" + i + "-" + j, objectiveKey: "objective-" + i, kind: "study", phase: "learn", required: true,
    displayTitle: i === 1 ? ["Arterias meníngeas y circulación diploica", "Polígono arterial y relación ósea",
      "Senos venosos de la duramadre y venas emisarias", "Reconocimiento de los territorios vasculares y relaciones anatómicas"][j] : title,
  })),
}));

export function catalogFixture(card: V2Card, state: V2State) {
  const paths = examples.map(([title, subject, topic, done, total], index) => ({
    ...card, title, slug: "ejemplo-" + index, id: catalogId(10 + index), enrollmentId: done ? catalogId(30 + index) : null,
    activityCount: total, completed: done === total, location: {
      subject: subjects[subject]!, subjectOrder: subject, subjectId: catalogId(50 + subject), topic: topics[topic]!,
      topicOrder: topic, topicId: catalogId(60 + topic), position: index,
    },
  }));
  const states = paths.flatMap((path, index) => path.enrollmentId ? [{
    ...state, enrollmentId: path.enrollmentId, plannedRequiredActivities: path.activityCount,
    completedActivities: examples[index]![3], completedAt: path.completed ? "2026-10-03T12:00:00Z" : null,
  }] : []);
  const current = states[0]!;
  current.activityProgress = catalogUnits.flatMap((unit, i) => unit.activities!.map((item, j) => ({
    key: item.key, status: j < [4, 2, 1, 0][i]! ? "completed" as const : "pending" as const,
  })));
  current.nextAction = { kind: "resume", key: catalogId(90), reason: "Sesión abierta" };
  current.nextActionContext = { unitKey: "unit-1", objectiveKey: "objective-1", activityKey: "activity-1-2" };
  if (current.maintenance) current.maintenance = { ...current.maintenance, activities: catalogUnits.flatMap(unit =>
    unit.activities!.map(({ key, objectiveKey }) => ({ key, objectiveKey, reason: "Abrir actividad" }))) };
  return { items: paths, states, nextCursor: null };
}
