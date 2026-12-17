import "server-only";
import { getLearningHome, getLearningV2Path } from "./guided-learning-api";
import { getEnrolledV2Catalog } from "./learning-overview";
import { stateMatches } from "@/components/learning/v2/model";

export async function getReviewRoutes() {
  const catalog = await getEnrolledV2Catalog();
  const routes = await Promise.all(catalog.items.filter(card => card.enrollmentId).map(async card => {
    const [detail, state] = await Promise.all([getLearningV2Path(card.slug), catalog.readState(card)]);
    const path = detail.status === "ready" ? detail.value.path : null;
    return { card, path, state: path && stateMatches(path, state) ? state : null };
  }));
  return { routes, unavailable: catalog.unavailable };
}

export async function getLearningReviewCenter(minutes: 5 | 10 | 20) {
  const [legacy, objectives] = await Promise.all([getLearningHome(minutes), getReviewRoutes()]);
  return { home: legacy.status === "ready" ? legacy.home : null, ...objectives };
}
