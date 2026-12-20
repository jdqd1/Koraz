import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { LearningPathScreen } from "./learning-path-screen";
import { learningVisualPathDetail } from "./learning-visual-fixtures";
import { LessonDetailPanel } from "./map/lesson-detail-panel";
import { mapVisualLevel, mapFixtureId } from "./map/map-visual-fixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/aprendizaje/rutas/fixture" }));
vi.mock("./map/map-provider", () => ({ useMapWorkspace: () => ({ client: {}, level: null }) }));

describe("essential activity visibility (H03)", () => {
  it("keeps guide-only steps and steps without alternatives in the route", () => {
    const path = structuredClone(learningVisualPathDetail);
    const unit = path.version.units[0]!;
    const step = unit.steps[0]!;
    step.title = "Guía esencial visible";
    step.options = [{ ...step.options[0]!, projection: "guide", label: "Consultar lectura esencial" }];
    const mixed = { ...step, id: "a1000000-0000-4000-8000-000000009998", title: "Guía o cuestionario",
      options: [step.options[0]!, { ...step.options[0]!, id: "a1000000-0000-4000-8000-000000009997", projection: "quiz" as const, label: "Resolver cuestionario" }] };
    unit.steps = [step, mixed, { ...step, id: "a1000000-0000-4000-8000-000000009999", title: "Paso sin material", options: [] }];
    path.version.units = [unit];
    const html = renderToString(<LearningPathScreen path={path} progress={null} upgrade={null} />);
    expect(html).toContain("Guía esencial visible");
    expect(html.match(/<strong>Consultar lectura esencial<\/strong>/g)).toHaveLength(2);
    expect(html).toContain("Resolver cuestionario");
    expect(html).toContain("Paso sin material");
    expect(html).toContain("Material no disponible");
  });

  it("keeps the map as a summary and links to the unit containing the complete activity set", () => {
    const level = mapVisualLevel({ nodeId: mapFixtureId(2), entryId: mapFixtureId(200), unitStableKey: "leccion-0" });
    const lesson = level.selectedLesson!;
    expect(lesson).not.toBeNull();
    lesson.activities[0]!.title = "Guía esencial visible";
    lesson.activities[0]!.options[0]!.projection = "guide";
    lesson.activities[1]!.title = "Paso sin material";
    lesson.activities[1]!.options = [];
    const html = renderToString(<LessonDetailPanel lesson={lesson} onClose={vi.fn()} />);
    expect(html).toContain("Abrir ruta");
    expect(html).toContain(`leccion=${lesson.unitStableKey}`);
    expect(html).not.toContain('role="tablist"');
  });
});
