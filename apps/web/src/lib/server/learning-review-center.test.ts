import { expect, it, vi } from "vitest";
import { getLearningReviewCenter } from "./learning-review-center";
vi.mock("server-only", () => ({}));
const api = vi.hoisted(() => ({ getLearningHome: vi.fn() }));
vi.mock("./guided-learning-api", () => api);
it("does not fetch route catalogs for personal review", async () => {
  api.getLearningHome.mockResolvedValue({ status: "ready", home: { tasks: [] } });
  expect(await getLearningReviewCenter(5)).toEqual({ home: { tasks: [] } });
  expect(api.getLearningHome).toHaveBeenCalledWith(5);
});
