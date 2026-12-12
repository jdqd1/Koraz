import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { LearningHomeSchema } from "@cediah/contracts";
import { learningVisualHome } from "./learning-visual-fixtures";
import { studentFixture, fixtureId } from "./v2/fixtures";
import type { LearningOverview } from "@/lib/server/learning-overview";
import { LearningDashboardRoutes } from "./learning-dashboard-routes";
import { LearningPoints } from "./v2/motivation";
import { maintenanceFixture } from "./v2/maintenance-fixtures";
import { requiredActivityLabel, v1RouteSummary, v2RouteSummary } from "./route-summary";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

const homeWithoutRoutes = { ...learningVisualHome, activePath: null, tasks: [] };
function overview(v2Routes: LearningOverview["v2Routes"], v2Unavailable = false): LearningOverview {
  return { paths: v2Routes.map(route => route.card), v2Routes, v2Unavailable, v1Unavailable: false };
}

describe("F05 confirmed route summaries", () => {
  it("marks the actual completed IDs and keeps recommendations within the announced enrollment", () => {
    const home = structuredClone(learningVisualHome);
    home.activePath = { ...home.activePath!, completedSteps: 1, totalSteps: 3, progressPercent: 33,
      steps: [1, 2, 3].map(n => ({ id: fixtureId(n), title: `Paso ${n}`, state: n === 3 ? "completed" : "not_started" })) };
    home.tasks = [{ ...home.tasks[0]!, title: "Otra matrícula", kind: "step", enrollmentId: fixtureId(90) }];
    const html = renderToStaticMarkup(<LearningDashboardRoutes home={home} overview={null} />);
    expect(html).toContain("Paso 3: completada");
    expect(html).toContain("Paso 1: pendiente");
    expect(html).not.toContain("Otra matrícula");
    expect(html).not.toContain("Ruta completada.");
    expect(html).toContain("1 de 3 actividades obligatorias completadas");
  });
  it("accepts old snapshots without inventing per-activity completion or mastery", () => {
    const home = LearningHomeSchema.parse(learningVisualHome);
    const summary = v1RouteSummary(home.activePath!);
    expect(summary).toMatchObject({ steps: null, mastery: null, consolidation: null, covered: null });
    expect(renderToStaticMarkup(<LearningDashboardRoutes home={home} overview={null} />)).not.toContain("Progreso por actividades");
  });
  it("separates completed, covered and optional work from evidence and XP", () => {
    const { state } = studentFixture();
    const summary = v2RouteSummary({ ...state, completedActivities: 2, dispensedActivities: 3, plannedRequiredActivities: 6,
      masteredAt: null, consolidatedAt: null });
    expect(requiredActivityLabel(summary)).toBe("2 de 6 actividades obligatorias completadas");
    expect(summary).toMatchObject({ covered: 3, mastery: false, consolidation: false });
  });
  it("shows only-V2 routes without a false onboarding empty state", () => {
    const { state, card } = studentFixture();
    const dashboard = renderToStaticMarkup(<LearningDashboardRoutes home={homeWithoutRoutes} overview={overview([{ card, state }])} />);
    expect(dashboard).not.toContain("Explorar rutas");
    expect(dashboard).toContain(card.title);
    expect(dashboard).toContain(`/aprendizaje/rutas/${card.slug}`);
    expect(dashboard).not.toContain("Empieza con una ruta");
  });
  it("keeps the next unit, required progress and due reviews visible without exposing internal recommendations", () => {
    const { card, state } = studentFixture("review");
    const route = { card, state: { ...state, completedActivities: 3, dispensedActivities: 2, dueReviews: 1 } };
    const html = renderToStaticMarkup(<LearningDashboardRoutes home={homeWithoutRoutes} overview={overview([route])} />);
    expect(html).toContain(">Mis rutas</h2>");
    expect(html).toContain("3 de 6 actividades obligatorias completadas");
    expect(html).toContain("1 repaso pendiente");
    expect(html).not.toContain(state.nextAction.reason);
    expect(html).toContain(`/aprendizaje/rutas/${card.slug}?leccion=unit-a#leccion-unit-a`);
    const details = html.slice(html.indexOf("<details"), html.indexOf("</details>"));
    expect(details).toContain("Aprendizaje comprobado");
    expect(details).toContain("Repaso a largo plazo pendiente");
    expect(details).toContain("2 actividades cubiertas por aprendizaje previo");
  });
  it("keeps the route available without inventing progress if the summary cannot load", () => {
    const { card } = studentFixture();
    const html = renderToStaticMarkup(<LearningDashboardRoutes home={homeWithoutRoutes} overview={overview([{ card, state: null }], true)} />);
    expect(html).toContain("Reintentar");
    expect(html).toContain("No pudimos cargar tu progreso");
    expect(html).toContain(`href="/aprendizaje/rutas/${card.slug}"`);
    expect(html).not.toContain("<progress");
    expect(html).not.toContain("<details");
    expect(renderToStaticMarkup(<LearningDashboardRoutes home={homeWithoutRoutes} overview={overview([])} />)).toContain("Explorar rutas");
  });
  it("groups distinct routes under a single heading and keeps the matching task and unit", () => {
    const { card, state } = studentFixture();
    const html = renderToStaticMarkup(<LearningDashboardRoutes home={learningVisualHome} overview={overview([{ card, state }])} />);
    expect(html.match(/<h2/g)).toHaveLength(1);
    expect(html.match(/<article/g)).toHaveLength(2);
    expect(html).toContain(learningVisualHome.tasks.find(task => task.kind === "resume")!.href);
    expect(html).toContain(`/aprendizaje/rutas/${card.slug}?leccion=unit-a`);
    expect(html).toContain("Ver todas");
  });
  it("keeps the adopted version once even when the older home links to the same route", () => {
    const { card, state } = studentFixture();
    const home = { ...learningVisualHome, activePath: { ...learningVisualHome.activePath!, pathHref: `/aprendizaje/rutas/${card.slug}?leccion=old` } };
    const html = renderToStaticMarkup(<LearningDashboardRoutes home={home} overview={overview([{ card, state }])} />);
    expect(html.match(/<article/g)).toHaveLength(1);
    expect(html).not.toContain("leccion=old");
    expect(html).toContain("leccion=unit-a");
  });
  it("keeps loaded routes and a single retry when both sources report errors", () => {
    const { card, state } = studentFixture();
    const html = renderToStaticMarkup(<LearningDashboardRoutes home={null} overview={overview([{ card, state }], true)} />);
    expect(html).toContain(card.title);
    expect(html.match(/Reintentar/g)).toHaveLength(1);
    expect(html).not.toContain("Explorar rutas");
  });
  it("does not announce an unrelated unit's diagnostic XP goal", () => {
    const { path, state } = studentFixture();
    state.maintenance = maintenanceFixture().state.maintenance;
    state.motivation = { totalXp: 0, routeXp: 0, extraToday: 0, practiceOffers: [],
      rules: { firstRecall: 5, mastery: 10, consolidation: 15, practice: 2, recovery: 5, dailyLimit: 20 } };
    state.maintenance.placements = [{ objectiveKey: path.units[1]!.objectives[0]!.key,
      status: "xp_required", requiredXp: 20, remainingXp: 20, assessmentKey: null,
      prerequisiteKeys: [], missingObjectiveKeys: [], availableAfter: null }];
    const html = renderToStaticMarkup(<LearningPoints path={path} state={state} unitKey={path.units[0]!.key} />);
    expect(html).not.toContain("XP para habilitar el diagnóstico");
  });
});
