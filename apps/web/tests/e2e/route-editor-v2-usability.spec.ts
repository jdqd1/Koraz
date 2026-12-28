import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const id = (index: number) => `fa000000-0000-4000-8000-${index.toString().padStart(12, "0")}`;
async function openEditor(page: Page, mode = "ready") {
  await page.route("**/api/v2/editor/learning-paths/source-catalog?**", (route) => route.fulfill({
    json: { topics: [{ id: id(3), title: "Tema sintético" }], items: [], nextCursor: null },
  }));
  await page.goto(`/visual-fixtures/editor-rutas-v2?estado=${mode}`);
  await expect(page.getByLabel("Título de la ruta", {exact:true})).toBeVisible();
  await expect(page.getByRole("tab", { name: "Unidades" })).toHaveAttribute("aria-selected", "true");
}
async function noOverflow(page: Page) {
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
}

test("editor owns the viewport and guards the back arrow when a draft has changed", async ({ page }) => {
  await openEditor(page, "new");
  await expect(page.locator(".app-sidebar:visible, .app-topbar:visible, .mobile-primary-nav:visible")).toHaveCount(0);
  const title = page.getByLabel("Título de la ruta", { exact: true });
  await title.fill("Ruta sin guardar");
  await expect(page.getByRole("tab")).toHaveCount(4);
  await expect(page.getByRole("tab", { name: "Actividades" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Ir al inicio" })).toHaveCount(0);
  const link = page.getByRole("link", { name: "Volver a rutas de aprendizaje" });
  await expect(link).toHaveAttribute("href", "/panel/rutas");
  await expect(link).toHaveText("");
  await link.press("Enter");
  await expect(page.getByRole("alertdialog")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(link).toBeFocused();
  await expect(title).toHaveValue("Ruta sin guardar");
});

test("the same navigator groups objectives and activities by unit", async ({ page, isMobile }) => {
  await openEditor(page);
  const nav = page.getByRole("complementary", { name: "Unidades" });
  const position = await nav.boundingBox();
  const objective = page.getByLabel("Objetivo de aprendizaje", { exact: true });
  await nav.getByRole("button", { name: "Añadir unidad" }).click();
  const unit = page.getByLabel("Nombre de la unidad");
  await expect(unit).toBeFocused();
  await page.keyboard.type("Otra unidad");
  await expect(unit).toHaveValue("Otra unidad");
  await expect(objective).toHaveCount(0);
  await page.getByRole("button", { name: "Añadir objetivo" }).click();
  await expect(objective).toBeFocused();
  await objective.fill("Nuevo contenido");
  await nav.getByRole("button", { name: /Unidad de ejemplo/ }).click();
  await expect(objective).toHaveValue("Relacionar los ejemplos");
  await nav.getByRole("button", { name: "Nuevo contenido" }).click();
  await expect(objective).toBeFocused();
  await expect(objective).toHaveValue("Nuevo contenido");
  await expect(unit).toHaveValue("Otra unidad");
  await noOverflow(page);
  await page.getByRole("button", { name: "Actividades", exact: true }).click();
  const activities = page.getByRole("complementary", { name: "Actividades por unidad" });
  if (!isMobile) expect(await activities.boundingBox()).toMatchObject({ x: position!.x, y: position!.y, width: position!.width });
  await expect(activities.getByRole("button", { name: /Otra unidad/ })).toHaveAttribute("aria-current", "true");
  await expect(page.locator("[data-activity-form]")).toHaveCount(0);
  await page.getByRole("button", { name: "Elegir actividad" }).click();
  await expect(page.getByLabel("Objetivo de nueva actividad").locator("option:checked")).toHaveText("Nuevo contenido");
  await page.getByRole("button", { name: "Cerrar selector de actividades" }).click();
  const colors = await activities.locator("svg[data-kind]").evaluateAll(items => items.map(item => getComputedStyle(item).color));
  expect(new Set(colors).size).toBeGreaterThan(1);
  await expect(activities.locator("h2 svg[data-color]")).toHaveCount(0);
  const other = activities.getByRole("button", { name: /Otra unidad/ });
  await expect(other).toHaveAttribute("aria-expanded", "true");
  await other.click();
  await page.getByRole("button", { name: "Objetivos", exact: true }).click();
  const second = nav.getByRole("button", { name: /Otra unidad/ });
  await expect(second).toHaveAttribute("aria-expanded", "false");
  await expect(nav.getByRole("button", { name: "Nuevo contenido" })).toBeHidden();
  await second.click();
  await page.getByRole("button", { name: "Actividades", exact: true }).click();
  await expect(other).toHaveAttribute("aria-expanded", "true");
  const first = activities.getByRole("button", { name: /Unidad de ejemplo/ });
  await first.click();
  await expect(first).toHaveAttribute("aria-expanded", "false");
  await first.click();
  await page.getByRole("button", { name: "Objetivos", exact: true }).click();
  await expect(nav.getByRole("button", { name: /Unidad de ejemplo/ })).toHaveAttribute("aria-expanded", "true");
  await expect(nav.getByRole("button", { name: "Relacionar los ejemplos" }).locator("svg")).toBeVisible();
  await expect(objective).toHaveValue("Relacionar los ejemplos");
});

test("sidebar add icons keep the same size in both unit views and assessments", async ({ page }) => {
  await openEditor(page);
  for (const name of ["Añadir unidad", "Añadir actividad", "Añadir evaluación"]) {
    if (name === "Añadir actividad") await page.getByRole("button", { name: "Actividades", exact: true }).click();
    if (name === "Añadir evaluación") await page.getByRole("tab", { name: "Evaluación y repaso" }).click();
    const icon = page.getByRole("button", { name, exact: true }).locator("svg");
    await expect(icon).toHaveCSS("width", "16px");
    await expect(icon).toHaveCSS("height", "16px");
  }
});

test("creating from an objective opens the panels and validation returns to the same activity", async ({ page }) => {
  await openEditor(page);
  await page.getByLabel("Objetivo de aprendizaje", { exact: true }).press("Enter");
  const prompt = page.getByLabel("Título", { exact: true });
  await expect(prompt).toBeFocused();
  await expect(page.getByLabel("Configuración de la actividad")).toBeVisible();
  await expect(page.locator("[data-student-preview]")).toBeVisible();
  await page.getByRole("button", { name: "Objetivos", exact: true }).click();
  await expect(page.locator("[data-activity-form]")).toHaveCount(0);
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveValue("");
  await noOverflow(page);
});

test("an invalid objective can be located from another unit", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button", { name: "Añadir unidad" }).click();
  await page.getByRole("button", { name: "Añadir objetivo" }).click();
  await page.getByRole("button", { name: /Unidad de ejemplo/ }).click();
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await page.locator("li").filter({ hasText: "Objetivo 2: revisa el nombre." }).getByRole("button", { name: "Ir al campo" }).click();
  await expect(page.getByLabel("Nombre de la unidad")).toHaveValue("Unidad 2");
  await expect(page.getByLabel("Objetivo de aprendizaje", { exact: true })).toBeFocused();
});

test("content and bank share the selected activity without exposing objective drag handles", async ({ page, isMobile }) => {
  await openEditor(page);
  const objective = page.getByRole("region", { name: "Relacionar los ejemplos" });
  await expect(objective.locator('[draggable="true"]')).toHaveCount(8);
  await expect(page.getByText("Conceptos y recursos")).toHaveCount(0);
  const row = objective.getByRole("button", { name: "Pregunta sintética", exact: true }).nth(1);
  if (!isMobile) {
    await expect(row).toHaveCSS("justify-content", "flex-start");
    await expect(row).toHaveCSS("text-align", "left");
    const actions = objective.getByRole("button", { name: "Duplicar actividad" }).nth(1).locator("../..");
    await expect(actions).toHaveCSS("opacity", "0");
    await row.hover();
    await expect(actions).toHaveCSS("opacity", "1");
    await page.mouse.move(0, 0);
    await row.focus();
    await expect(actions).toHaveCSS("opacity", "1");
  }
  await row.click();
  await expect(page.getByRole("tab", { name: "Unidades" })).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("button", { name: "Actividades", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Configuración de la actividad")).toBeVisible();
  await expect(page.locator("[data-activity-form]")).toHaveAttribute("data-activity-form", "choice");
  const preview = page.locator("[data-student-preview]");
  if (!isMobile) expect((await preview.boundingBox())!.width).toBeGreaterThan(540);
  await page.getByRole("button", { name: "Vista previa", exact: true }).click();
  await expect(page.getByLabel("Configuración de la actividad")).toHaveCount(0);
  if (!isMobile) expect((await preview.boundingBox())!.width).toBeGreaterThan(800);
  await page.locator('summary[aria-label="Estudio · Pregunta sintética"]').click();
  await expect(page.locator("[data-activity-form]")).toHaveAttribute("data-activity-form", "study");
  await page.getByRole("button", { name: "Objetivos", exact: true }).press("Enter");
  await expect(page.getByRole("button", { name: "Objetivos", exact: true })).toBeFocused();
  await expect(objective.getByRole("button", { name: "Pregunta sintética", exact: true }).first()).toHaveAttribute("data-selected", "true");
  await page.getByRole("button", { name: "Actividades", exact: true }).press("Enter");
  await expect(page.locator("[data-activity-form]")).toHaveAttribute("data-activity-form", "study");
  await noOverflow(page);
});

test("unit navigation keeps Add fixed and confirms removal of each kind of content", async ({page}) => {
  await openEditor(page);
  const button = (name: string) => page.getByRole("button", {name, exact:true});
  const units = page.getByRole("complementary", {name:"Unidades"});
  await expect(units.getByRole("heading", {name:/^(Unidades|Objetivos)\b/})).toHaveCount(0);
  await button("Añadir unidad").click();
  await page.getByLabel("Nombre de la unidad").fill("Unidad temporal");
  await button("Añadir objetivo").click();
  await page.getByLabel("Objetivo de aprendizaje", {exact:true}).fill("Objetivo temporal");
  const remove = async (name: string) => {
    const trigger = page.getByRole("complementary").getByRole("button", {name, exact:true}).last();
    await trigger.focus();
    await trigger.press("Enter");
    await expect(page.getByRole("alertdialog")).toBeVisible();
  };
  await remove("Eliminar objetivo");
  await button("Confirmar eliminación").click();
  await expect(page.getByLabel("Objetivo de aprendizaje", {exact:true})).toHaveCount(0);
  await button("Deshacer").click();
  await expect(page.getByLabel("Objetivo de aprendizaje", {exact:true})).toHaveValue("Objetivo temporal");
  await remove("Eliminar unidad");
  await expect(page.getByRole("alertdialog")).toContainText("1 objetivo");
  await button("Cancelar").click();
  await expect(page.getByLabel("Nombre de la unidad")).toHaveValue("Unidad temporal");
  await remove("Eliminar unidad");
  await button("Confirmar eliminación").click();
  await expect(page.getByLabel("Nombre de la unidad")).toHaveValue("Unidad de ejemplo");
  await remove("Eliminar unidad");
  await expect(page.getByRole("alertdialog")).toContainText("evaluaciones");
  await button("Entendido").click();
  await button("Actividades").click();
  const nav = page.getByRole("complementary", {name:"Actividades por unidad"});
  const add = nav.getByRole("button", {name:"Añadir actividad"});
  await expect(nav.getByRole("heading", {name:/^Actividades\b/})).toHaveCount(0);
  const before = await add.boundingBox();
  await nav.locator("summary").last().evaluate(el => {
    const list = el.closest("section")!.parentElement!;
    list.scrollTop = list.scrollHeight;
  });
  expect(await add.boundingBox()).toEqual(before);
  const trash = nav.getByRole("button", { name: "Eliminar actividad", exact: true });
  await trash.first().focus();
  await trash.first().press("Enter");
  await button("Confirmar eliminación").click();
  await expect(trash).toHaveCount(7);
  await expect(nav.locator('summary[aria-label^="Estudio ·"]')).toHaveCount(0);
  await noOverflow(page);
});

test("activity picker explains and previews every type before creating blank content", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button", { name: "Actividades", exact: true }).click();
  await page.getByRole("button", { name: "Añadir actividad", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Elegir actividad" });
  const types = dialog.getByRole("navigation", { name: "Tipos de actividad" }).locator("button");
  await expect(types).toHaveCount(7);
  for (const button of await types.all()) {
    await button.click();
    await expect(button).toHaveAttribute("aria-pressed", "true");
    await expect(dialog.getByText(/Cuándo usarla|Ejemplo interactivo|Reiniciar/)).toHaveCount(0);
    await expect(dialog).toHaveAccessibleDescription(/.{30}/);
    await expect(dialog.locator(`[id="${await dialog.getAttribute("aria-describedby")}"]`)).toBeVisible();
    const preview = dialog.locator("[data-student-preview]");
    await expect(preview).toBeInViewport({ ratio: 1 });
    expect(await preview.evaluate(el => {
      const panel = el.parentElement!;
      return panel.scrollTop === 0 && panel.scrollHeight <= panel.clientHeight + 1;
    })).toBe(true);
  }
  await dialog.getByRole("button", { name: "Respuesta abierta", exact: true }).click();
  const mode = dialog.getByRole("combobox", { name: "Modalidad" });
  await expect(mode.locator("option")).toHaveText(["Respuesta breve", "Explicación propia", "Tarjeta de recuperación"]);
  await expect(mode).toHaveValue("short_answer");
  for (const variant of ["constructed_response", "card"]) {
    await mode.selectOption(variant);
    await expect(dialog.getByLabel("Explica con tus palabras")).toBeVisible();
  }
  await mode.selectOption("short_answer");
  await dialog.getByLabel("Tu respuesta", { exact: true }).fill("tarjeta");
  await dialog.getByRole("button", { name: "Comprobar respuesta", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Respuesta modelo" })).toBeVisible();
  await dialog.getByRole("button", { name: "Parcial", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Respuesta de prueba enviada");
  await dialog.getByRole("button", { name: "Crear actividad", exact: true }).click();
  await expect(page.getByLabel("Título", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Título", { exact: true })).toHaveValue("");
  await expect(page.locator("[data-activity-form]")).toHaveCount(1);
});

test("guided templates show their linked stages and create a blank independent check", async ({page}) => {
  await openEditor(page);
  await page.getByRole("button", { name: "Actividades", exact: true }).click();
  await page.getByRole("button", { name: "Añadir actividad", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Elegir actividad" });
  for (const [kind, mode, count] of [["Estudio", "guided", 4], ["Caso progresivo", "reasoning", 4],
    ["Caso progresivo", "prediction", 3], ["Caso progresivo", "error", 3]] as const) {
    await dialog.getByRole("button", { name: kind, exact: true }).click();
    await dialog.getByLabel("Modalidad").selectOption(mode);
    await expect(dialog.getByRole("button", {name: /^Etapa /})).toHaveCount(count);
    await dialog.getByRole("button", {name: `Etapa ${count}`}).click();
    await expect(dialog.getByRole("radio")).toHaveCount(2);
    await expect(dialog.getByRole("button", {name: `Crear ${count + 1} actividades`})).toBeEnabled();
  }
  await dialog.getByRole("button", {name: "Crear 4 actividades"}).click();
  await expect(page.getByLabel("Narrativa de etapa 3", {exact:true})).toHaveValue("");
  await expect(page.getByLabel("Actividad de etapa 3", {exact:true}).locator("option:checked")).toHaveText("Comprobar en otro caso");
});

test("student preview follows live edits and keeps the private answer behind reveal", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button", { name: "Actividades", exact: true }).click();
  await page.locator('summary[aria-label="Estudio · Pregunta sintética"]').click();
  await page.getByLabel("Título", { exact: true }).fill("Lee este contenido antes de practicar");
  await page.getByLabel("Contenido de estudio", { exact: true }).fill("Contenido actualizado desde el lienzo editable.");
  const configuration = page.getByRole("complementary", { name: "Configuración de la actividad", exact: true });
  await expect(configuration.getByLabel("Título", { exact: true })).toBeVisible();
  const preview = page.locator("[data-student-preview]");
  await expect(preview).toContainText("Contenido actualizado desde el lienzo editable.");
  await expect(preview.getByText("En directo", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Vista previa", exact: true }).click();
  await expect(preview.getByRole("button", { name: "Reiniciar", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await expect(page.getByLabel("Contenido de estudio", { exact: true })).toHaveValue("Contenido actualizado desde el lienzo editable.");
  await page.locator('summary[aria-label="Tarjeta de recuperación · Pregunta sintética"]').click();
  await page.getByRole("button", { name: "Vista previa", exact: true }).click();
  await expect(preview.getByRole("heading", { name: "Respuesta modelo" })).toHaveCount(0);
  await preview.getByLabel("Explica con tus palabras").fill("Mi explicación de prueba");
  await preview.getByRole("button", { name: "Guardar mi respuesta" }).click();
  await expect(preview.getByRole("heading", { name: "Respuesta modelo" })).toBeVisible();
  await preview.getByRole("button", { name: "Reiniciar" }).click();
  await expect(preview.getByLabel("Explica con tus palabras")).toHaveValue("");
});

test("new route stays focused on essentials and keeps edits across content, evaluation and publication", async ({ page }, info) => {
  await openEditor(page, "new");
  await expect(page.getByRole("heading", { name: "Nueva ruta" })).toBeVisible();
  await expect(page.getByLabel("Descripción", {exact:true})).toBeHidden();
  await expect(page.getByText(/^Paso [1-5] de 5$/)).toHaveCount(0);
  await expect(page.getByLabel("Dirigida a", { exact: true })).toBeHidden();
  await page.getByLabel("Título de la ruta", { exact: true }).fill("Ruta nueva de ejemplo");
  await page.getByRole("tab", { name: "Detalles" }).click();
  await expect(page.getByLabel("Tema del catálogo")).toContainText("Tema sintético");
  await page.getByLabel("Tema del catálogo").selectOption(id(3));
  await expect(page.getByLabel("Descripción", {exact:true})).toHaveValue("Ruta nueva de ejemplo");
  await noOverflow(page);
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.screenshot({ path: info.outputPath("new-route.png"), fullPage: true });
  await page.screenshot({ path: info.outputPath("new-route-viewport.png") });
  await page.getByRole("tab", {name:"Unidades"}).click();
  await expect(page.getByRole("tab", {name:"Unidades", exact:true})).toHaveAttribute("aria-selected","true");
  await page.getByRole("button", { name: "Añadir objetivo", exact: true }).click();
  await expect(page.getByLabel("Objetivo de aprendizaje", { exact: true })).toBeFocused();
  await page.getByLabel("Objetivo de aprendizaje", { exact: true }).fill("Identificar las estructuras principales");
  await page.getByRole("button", {name:"Elegir tipo de actividad"}).click();
  await page.getByRole("menuitem", {name:"Estudio", exact:true}).click();
  await expect(page.getByLabel("Título", { exact: true })).toBeFocused();
  await page.getByLabel("Título", { exact: true }).fill("Lee la sección de estructuras");
  await page.getByRole("tab", { name: "Evaluación y repaso", exact: true }).click();
  await page.getByRole("button", { name: "Añadir evaluación", exact: true }).click();
  await page.getByRole("menuitem", { name: "Evaluación final" }).click();
  await expect(page.locator('[data-field-path="package.assessments.0.objectiveKeys"]')).toBeFocused();
  await page.getByRole("tab", { name: "Publicar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Revisión de la ruta" })).toBeVisible();
  await page.getByRole("tab", { name: "Unidades", exact: true }).click();
  await expect(page.getByLabel("Título de la ruta", { exact: true })).toHaveValue("Ruta nueva de ejemplo");
  await expect(page.getByLabel("Título", { exact: true })).toHaveValue("Lee la sección de estructuras");
  await page.getByRole("button", { name: "Objetivos", exact: true }).click();
  await expect(page.getByLabel("Objetivo de aprendizaje", { exact: true })).toHaveValue("Identificar las estructuras principales");
  await page.getByRole("tab", { name: "Detalles" }).click();
  await expect(page.getByLabel("Descripción", { exact: true })).toHaveValue("Ruta nueva de ejemplo");
  await noOverflow(page);
});

test("editing collapsed options preserves the package and saves the confirmed version", async ({ page }, info) => {
  await openEditor(page);
  await page.getByLabel("Título de la ruta", { exact: true }).fill("Ruta editada con el nuevo flujo");
  await expect(page.getByLabel("Dirigida a", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Portada", { exact: true })).toHaveCount(0);
  await page.locator("summary").filter({ hasText: "Ajustes del objetivo" }).click();
  await expect(page.getByLabel("Prioridad", { exact: true })).toBeVisible();
  await page.locator("summary").filter({ hasText: "Ajustes del objetivo" }).click();
  await expect(page.getByLabel("Objetivo de aprendizaje", { exact: true })).toHaveValue("Relacionar los ejemplos");
  await page.screenshot({ path: info.outputPath("objectives.png"), fullPage: true });
  await page.getByRole("button", { name: "Actividades", exact: true }).click();
  await expect(page.locator("[data-activity-form]")).toHaveCount(1);
  if (await page.getByRole("button", {name:"Guardar borrador", exact:true}).isEnabled()) await page.getByRole("button", { name: "Guardar borrador", exact: true }).click();
  await expect(page.getByText("Borrador al día", { exact: true })).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem("t023:fixture-server:ready")!));
  expect(saved.editVersion).toBe(2);
  expect(saved.definition.route.title).toBe("Ruta editada con el nuevo flujo");
  expect(saved.definition.route.audience).toBe("Estudiantes");
  expect(saved.definition.route.coverKey).toBe("heart");
  expect(saved.definition.objectives).toHaveLength(1);
  expect(saved.definition.activities).toHaveLength(8);
  expect(saved.bindings.sources[0].resourceRevisionId).toBe(id(6));
  const concept = { id: id(81), title: "Concepto existente", resources: [{ contentId: id(82), sectionId: null }] };
  await page.evaluate(({ saved, concept }) => {
    saved.definition.concepts = [concept];
    saved.definition.objectives[0].conceptIds = [concept.id];
    saved.definition.activities[0].conceptIds = [concept.id];
    sessionStorage.setItem("t023:fixture-server:ready", JSON.stringify(saved));
  }, { saved, concept });
  await page.reload();
  await expect(page.getByLabel("Título de la ruta", { exact: true })).toHaveValue("Ruta editada con el nuevo flujo");
  await page.getByLabel("Título de la ruta", { exact: true }).fill("Ruta con vínculos conservados");
  await page.getByRole("button", { name: "Guardar borrador", exact: true }).click();
  await expect(page.getByText("Borrador al día", { exact: true })).toBeVisible();
  const persisted = await page.evaluate(() => JSON.parse(sessionStorage.getItem("t023:fixture-server:ready")!).definition);
  expect(persisted.concepts).toEqual([concept]);
  expect(persisted.objectives[0].conceptIds).toEqual([concept.id]);
  expect(persisted.activities[0].conceptIds).toEqual([concept.id]);
  await noOverflow(page);
  const audit = await new AxeBuilder({ page }).include("[data-editor-surface]").analyze();
  expect(audit.violations).toEqual([]);
});

test("validation opens a collapsed source and focuses its invalid field", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("tab", { name: "Detalles" }).click();
  const source = page.getByRole("region", { name: "Fuente 1", exact: true });
  // A named section is exposed as a region; native details retain mounted inputs.
  await source.locator("summary").filter({ hasText: "Guía sintética" }).click();
  await page.getByLabel("Nombre de la fuente", { exact: true }).fill("");
  await source.locator("summary").filter({ hasText: "Fuente 1" }).click();
  await expect(page.getByLabel("Nombre de la fuente", { exact: true })).toBeHidden();
  await page.getByRole("button", { name: "Guardar borrador", exact: true }).click();
  await page.locator("li").filter({ hasText: "Fuente 1: revisa el nombre." }).getByRole("button", { name: "Ir al campo", exact: true }).click();
  await expect(page.getByLabel("Nombre de la fuente", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Nombre de la fuente", { exact: true })).toHaveAttribute("aria-invalid", "true");
  expect(await page.evaluate(() => sessionStorage.getItem("t023:fixture-server:ready"))).toBeNull();
});

test("objective essentials stay visible and advanced activity settings preserve saved data", async ({ page }, info) => {
  await openEditor(page);
  await page.getByRole("complementary", { name: "Unidades" }).getByRole("button", { name: "Relacionar los ejemplos" }).click();
  await expect(page.getByLabel("Objetivo de aprendizaje", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Objetivo de aprendizaje", { exact: true })).toBeFocused();
  await page.locator("summary").filter({ hasText: "Ajustes del objetivo" }).click();
  await expect(page.getByLabel("Acción del estudiante", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Prioridad", { exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("objective-form.png"), fullPage: true });
  const required = page.getByLabel(/^Obligatorio/);
  await expect(required).toBeChecked();
  await expect(required).toBeDisabled();
  await page.getByLabel("Prioridad", { exact: true }).selectOption("high_yield");
  // CORE objectives remain required. Switch criticality before changing this field.
  await expect(required).toBeEnabled();
  await required.uncheck();
  await page.getByRole("button", { name: "Actividades", exact: true }).click();
  await page.getByRole("button", { name: "Añadir actividad", exact: true }).click();
  await expect(page.getByRole("navigation", { name: "Tipos de actividad" }).locator("button")).toHaveCount(7);
  await page.getByRole("button", { name: "Cerrar selector de actividades" }).click();
  await page.locator('summary[aria-label="Estudio · Pregunta sintética"]').click();
  await expect(page.getByLabel("Contenido de estudio", { exact: true })).toBeVisible();
  await expect(page.getByLabel("Fase de aprendizaje", { exact: true })).toBeHidden();
  await expect(page.getByLabel("Apoyo del ejemplo", { exact: true })).toBeHidden();
  await page.getByLabel("Contenido de estudio", { exact: true }).fill("Contenido conservado después de ajustar la configuración.");
  await page.screenshot({ path: info.outputPath("activity-form.png"), fullPage: true });
  await page.locator("summary").filter({ hasText: "Opciones avanzadas" }).click();
  await page.getByLabel("Fase de aprendizaje", { exact: true }).selectOption("learn");
  await page.getByLabel("Actividad requerida", { exact: true }).uncheck();
  await page.locator("summary").filter({ hasText: "Opciones de estudio" }).click();
  await expect(page.getByLabel("Apoyo del ejemplo", { exact: true })).toHaveValue("explanation");
  await expect(page.getByText("Borrador al día", { exact: true })).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem("t023:fixture-server:ready")!));
  expect(saved.definition.objectives[0]).toMatchObject({ criticality: "high_yield", required: false, sourceKeys: ["source"] });
  const study = saved.definition.activities.find((activity: { key: string }) => activity.key === "study");
  expect(study).toMatchObject({ phase: "learn", required: false, sourceKeys: ["source"], payload: { body: "Contenido conservado después de ajustar la configuración.", scaffold: "explanation" } });
  expect(saved.definition.activities.find((activity: { key: string }) => activity.key === "choice").payload.correctKey).toBe("a");
  expect(saved.definition.units[0].activityKeys).toHaveLength(8);
  await noOverflow(page);
});

test("guide sections preview a pinned document and fill a distinct source without metadata inputs", async ({ page }, info) => {
  await page.route("**/api/v2/editor/learning-paths/source-sections/**", route => route.fulfill({ json: { sourceContentId: id(5), resourceRevisionId: id(6), documentSha256: "a".repeat(64), title: "Guía sintética", sections: [{ heading: "Arterias", body: "Fragmento original sobre el primer territorio." }, { heading: "Sistema porta", body: "Fragmento original sobre la relación entre dos territorios." }] } }));
  await openEditor(page);
  await page.getByRole("tab", { name: "Detalles" }).click();
  await page.getByRole("region", { name: "Fuente 1", exact: true }).locator("summary").filter({ hasText: "Guía sintética" }).click();
  for (const label of ["Cita bibliográfica", "Enlace HTTPS", "Estado bibliográfico", "Huella del documento"]) await expect(page.getByLabel(label, { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Elegir sección de la guía", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Secciones de la guía", exact: true });
  await dialog.getByRole("button", { name: "Sistema porta", exact: true }).click();
  await expect(dialog.getByLabel("Vista previa de la sección")).toHaveValue("Fragmento original sobre la relación entre dos territorios.");
  await page.screenshot({ path: info.outputPath("source-sections.png") });
  await dialog.getByRole("button", { name: "Usar esta sección", exact: true }).click();
  await expect(page.getByLabel("Nombre de la fuente", { exact: true })).toHaveValue("Guía sintética · Sistema porta");
  await expect(page.getByText("Borrador al día", { exact: true })).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem("t023:fixture-server:ready")!));
  expect(saved.definition.sources[0]).toMatchObject({ title: "Guía sintética · Sistema porta", documentSha256: "a".repeat(64), excerpt: "Fragmento original sobre la relación entre dos territorios.", locator: { heading: "Sistema porta", sectionPath: ["Sistema porta"], page: null } });
  expect(saved.definition.route).toMatchObject({ audience: "Estudiantes", coverKey: "heart" });
  await noOverflow(page);
});

test("objective controls and folding follow the objective across units and views", async ({ page, isMobile }) => {
  await openEditor(page);
  await expect(page.getByRole("button", { name: /Ayuda sobre objetivo de aprendizaje|Duplicar objetivo|Subir objetivo|Bajar objetivo/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Contraer objetivo" }).click();
  await expect(page.getByText("Ajustes del objetivo")).toHaveCount(0);
  await page.getByRole("button", { name: "Añadir unidad" }).click();
  await page.getByRole("button", { name: "Añadir objetivo" }).click();
  await page.getByLabel("Objetivo de aprendizaje", {exact:true}).fill("Un segundo objetivo");
  await page.getByRole("button", { name: /Unidad de ejemplo/ }).click();
  await page.getByRole("button", { name: "Actividades", exact: true }).click();
  await page.getByRole("button", { name: "Objetivos", exact: true }).click();
  await expect(page.getByRole("button", { name: "Expandir objetivo" })).toBeVisible();
  await page.getByRole("button", { name: "Un segundo objetivo" }).click();
  await expect(page.getByRole("button", { name: "Contraer objetivo" })).toBeVisible();
  await page.getByRole("button", { name: "Añadir objetivo" }).click();
  const moveUp = page.getByRole("button", { name: "Subir objetivo" });
  if (isMobile) {
    const actions = page.getByRole("button", { name: "Acciones de objetivo" });
    await expect(actions).toHaveCount(2);
    await actions.last().click();
    await expect(moveUp).toBeEnabled();
    await moveUp.press("Escape");
    await expect(actions.last()).toBeFocused();
  } else {
    await expect(moveUp).toHaveCount(2);
  }
  const audit = await new AxeBuilder({ page }).include("[data-editor-surface]").analyze();
  expect(audit.violations).toEqual([]);
});

test("assessment questions can be authored with answers in place and remain exclusive", async ({ page }, info) => {
  await openEditor(page);
  await page.getByRole("tab", { name: "Evaluación y repaso", exact: true }).click();
  await page.getByRole("button", { name: "Crear pregunta", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Elegir tipo de pregunta", exact: true });
  await expect(dialog.getByRole("button", { name: "Estudio", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Respuesta breve", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Respuesta abierta" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Crear pregunta", exact: true }).click();
  await expect(page.getByLabel("Título", { exact: true })).toBeFocused();
  await page.getByLabel("Título", { exact: true }).fill("¿Qué relación permite distinguir los dos territorios?");
  await expect(page.getByRole("button", { name: /Eliminar opción/ })).toHaveCount(0);
  await page.getByRole("button", { name: "Añadir opción", exact: true }).click();
  await page.getByRole("button", { name: "Eliminar opción 3", exact: true }).click();
  await page.getByLabel("Opción 1", { exact: true }).fill("Relación sustentada");
  await page.getByLabel("Opción 2", { exact: true }).fill("Relación intercambiada");
  const reason = page.getByLabel("Por qué es incorrecta: opción 2", { exact: true });
  await reason.fill("Intercambia los puntos de origen que permite distinguir la fuente.");
  await page.getByRole("radio", { name: "Marcar opción 2 como correcta" }).check();
  await expect(reason).toHaveCount(0);
  await page.getByRole("radio", { name: "Marcar opción 1 como correcta" }).check();
  await expect(reason).toHaveValue(/Intercambia/);
  await expect(page.locator("[data-student-preview]")).toContainText("Relación sustentada");
  await page.getByLabel("Explicación de la respuesta", { exact: true }).fill("Voy a comparar el punto de origen de cada relación. Ese dato permite distinguirlas aunque cambie el enunciado.");
  await page.screenshot({ path: info.outputPath("assessment-question.png"), fullPage: true });
  await expect(page.getByText("Borrador al día", { exact: true })).toBeVisible();
  const saved = await page.evaluate(() => JSON.parse(sessionStorage.getItem("t023:fixture-server:ready")!));
  const question = saved.definition.activities.at(-1);
  expect(question.use).toBe("final");
  expect(question.payload.correctKey).toBe("opcion-1");
  await page.getByRole("button", { name: "Vista previa", exact: true }).click();
  await expect(page.getByRole("button", { name: "Reiniciar", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Preguntas", exact: true }).click();
  const edit = page.getByRole("button", { name: /Qué relación permite/ });
  await expect(edit).toBeFocused();
  await edit.click();
  await expect(page.getByLabel("Opción 1", { exact: true })).toHaveValue("Relación sustentada");
  expect(saved.definition.assessments[0].candidateActivityKeys).toEqual([question.key]);
  expect(saved.definition.activities.find((item: { key: string }) => item.key === "choice").payload.correctKey).toBe("a");
  await page.getByRole("tab", { name: "Publicar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Revisión de la ruta", exact: true })).toBeVisible();
  await page.screenshot({ path: info.outputPath("review.png"), fullPage: true });
  await noOverflow(page);
});

test("failed or mismatched section previews preserve the source and let the editor retry", async ({ page }) => {
  let valid = false;
  await page.route("**/api/v2/editor/learning-paths/source-sections/**", route => route.fulfill({ json: { sourceContentId: id(5), resourceRevisionId: id(6), documentSha256: valid ? "a".repeat(64) : "b".repeat(64), title: "Guía sintética", sections: [{ heading: "Otra versión", body: "Contenido sin aplicar" }] } }));
  await openEditor(page);
  await page.getByRole("tab", { name: "Detalles" }).click();
  await page.getByRole("region", { name: "Fuente 1", exact: true }).locator("summary").filter({ hasText: "Guía sintética" }).click();
  await page.getByRole("button", { name: "Elegir sección de la guía", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Secciones de la guía", exact: true });
  await expect(dialog.getByRole("alert")).toContainText("El fragmento guardado se conserva");
  valid = true;
  await dialog.getByRole("button", { name: "Reintentar secciones", exact: true }).click();
  await expect(dialog.getByLabel("Vista previa de la sección")).toHaveValue("Contenido sin aplicar");
  await dialog.getByRole("button", { name: "Cerrar secciones", exact: true }).click();
  await expect(page.getByLabel("Nombre de la fuente", { exact: true })).toHaveValue("Guía sintética");
  await expect(page.getByText("Borrador al día", { exact: true })).toBeVisible();
});

test("the split button repeats the last preset and each count stays on one line", async ({ page }) => {
  await openEditor(page);
  await page.getByLabel("Nombre de la unidad").fill("Una unidad con un título lo suficientemente largo para ocupar varias líneas en el panel lateral");
  await page.getByRole("button", { name: "Elegir tipo de actividad" }).click();
  await expect(page.getByRole("menuitem")).toHaveCount(7);
  await page.getByRole("menuitem", { name: "Respuesta abierta" }).click();
  await expect(page.getByRole("menuitem", { name: "Respuesta breve" })).toBeVisible();
  await expect(page.getByRole("menuitem", { name: "Explicación propia" })).toBeVisible();
  await page.getByRole("menuitem", { name: "Tarjeta de recuperación" }).click();
  await expect(page.getByLabel("Pregunta o anverso", {exact:true})).toBeFocused();
  await page.getByLabel("Respuesta o reverso", {exact:true}).fill("Primera respuesta");
  await expect(page.locator("[data-student-preview]")).toBeVisible();
  await page.getByRole("button", { name: "Objetivos", exact: true }).click();
  await page.getByRole("button", { name: "Añadir actividad", exact:true }).click();
  await expect(page.getByLabel("Pregunta o anverso", {exact:true})).toBeFocused();
  await expect(page.getByLabel("Respuesta o reverso", {exact:true})).toHaveValue("");
  await expect(page.getByLabel("Configuración de la actividad")).toBeVisible();
  const count = page.getByRole("button", { name: /Una unidad con/ }).locator("small");
  await expect(count).toHaveText("10");
  expect(await count.evaluate(el => el.clientHeight <= Math.ceil(parseFloat(getComputedStyle(el).lineHeight)))).toBe(true);
});

test("prepare, navigate, edit and review assessments independently", async ({page}) => {
  await openEditor(page);
  await page.getByRole("tab", {name:"Evaluación y repaso"}).click();
  await page.getByRole("button", {name:"Preparar pendientes"}).click();
  await page.getByRole("button", {name:/Diagnóstico inicial/}).click();
  await expect(page.getByLabel("Aciertos para aprobar (%)")).toHaveCount(0);
  await page.getByRole("button", {name:/^Unidad de ejemplo/}).click();
  const objective = page.getByRole("checkbox", { name: "Relacionar los ejemplos", exact: true });
  await objective.click();
  await expect(page.getByRole("alertdialog")).toContainText("Las preguntas se conservarán");
  await page.keyboard.press("Escape");
  await expect(objective).toBeChecked();
  await page.getByLabel("Aciertos para aprobar (%)").fill("95");
  await expect(page.getByRole("slider")).toHaveValue("95");
  await page.getByRole("button", {name:/Control a 30 días/}).click();
  await expect(page.getByLabel("Aciertos para aprobar (%)")).toHaveValue("80");
  await page.getByRole("button", {name:"Objetivos para repasar"}).click();
  await page.getByRole("checkbox", {name:"Relacionar los ejemplos",exact:true}).uncheck();
  await page.getByRole("button", {name:/^Unidad de ejemplo/}).click();
  await expect(page.getByRole("checkbox", {name:"Relacionar los ejemplos",exact:true})).toBeChecked();
  await expect(page.getByLabel("Aciertos para aprobar (%)")).toHaveValue("95");
  await page.getByRole("button", {name:"Añadir evaluación"}).click();
  await page.getByRole("menuitem", {name:"Repaso acumulativo"}).click();
  await expect(page.getByRole("heading", {name:"Repaso acumulativo"})).toBeVisible();
  await expect(page.getByLabel("Después de la unidad")).toBeVisible();
  await page.getByRole("button", {name:/Control a 7 días/}).click();
  await expect(page.getByRole("heading", {name:"Control a 7 días"})).toBeVisible();
  await page.getByRole("button", {name:/^Unidad de ejemplo/}).click();
  await noOverflow(page);
  const audit = await new AxeBuilder({ page }).include("[data-editor-surface]").analyze();
  expect(audit.violations).toEqual([]);
});
