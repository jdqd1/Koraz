import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { safeLearningReturnHref } from "@/lib/learning-navigation";
import LearningPage from "./page";

const overview = vi.hoisted(() => vi.fn());
const features = vi.hoisted(() => ({ guidedLearning: true }));
vi.mock("@/lib/server/current-user", () => ({
  getCurrentUser: async () => ({ status: "authenticated", features }),
}));
vi.mock("@/lib/server/learning-overview", () => ({ getLearningOverview: overview }));
vi.mock("next/navigation", () => ({ useSearchParams: () => new URLSearchParams(), redirect: (url: string) => { throw new Error(url); } }));

describe("guided learning entry", () => {
  it.each(["hoy", "rutas", "progreso"])("normalizes legacy %s returns", tab => {
    const legacy = "/aprendizaje?tab=" + tab;
    expect(safeLearningReturnHref(legacy)).toBe("/aprendizaje");
    expect(safeLearningReturnHref("/aprendizaje/rutas/demo?leccion=uno&returnTo=" + encodeURIComponent(legacy)))
      .toBe("/aprendizaje/rutas/demo?leccion=uno&returnTo=%2Faprendizaje#leccion-uno");
  });

  it("opens the catalog without extra navigation", async () => {
    overview.mockResolvedValueOnce({ paths: [], v2Routes: [], v1Unavailable: false, v2Unavailable: false });
    const html = renderToStaticMarkup(await LearningPage());
    expect(html).toContain("Aún no hay rutas publicadas");
    expect(html).toContain("Mis rutas");
    expect(html).not.toContain("/aprendizaje/repaso");
  });
});
