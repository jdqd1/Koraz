import type { z } from "zod";
import type { LearningPathCard, V2PublicPathSchema, V2PathCardSchema, V2RouteStateSchema, V2HomeSnapshotSchema, V2AttemptManifestSchema } from "@cediah/contracts";
import { learningRouteHref } from "@/lib/learning-navigation";

export type V2Path = z.infer<typeof V2PublicPathSchema>;
export type V2Card = z.infer<typeof V2PathCardSchema>;
export type V2State = z.infer<typeof V2RouteStateSchema>;
export type V2Home = z.infer<typeof V2HomeSnapshotSchema>;
export type V2Attempt = z.infer<typeof V2AttemptManifestSchema>;
export type RouteCard = LearningPathCard | V2Card;
export const objectiveLabels = { new: "Por aprender", learning: "En práctica", mastered: "Comprobado", reinforce: "Por reforzar" } as const;
export const covers = {
  "back-muscles": "/anatomy/back-muscles.png", heart: "/anatomy/heart.png", intestines: "/anatomy/intestines.png", lungs: "/anatomy/lungs.png",
  "neck-muscles": "/anatomy/neck-muscles.png", pelvis: "/anatomy/pelvis.png", skull: "/anatomy/skull.png", thigh: "/anatomy/thigh.png",
} as const;
export function isV2Card(card: RouteCard): card is V2Card { return "engineVersion" in card && card.engineVersion === "guided-v2"; }
/** An existing v1 enrollment stays on its adopted engine until explicit upgrade. */
export function mergeCards(v1: LearningPathCard[], v2: V2Card[]): RouteCard[] {
  const cards: RouteCard[] = [...v1];
  const indexes = new Map(cards.map((item, index) => [item.id, index]));
  for (const card of v2) {
    const index = indexes.get(card.id) ?? -1;
    if (index < 0) { indexes.set(card.id, cards.length); cards.push(card); }
    else if (card.enrollmentId || isV2Card(cards[index]!) || !(cards[index] as LearningPathCard).enrollment) cards[index] = card;
  }
  return cards;
}
export function routeHref(slug: string, unit?: string, returnTo?: string | null) {
  return learningRouteHref(slug, { unit, origin: returnTo });
}
export function stateMatches(path: Pick<V2Path, "enrollmentId" | "pathVersionId">, state: V2State | null): state is V2State {
  return !!state && state.enrollmentId === path.enrollmentId && state.pathVersionId === path.pathVersionId;
}
export function actionLabel(action: V2State["nextAction"] | null) {
  return action?.kind === "resume" || action?.kind === "activity" ? "Continuar" : "Ver ruta";
}
export function actionTarget(action: V2State["nextAction"]) {
  return action.kind === "activity" && action.key ? { kind: "activity" as const, key: action.key } : null;
}
