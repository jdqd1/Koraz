import { describe, expect, it, vi } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { V2EnrollmentIdSchema, V2PathVersionIdSchema } from "@cediah/contracts";
import { studentFixture, fixtureId } from "./fixtures";
import { maintenanceFixture } from "./maintenance-fixtures";
import { V2PathScreen } from "./path-screen";
import { RouteContent } from "./route-content";
import { UnitActivities } from "./curriculum";
import { actionLocation, resumedActivityLocation, recommendationTitle, unitActivityProgress } from "./curriculum-model";
import { RouteReason } from "./route-reason";

vi.mock("next/navigation", () => ({ usePathname: () => "/aprendizaje/rutas/prueba", useSearchParams: () => new URLSearchParams(), useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }) }));

describe("unit and objective curriculum", () => {
  it("links directly to the selected unit deck and preserves the catalog origin", () => {
    const { path, state } = studentFixture();
    const origin = "/aprendizaje?materia=" + fixtureId(10) + "&tema=" + fixtureId(11);
    path.units[1]!.flashcards = [{ id: fixtureId(20), front: "Pregunta de ejemplo", back: "Respuesta de ejemplo" }];
    const html = renderToStaticMarkup(<V2PathScreen path={path} state={state} focusUnit="unit-b" returnTo={origin} />);
    expect(html).toContain("Flashcards de la unidad");
    expect(html).toContain("#tarjetas-unit-b");
    expect(html).toContain("pestana=resources");
    expect(html).toContain(encodeURIComponent(origin));
    const resources = renderToStaticMarkup(<V2PathScreen path={path} state={state} returnTo={origin}
      context={{ unit: "unit-b", tab: "resources", origin }} />);
    expect(resources).toContain('id="tarjetas-unit-b"');
    expect(resources).toContain("Pregunta de ejemplo");
    expect(resources).toContain("leccion=unit-b");
  });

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
    expect(html).not.toContain("Objetivo:");
    expect(html.indexOf("actividad-study-a")).toBeLessThan(html.indexOf("actividad-relate-a"));
    expect(html.indexOf("actividad-relate-a")).toBeLessThan(html.indexOf("actividad-practice-a"));
    expect((html.match(/data-done="true"/g) ?? []).length).toBe(2);
  });
  it("uses topic titles without adding ordinals to repeated formats", () => {
    const { path, state } = studentFixture();
    const unit = path.units[0]!;
    const choice = unit.activities!.find(activity => activity.kind === "single_choice")!;
    unit.activities!.push({ ...choice, key: "private-looking-key" }, { ...choice, key: "third", displayTitle: "Territorios vasculares" });
    const topic = unit.objectives[0]!.title;
    const html = renderToStaticMarkup(<UnitActivities path={path} state={state} unit={unit} />);
    expect(html).not.toContain(`<strong>${topic}</strong>`);
    expect(html).not.toMatch(/\(\d+\/\d+\)/);
    expect(html).toContain("Territorios vasculares");
    expect(html).toContain('id="actividad-private-looking-key"');
    expect(html).not.toContain(">private-looking-key<");
    const active = { ...state, nextAction: { ...state.nextAction, kind: "activity" as const, key: choice.key } };
    expect(recommendationTitle(path, active)?.title).toBe("Pregunta de opción múltiple");
    choice.displayTitle = "Trayecto de la vena cava inferior";
    const page = renderToStaticMarkup(<V2PathScreen path={path} state={active} />);
    expect(page).toContain(`<h2>${choice.displayTitle}</h2>`);
    expect(page).toContain(`<strong>${choice.displayTitle}</strong>`);
    expect(page).not.toContain("Elegir la respuesta correcta");
    expect(page).not.toMatch(/\(\d+\/\d+\)/);
  });
  it("uses the published activity title on resume even when the row is completed", () => {
    const { path, state } = studentFixture("resume");
    const unit = path.units[0]!;
    const first = unit.activities![0]!;
    first.displayTitle = "aorta";
    state.nextActionContext = { unitKey: unit.key, objectiveKey: first.objectiveKey, activityKey: first.key };
    const html = renderToStaticMarkup(<V2PathScreen path={path} state={state} />);
    expect(html).toContain("<h2>aorta</h2>");
    expect(html).toContain("<strong>aorta</strong>");
    expect(html).not.toContain(`<strong>${unit.objectives[0]!.title}</strong>`);
  });
  it("shows only the selected unit and its objective's activities without changing progress", () => {
    const fixture = studentFixture();
    const before = JSON.stringify(fixture.state);
    const html = renderToStaticMarkup(<UnitActivities path={fixture.path} state={fixture.state} unit={fixture.path.units[0]!} />);
    expect(html).toContain(fixture.path.units[0]!.title);
    expect(html).toContain("actividad-study-a");
    expect(html).toContain("actividad-relate-a");
    expect(html).toContain("actividad-practice-a");
    expect(html).not.toContain("actividad-apply-b");
    expect(html).not.toContain("Comparar dos situaciones nuevas");
    expect(html).toContain('aria-current="step"');
    expect(html.match(/aria-label="Practicar de nuevo"/g)).toHaveLength(2);
    expect(html.match(/aria-label="Abrir actividad"/g)).toHaveLength(1);
    expect(html).not.toMatch(/>(Completada|Practicar de nuevo|Abrir actividad)</);
    const future = renderToStaticMarkup(<UnitActivities path={fixture.path} state={fixture.state} unit={fixture.path.units[1]!} />);
    expect(future).not.toContain("<button");
    expect(JSON.stringify(fixture.state)).toBe(before);
  });
  it("shows only the activity count when unit progress is unknown", () => {
    const fixture = studentFixture();
    expect(unitActivityProgress(fixture.path.units[0]!, fixture.state)).toEqual({ total: 3, completed: 2, covered: 0 });
    expect(unitActivityProgress(fixture.path.units[1]!, fixture.state)).toEqual({ total: 3, completed: 0, covered: 0 });
    expect(unitActivityProgress(fixture.path.units[0]!, { ...fixture.state, activityProgress: undefined })).toBeNull();
    expect(unitActivityProgress(fixture.path.units[0]!, null)).toBeNull();
    const html = renderToStaticMarkup(<RouteContent path={fixture.path} state={{ ...fixture.state, activityProgress: undefined }} />);
    expect(html).toContain("3 actividades");
    expect(html).not.toContain("Completada</span>");
  });
  it("keeps activities separated when a unit has more than one objective", () => {
    const fixture = studentFixture();
    const first = fixture.path.units[0]!, second = fixture.path.units[1]!;
    const path = { ...fixture.path, units: [{ ...first, objectives: [...first.objectives, ...second.objectives], activities: [...first.activities!, ...second.activities!] }] };
    const html = renderToStaticMarkup(<RouteContent path={path} state={fixture.state} />);
    expect(html).toContain("actividad-apply-b");
    expect(html.indexOf("actividad-relate-a")).toBeLessThan(html.indexOf("actividad-apply-b"));
    expect(html.match(/<ol/g)).toHaveLength(1);
  });
  it("joins recommendations to their unit and opens the recommended unit initially", () => {
    const fixture = studentFixture();
    const state = { ...fixture.state, nextAction: { ...fixture.state.nextAction, key: "practice-b" }, nextActionContext: { unitKey: "unit-b", objectiveKey: "objective-b" } };
    expect(actionLocation(fixture.path, state).unit?.key).toBe("unit-b");
    const html = renderToStaticMarkup(<RouteContent path={fixture.path} state={state} />);
    expect(html).toContain('id="leccion-unit-b"');
    expect(html).not.toContain('id="leccion-unit-a"');
  });
  it("keeps revoked, maintenance, missing and mismatched state unlaunchable", () => {
    const fixture = maintenanceFixture();
    for (const [path, state] of [[{ ...fixture.path, access: "revoked" as const }, fixture.state], [fixture.path, { ...fixture.state, availability: "maintenance" as const }], [fixture.path, null], [fixture.path, { ...fixture.state, pathVersionId: fixtureId(66) as typeof fixture.state.pathVersionId }]] as const) {
      const html = renderToStaticMarkup(<RouteContent path={path} state={state} />);
      expect(html).not.toContain('aria-label="Abrir actividad"');
      expect(html).not.toContain('aria-current="step"');
    }
  });
  it("formats UTC reasons for people and retains the exact instant", () => {
    const instant = "2026-10-14T05:00:14.480Z";
    const html = renderToStaticMarkup(<RouteReason reason={`La próxima comprobación será después de ${instant}`} timeZone="America/Caracas" />);
    expect(html).toContain(`dateTime="${instant}"`);
    expect(html).toContain("14 oct");
    expect(html).not.toContain(`>${instant}<`);
  });
});
