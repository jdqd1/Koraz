import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { studentFixture, fixtureId } from "./fixtures";
import { V2PublicPathSchema, V2RouteStateSchema } from "@cediah/contracts";
import { actionLabel, actionTarget, mergeCards, routeHref, stateMatches } from "./model";
import { CatalogDetail } from "../catalog-detail";
import { LearningPathCard } from "../learning-path-card";
import { V2SessionEntry } from "./session-entry";
import { learningVisualPaths } from "../learning-visual-fixtures";
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/aprendizaje/rutas/practica-por-objetivos",
  useSearchParams: () => new URLSearchParams(),
}));

describe("T028 shared learner state", () => {
  it("renders progress and resources without historic gates, XP or due reviews", () => {
    for (const mode of ["completed", "critical", "review"]) {
      const f = studentFixture(mode);
      const html = renderToString(<CatalogDetail card={f.card} initialPath={f.path} state={f.state} />);
      expect(html).toContain("Recursos");
      expect(html).not.toMatch(/Repasar|XP|Aprendizaje comprobado|repasos pendientes/);
      expect(renderToString(<LearningPathCard path={f.card} />)).not.toContain("Repaso a largo plazo");
    }
  });
  it("rejects state belonging to a different enrollment or adopted version", () => {
    const f = studentFixture();
    expect(stateMatches(f.path, V2RouteStateSchema.parse({ ...f.state, enrollmentId: fixtureId(66) }))).toBe(false);
    const otherPath = V2PublicPathSchema.parse({ ...f.path, pathVersionId: fixtureId(67) });
    expect(stateMatches(otherPath, f.state)).toBe(false);
    const html = renderToString(<CatalogDetail card={f.card} initialPath={otherPath} state={f.state} />);
    expect(html).toContain("No pudimos cargar el estado confirmado"); expect(html).not.toContain("Continuar</button>");
  });
  it("preserves pinned v1 enrollment and gives v2 priority only when enrolled or unenrolled", () => {
    const v1 = learningVisualPaths[0]!, f = studentFixture();
    const id = f.card.id;
    expect(mergeCards([{ ...v1, id }], [{ ...f.card, enrollmentId: null }])[0]).toMatchObject({ enrollment: v1.enrollment });
    expect(mergeCards([{ ...v1, id, enrollment: null }], [f.card])[0]).toEqual(f.card);
  });
  it("keeps v1 card markup and distinguishes missing/revoked state from zeros", () => {
    expect(renderToString(<LearningPathCard path={learningVisualPaths[0]!} />)).toContain("min aprox.");
    const f = studentFixture("revoked"); expect(renderToString(<CatalogDetail card={f.card} initialPath={f.path} state={null} />)).toContain("Tu historial se conserva");
    expect(renderToString(<CatalogDetail card={studentFixture().card} initialPath={studentFixture().path} state={null} />)).not.toContain("0 repasos");
  });
  it("renders empty units and does not make a none action launchable", () => {
    const f = studentFixture("empty"); expect(renderToString(<CatalogDetail card={f.card} initialPath={f.path} state={null} />)).toContain("no tiene unidades disponibles");
    const none = studentFixture("none"); const html = renderToString(<CatalogDetail card={none.card} initialPath={none.path} state={none.state} />); expect(html).not.toContain(none.state.nextAction.reason); expect(html).not.toContain("Continuar</button>");
  });
  it("maps server-selected action kinds and encodes only safe catalog return URLs", () => {
    const f = studentFixture(); expect(actionTarget(f.state.nextAction)).toEqual({ kind: "activity", key: "practice-a" });
    expect(actionTarget({ kind: "retention", key: "retention7", reason: "Due" })).toBeNull();
    expect(actionTarget(studentFixture("resume").state.nextAction)).toBeNull();
    expect(actionLabel(studentFixture("review").state.nextAction)).toBe("Ver ruta");
    expect(routeHref("a/b", "unit", "https://evil.test")).toBe("/aprendizaje/rutas/a%2Fb?leccion=unit#leccion-unit");
    expect(routeHref("route", undefined, "/aprendizaje")).toContain("returnTo=%2Faprendizaje");
  });
});
