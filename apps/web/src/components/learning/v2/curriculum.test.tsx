import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { V2EnrollmentIdSchema, V2PathVersionIdSchema } from "@cediah/contracts";
import { studentFixture, fixtureId } from "./fixtures";
import { maintenanceFixture } from "./maintenance-fixtures";
import { RouteContent } from "./route-content";
import { UnitActivities, CurriculumResources } from "./curriculum";
import { actionLocation, resumedActivityLocation, recommendationTitle, unitActivityProgress, unitRecommendation } from "./curriculum-model";
import { V2MapPanel } from "./map-panel";
import { RouteReason } from "./route-reason";
import { ROOT_MAP_ROUTE } from "../map/map-route";

vi.mock("next/navigation", () => ({ usePathname: () => "/aprendizaje/rutas/prueba", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

describe("unit and objective curriculum", () => {
  it("restores the confirmed activity when resuming, including an answer awaiting closure", () => {
    const fixture = studentFixture("resume");
    const activity = { key: "practice-b", objectiveKey: "objective-b", phase: "retrieve", representation: "text",
      prompt: "Explica la relación.", kind: "short_answer", payload: { maxChars: 200 } } as const;
    const attempt = { ...fixture.attempt, purpose: "activity" as const, activeActivity: activity };
    expect(resumedActivityLocation(fixture.path, fixture.state, attempt)).toMatchObject({
      unit: { key: "unit-b" }, activity: { key: "practice-b" }, objective: { key: "objective-b" },
    });
    const accepted = { activityKey: "practice-b", answer: { kind: "short_answer" as const, text: "Una relación sintética." },
      serverAcceptedAt: "2026-10-04T12:00:00Z", score01: 1, feedback: { explanation: "Correcto", commonError: "" } };
    expect(resumedActivityLocation(fixture.path, fixture.state, { ...attempt, activeActivity: null, acceptedResponses: [accepted] }).activity?.key).toBe("practice-b");
    const pathWithImage = { ...fixture.path, units: fixture.path.units.map(unit => unit.key !== "unit-b" ? unit : {
      ...unit, activities: [...unit.activities!, { key: "visual-b", objectiveKey: "objective-b", kind: "image_target" as const, phase: "apply" as const, required: true }],
    }) };
    expect(resumedActivityLocation(pathWithImage, fixture.state, { ...attempt, accessiblePractice: { sourceActivityKey: "visual-b" } }).activity?.key).toBe("visual-b");
    for (const other of [{ ...attempt, enrollmentId: V2EnrollmentIdSchema.parse(fixtureId(99)) }, { ...attempt, pathVersionId: V2PathVersionIdSchema.parse(fixtureId(99)) },
      { ...attempt, purpose: "assessment" as const }, { ...attempt, activeActivity: { ...activity, key: "retired-child" } }]) {
      expect(resumedActivityLocation(fixture.path, fixture.state, other)).toEqual(actionLocation(fixture.path, fixture.state));
    }
  });
  it("keeps every activity in its original order, with visible completed rows and a named objective", () => {
    const fixture = studentFixture();
    const html = renderToStaticMarkup(<UnitActivities path={fixture.path} state={fixture.state} unit={fixture.path.units[0]!} />);
    expect(html).not.toContain("<details");
    expect(html).toContain("Objetivo:");
    expect(html.indexOf("Leer y comprender")).toBeLessThan(html.indexOf("Relacionar conceptos"));
    expect(html.indexOf("Relacionar conceptos")).toBeLessThan(html.indexOf("Elegir la respuesta correcta"));
    expect((html.match(/data-done="true"/g) ?? []).length).toBe(2);
  });
  it("distinguishes untitled activities using only their public objective and curriculum order", () => {
    const { path, state } = studentFixture();
    const unit = path.units[0]!;
    const choice = unit.activities!.find(activity => activity.kind === "single_choice")!;
    unit.activities!.push({ ...choice, key: "private-looking-key" }, { ...choice, key: "third", displayTitle: "Territorios vasculares" });
    const topic = unit.objectives[0]!.title;
    const html = renderToStaticMarkup(<UnitActivities path={path} state={state} unit={unit} />);
    expect(html).not.toContain(`Elegir la respuesta correcta · ${topic}`);
    for (const ordinal of [1, 2]) expect(html).toContain(`Elegir la respuesta correcta (${ordinal}/2)`);
    expect(html).toContain("Territorios vasculares");
    expect(html).toContain('id="actividad-private-looking-key"');
    expect(html).not.toContain(">private-looking-key<");
    const active = { ...state, nextAction: { ...state.nextAction, kind: "activity" as const, key: choice.key } };
    expect(recommendationTitle(path, active)?.title).toBe(`Elegir la respuesta correcta · ${topic} (1/2)`);
  });
  it("shows only the selected unit and its objective's activities without changing progress", () => {
    const fixture = studentFixture();
    const before = JSON.stringify(fixture.state);
    const html = renderToStaticMarkup(<UnitActivities path={fixture.path} state={fixture.state} unit={fixture.path.units[0]!} />);
    expect(html).toContain('aria-label="Actividades de Explicar la relación entre los conceptos A y B"');
    expect(html).toContain("Leer y comprender");
    expect(html).toContain("Relacionar conceptos");
    expect(html).toContain("Elegir la respuesta correcta");
    expect(html).not.toContain("Resolver un caso");
    expect(html).not.toContain("Comparar dos situaciones nuevas");
    expect(html).toContain('aria-current="step"');
    expect(JSON.stringify(fixture.state)).toBe(before);
  });
  it("keeps per-unit consumption separate from whole-route mastery and displays missing data honestly", () => {
    const fixture = studentFixture();
    expect(unitActivityProgress(fixture.path.units[0]!, fixture.state)).toEqual({ total: 3, completed: 2, covered: 0 });
    expect(unitActivityProgress(fixture.path.units[1]!, fixture.state)).toEqual({ total: 3, completed: 0, covered: 0 });
    expect(unitActivityProgress(fixture.path.units[0]!, { ...fixture.state, activityProgress: undefined })).toBeNull();
    expect(unitActivityProgress(fixture.path.units[0]!, null)).toBeNull();
    const html = renderToStaticMarkup(<RouteContent path={fixture.path} state={{ ...fixture.state, activityProgress: undefined }} />);
    expect(html).toContain("Estado por cargar");
    expect(html).not.toContain("Completada</span>");
  });
  it("keeps activities separated when a unit has more than one objective", () => {
    const fixture = studentFixture();
    const first = fixture.path.units[0]!, second = fixture.path.units[1]!;
    const path = { ...fixture.path, units: [{ ...first, objectives: [...first.objectives, ...second.objectives], activities: [...first.activities!, ...second.activities!] }] };
    const html = renderToStaticMarkup(<RouteContent path={path} state={fixture.state} />);
    const groups = html.match(/<section[^>]*aria-label="Objetivo:[\s\S]*?<\/section>/g)!;
    expect(groups).toHaveLength(2);
    expect(groups[0]).toContain("Relacionar conceptos");
    expect(groups[0]).not.toContain("Resolver un caso");
    expect(groups[1]).toContain("Resolver un caso");
    expect(groups[1]).not.toContain("Relacionar conceptos");
  });
  it("joins recommendations to their unit and opens the recommended unit initially", () => {
    const fixture = studentFixture();
    const state = { ...fixture.state, nextAction: { ...fixture.state.nextAction, key: "practice-b" }, nextActionContext: { unitKey: "unit-b", objectiveKey: "objective-b" } };
    expect(actionLocation(fixture.path, state).unit?.key).toBe("unit-b");
    const html = renderToStaticMarkup(<RouteContent path={fixture.path} state={state} />);
    expect(html).toContain('id="leccion-unit-b"');
    expect(html).not.toContain('id="leccion-unit-a"');
  });
  it("offers an authorized activity of the selected unit and never bypasses an open session", () => {
    const fixture = maintenanceFixture();
    const unit = fixture.path.units[1]!;
    expect(unitRecommendation(fixture.path, fixture.state, unit)?.target).toEqual({ kind: "activity", key: "practice-b" });
    const resume = { ...fixture.state, nextAction: { kind: "resume" as const, key: fixtureId(4), reason: "Sesión pendiente" } };
    expect(unitRecommendation(fixture.path, resume, unit)).toMatchObject({ kind: "resume", target: undefined, unit: { key: "unit-a" } });
    expect(unitRecommendation(fixture.path, { ...fixture.state, maintenance: undefined }, unit)).toBeNull();
  });
  it("offers pending work in the selected unit before routine reviews, while retaining remediation", () => {
    const fixture = maintenanceFixture(), unit = fixture.path.units[1]!;
    const state = { ...fixture.state, nextActionContext: { unitKey: unit.key, objectiveKey: "objective-b" },
      nextAction: { kind: "review" as const, key: "review-b", reason: "Repaso pendiente" },
      maintenance: { ...fixture.state.maintenance, reviewBatch: [{ key: "review-b", objectiveKey: "objective-b", dueAt: "2026-10-03T02:30:00.000Z" }] } };
    expect(unitRecommendation(fixture.path, state, unit)).toMatchObject({ kind: "activity", target: { kind: "activity", key: "practice-b" } });
    const html = renderToStaticMarkup(<V2MapPanel meta={{ ...fixture, state, unitKey: unit.key }} route={ROOT_MAP_ROUTE} onClose={() => {}} onSelectUnit={() => {}} />);
    expect(html.slice(0, html.indexOf("<footer"))).not.toContain("Repasar</button>");
    expect(html).not.toContain('role="tablist"');
    expect(html.slice(html.indexOf("<footer"))).toContain("Continuar actividad");
    expect(unitRecommendation(fixture.path, { ...state, nextAction: { ...state.nextAction, kind: "remediate" } }, unit)).toMatchObject({ kind: "remediate", target: undefined });
    expect(unitRecommendation(fixture.path, { ...state, maintenance: undefined }, unit)).toMatchObject({ kind: "review", target: undefined });
  });
  it("makes an available admission the selected unit's main action and preserves its goal", () => {
    const fixture = maintenanceFixture("review"), unit = fixture.path.units[1]!;
    const state = { ...fixture.state, maintenance: { ...fixture.state.maintenance, activities: [],
      placements: [{ objectiveKey: "objective-b", assessmentKey: "diagnosis", status: "available" as const,
        prerequisiteKeys: ["objective-a"], missingObjectiveKeys: [], availableAfter: null, requiredXp: 20, remainingXp: 0 }] } };
    expect(actionLocation(fixture.path, state, "diagnosis", "objective-b")).toMatchObject({
      unit: { key: unit.key }, objective: { key: "objective-b" }, activity: undefined,
    });
    expect(recommendationTitle(fixture.path, state, unit)).toMatchObject({ kind: "gate", diagnostic: true, title: "Diagnóstico para avanzar",
      target: { kind: "assessment", key: "diagnosis", objectiveKey: "objective-b" }, unit: { key: unit.key } });
    const html = renderToStaticMarkup(<V2MapPanel meta={{ ...fixture, state, unitKey: unit.key }} route={ROOT_MAP_ROUTE} onClose={() => {}} onSelectUnit={() => {}} />);
    expect(html.slice(html.indexOf("<footer"))).toContain("Hacer diagnóstico para avanzar");
    expect(html.slice(html.indexOf("<footer"))).not.toContain("Repasar</button>");
    for (const status of ["xp_required", "unavailable"] as const) {
      const blocked = { ...state, maintenance: { ...state.maintenance, placements: state.maintenance.placements.map(item => ({ ...item, status })) } };
      expect(unitRecommendation(fixture.path, blocked, unit)).toBeNull();
    }
  });
  it("keeps revoked, maintenance, missing and mismatched state unlaunchable", () => {
    const fixture = maintenanceFixture();
    for (const [path, state] of [[{ ...fixture.path, access: "revoked" as const }, fixture.state], [fixture.path, { ...fixture.state, availability: "maintenance" as const }], [fixture.path, null], [fixture.path, { ...fixture.state, pathVersionId: fixtureId(66) as typeof fixture.state.pathVersionId }]] as const) {
      const html = renderToStaticMarkup(<RouteContent path={path} state={state} />);
      expect(html).not.toContain("Abrir actividad</button>");
      expect(html).not.toContain('aria-current="step"');
    }
  });
  it("keeps resource references in their own unit and does not invent missing links", () => {
    const fixture = studentFixture();
    const first = renderToStaticMarkup(<CurriculumResources path={fixture.path} unit={fixture.path.units[0]!} />);
    expect(first).toContain('href="https://example.test/source-a"');
    expect(first).toContain("Página 2");
    const second = renderToStaticMarkup(<CurriculumResources path={fixture.path} unit={fixture.path.units[1]!} />);
    expect(second).not.toContain("source-a");
    expect(second).toContain("no tiene recursos de referencia asociados");
  });
  it("shows the selected unit count without including overall route progress", () => {
    const fixture = studentFixture();
    const html = renderToStaticMarkup(<V2MapPanel meta={{ ...fixture, unitKey: "unit-b" }} route={ROOT_MAP_ROUTE} onClose={() => {}} />);
    expect(html).toContain("0 de 3 completadas");
    expect(html).not.toContain("2 actividades completadas de 6");
    expect(html).not.toContain("Progreso de la ruta");
    expect(html).not.toContain("Otra unidad");
    expect(html).not.toContain('role="tablist"');
    expect(html.slice(html.indexOf("<footer"))).toContain("Abrir ruta");
  });
  it("formats UTC reasons for people and retains the exact instant", () => {
    const instant = "2026-10-14T05:00:14.480Z";
    const html = renderToStaticMarkup(<RouteReason reason={`La próxima comprobación será después de ${instant}`} timeZone="America/Caracas" />);
    expect(html).toContain(`dateTime="${instant}"`);
    expect(html).toContain("14 oct");
    expect(html).not.toContain(`>${instant}<`);
  });
});
