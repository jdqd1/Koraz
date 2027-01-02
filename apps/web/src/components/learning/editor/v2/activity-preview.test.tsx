import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { toV2PublicActivity, V2PublicActivitySchema } from "@cediah/contracts";
import { activityCatalogV2, activityExampleV2, activityModesV2, activityPresetGroupsV2 } from "./activity-catalog";
import { ActivityStudentPreviewV2 } from "./activity-student-preview";
import { activityTypesV2 } from "./activity-model";
import { editorV2FixturePackage } from "./editor-fixtures";
import { ActivityEditorV2 } from "./activity-editor";
import { addActivityV2 } from "./activity-model";
import { draftFromRouteV2 } from "./editor-model";
import { editorV2FixtureRoute } from "./editor-fixtures";

describe("activity examples and student preview", () => {
  const main = activityPresetGroupsV2.flatMap(group => group.presets);
  const presets = main.flatMap(kind => activityModesV2[kind] ?? [kind]);
  it("explains all available presets and declares their creation count", () => {
    expect(main).toHaveLength(7);
    expect(activityModesV2.short_answer).toEqual(["short_answer", "constructed_response", "card"]);
    expect(new Set(presets).size).toBe(presets.length);
    expect(new Set(presets)).toEqual(new Set(Object.keys(activityTypesV2).filter(key=>!["causal_map","comparison","reasoning","prediction","error"].includes(key))));
    for (const preset of presets) {
      expect(activityCatalogV2[preset].purpose.length).toBeGreaterThan(30);
    }
    expect(activityCatalogV2.mechanism.count).toBe(3);
    expect(activityCatalogV2.error.count).toBe(4);
  });
  it.each(presets)("renders an interactive %s example from student DTOs", preset => {
    const examples = activityExampleV2(preset);
    for (const item of examples) expect(V2PublicActivitySchema.safeParse(toV2PublicActivity(item)).success).toBe(true);
    const html = renderToStaticMarkup(<ActivityStudentPreviewV2 activity={examples[0]!} activities={examples} example />);
    expect(html).not.toContain("Ejemplo interactivo");
    expect(html).not.toContain("Reiniciar");
    expect(html).toContain(examples[0]!.prompt.replace(/&/g, "&amp;"));
    expect(html).not.toContain("Respuesta modelo");
    expect(html).not.toContain("Criterios para comparar");
  });
  it("can preview an unfinished case without throwing or inventing a child", () => {
    const item = activityExampleV2("case")[0]!;
    if (item.kind !== "case") throw new Error("Expected case");
    item.payload.stages = [];
    expect(renderToStaticMarkup(<ActivityStudentPreviewV2 activity={item} />)).toContain("Vincula una pregunta");
  });
  it("does not mutate the draft or reveal solutions before the student's response", () => {
    const pkg = editorV2FixturePackage();
    const before = JSON.stringify(pkg);
    for (const item of pkg.activities) {
      const html = renderToStaticMarkup(<ActivityStudentPreviewV2 activity={item} activities={pkg.activities} assets={pkg.assets} />);
      expect(html).toContain("Reiniciar");
      expect(html).not.toContain("Opción correcta");
      expect(html).not.toContain("Respuesta modelo");
    }
    expect(JSON.stringify(pkg)).toBe(before);
  });
  it("keeps the result visible while editing without accepting a student response", () => {
    const activity = activityExampleV2("short_answer")[0]!;
    const html = renderToStaticMarkup(<ActivityStudentPreviewV2 activity={activity} interactive={false} />);
    expect(html).not.toContain("Vista previa");
    expect(html).not.toContain("En directo");
    expect(html).toMatch(/<textarea[^>]*disabled=""/);
    expect(html).not.toContain("Reiniciar");
    expect(html).not.toContain("Respuesta modelo");
  });
  it("opens every blank activity preset with one editable prompt in configuration and a safe preview", () => {
    for (const preset of presets) {
      const draft = draftFromRouteV2(editorV2FixtureRoute());
      draft.package = addActivityV2(draft.package, preset, "objective");
      expect(draft.package.activities.slice(8)).toHaveLength(preset === "case" ? 2 : activityCatalogV2[preset].count);
      const activity = draft.package.activities[8]!;
      const unit = draft.package.units[0]!;
      unit.activityKeys = [activity.key, ...unit.activityKeys.filter(key => key !== activity.key)];
      const before = JSON.stringify(draft);
      const html = renderToStaticMarkup(<ActivityEditorV2 setSelectedKey={() => {}} draft={draft} disabled={false} onChange={() => {}} />);
      const configuration = /<aside[^>]*aria-label="Configuración de la actividad"[^>]*>([\s\S]*?)<\/aside>/.exec(html)?.[1];
      expect(configuration).toContain('data-field-path="package.activities.8.prompt"');
      expect(configuration).toContain('data-field-path="package.activities.8.feedback.explanation"');
      expect(html.match(/data-field-path="package.activities.8.prompt"/g)).toHaveLength(1);
      expect(html.match(/data-student-preview/g)).toHaveLength(1);
      expect(html).toContain("Escribe");
      expect(JSON.stringify(draft)).toBe(before);
    }
  });
});
