import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { safeLearningReturnHref } from "@/lib/learning-navigation";
import LearningPage from "./page";

const overview = vi.hoisted(() => vi.fn());
const features = vi.hoisted(() => ({ guidedLearning: true, guidedLearningMap: true }));
vi.mock("@/lib/server/current-user", () => ({
  getCurrentUser: async () => ({ status: "authenticated", features }),
}));
vi.mock("@/lib/server/learning-overview", () => ({ getLearningOverview: overview }));
vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(url); } }));

describe("guided learning entry", () => {
  it("opens the map without loading the retired overview", async () => {
    await expect(LearningPage()).rejects.toThrow("/aprendizaje/mapa");
    expect(overview).not.toHaveBeenCalled();
  });

  it.each(["hoy", "rutas", "progreso"])("normalizes legacy %s returns", tab => {
    const legacy = "/aprendizaje?tab=" + tab;
    expect(safeLearningReturnHref(legacy)).toBe("/aprendizaje");
    expect(safeLearningReturnHref("/aprendizaje/rutas/demo?leccion=uno&returnTo=" + encodeURIComponent(legacy)))
      .toBe("/aprendizaje/rutas/demo?leccion=uno&returnTo=%2Faprendizaje#leccion-uno");
  });

  it("keeps routes accessible without tabs when the map is disabled", async () => {
    features.guidedLearningMap = false;
    overview.mockResolvedValueOnce({ paths: [], v2Routes: [], v1Unavailable: false, v2Unavailable: false });
    try {
      const html = renderToStaticMarkup(await LearningPage());
      expect(html).toContain("Aún no hay rutas publicadas");
      expect(html).toContain("/aprendizaje/repaso");
      expect(html).not.toContain("?tab=");
    } finally {
      features.guidedLearningMap = true;
    }
  });
});
