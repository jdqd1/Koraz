import { describe, expect, it, vi, beforeEach } from "vitest";
import { renderToString } from "react-dom/server";
import { studentFixture } from "./fixtures";

const api = vi.hoisted(() => ({ getLearningV2Home: vi.fn(), getLearningV2Path: vi.fn(), getLearningV2State: vi.fn() }));
const center = vi.hoisted(() => ({ getLearningReviewCenter: vi.fn() }));
vi.mock("@/lib/server/learning-review-center", () => center);
vi.mock("@/lib/server/guided-learning-api", () => api);
vi.mock("next/navigation", () => ({ redirect: (path: string) => { throw new Error(path); }, useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));
vi.mock("../review-launcher", () => ({ ReviewLauncher: ({ minutes }: { minutes: number }) => <main data-engine="guided-v1">Repaso v1: {minutes}</main> }));
import LearningReviewPage from "@/app/aprendizaje/repaso/page";

beforeEach(() => { vi.resetAllMocks(); center.getLearningReviewCenter.mockResolvedValue({ home: null, routes: [], unavailable: false }); });
describe("T032 review page dispatch", () => {
  it("loads the common center with the requested duration", async () => {
    const html = renderToString(await LearningReviewPage({ searchParams: Promise.resolve({ minutos: "5" }) }));
    expect(html).toContain("Repasos pendientes");
    expect(center.getLearningReviewCenter).toHaveBeenCalledWith(5);
    expect(api.getLearningV2Path).not.toHaveBeenCalled();
  });
  it("redirects legacy V2 reviews to the shared collection", async () => {
    await expect(LearningReviewPage({ searchParams: Promise.resolve({ motor: "guided-v2" }) })).rejects.toThrow("/flashcards");
  });
});
