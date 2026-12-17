import "server-only";
import { getLearningPaths, getLearningV2Paths, getLearningV2State } from "./guided-learning-api";
import { mergeCards, isV2Card, stateMatches, type RouteCard, type V2Card, type V2State } from "@/components/learning/v2/model";
import type { LearningPathCard } from "@cediah/contracts";

async function collectPages<T extends { id: string }>(read: (cursor?: string) => Promise<{
  items: T[]; nextCursor: string | null;
} | null>) {
  const items = new Map<string, T>();
  const seen = new Set<string>();
  let cursor: string | undefined;
  do {
    const page = await read(cursor);
    if (!page) return { items: [...items.values()], unavailable: true };
    for (const item of page.items) items.set(item.id, item);
    cursor = page.nextCursor ?? undefined;
    if (cursor && seen.has(cursor)) return { items: [...items.values()], unavailable: true };
    if (cursor) seen.add(cursor);
  } while (cursor);
  return { items: [...items.values()], unavailable: false };
}

/** Scope embedded progress to this request and the enrolled revision. */
export async function getEnrolledV2Catalog() {
  const embedded = new Map<string, V2State | null>();
  const catalog = await collectPages<V2Card>(async cursor => {
    const result = await getLearningV2Paths(cursor, true);
    if (result.status !== "ready") return null;
    const { items, states } = result.value;
    if (states !== undefined) {
      for (const card of items) if (card.enrollmentId) embedded.set(card.enrollmentId, null);
      for (const state of states) embedded.set(state.enrollmentId, state);
    }
    return result.value;
  });
  async function readState(card: V2Card) {
    if (!card.enrollmentId) return null;
    const state = embedded.get(card.enrollmentId);
    if (state !== undefined) return stateMatches(card, state) ? state : null;
    const result = await getLearningV2State(card.enrollmentId);
    return result.status === "ready" && stateMatches(card, result.value.state) ? result.value.state : null;
  }
  return { ...catalog, readState };
}

export async function getLearningOverview() {
  const [v1, v2] = await Promise.all([
    collectPages<LearningPathCard>(async cursor => {
      const result = await getLearningPaths(cursor);
      return result.status === "ready" ? result : null;
    }),
    getEnrolledV2Catalog(),
  ]);
  const paths: RouteCard[] = mergeCards(v1.items, v2.items);
  const v2Routes = await Promise.all(paths.filter(isV2Card).filter(card => card.enrollmentId).map(async card =>
    ({ card, state: await v2.readState(card) })));
  return { paths, v2Routes, v1Unavailable: v1.unavailable, v2Unavailable: v2.unavailable };
}

export type LearningOverview = Awaited<ReturnType<typeof getLearningOverview>>;
