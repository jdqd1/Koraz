import { describe, expect, it, vi } from "vitest";
import { renderToString } from "react-dom/server";
import { LearningPathScreen } from "./learning-path-screen";
import { learningVisualPathDetail } from "./learning-visual-fixtures";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }), useSearchParams: () => new URLSearchParams(), usePathname: () => "/aprendizaje/rutas/fixture" }));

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
});
