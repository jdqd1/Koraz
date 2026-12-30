import "server-only";
import { getLearningHome } from "./guided-learning-api";

export async function getLearningReviewCenter(minutes: 5 | 10 | 20) {
  const legacy = await getLearningHome(minutes);
  return { home: legacy.status === "ready" ? legacy.home : null };
}
