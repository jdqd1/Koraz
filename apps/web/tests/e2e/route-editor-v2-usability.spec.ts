import { test, expect, type Page } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

const id = (index: number) => `fa000000-0000-4000-8000-${index.toString().padStart(12, "0")}`;
async function openEditor(page: Page, mode = "ready") {
  await page.route("**/api/v2/editor/learning-paths/source-catalog?**", (route) => route.fulfill({
    json: { topics: [{ id: id(3), title: "Tema sintético" }], items: [], nextCursor: null },
  }));
  await page.goto(`/visual-fixtures/editor-rutas-v2?estado=${mode}`);
  await expect(page.getByLabel("Título de la ruta", {exact:true})).toBeVisible();
  await expect(page.getByRole("tab", { name: mode==="new" ? "Detalles" : "Actividades" })).toHaveAttribute("aria-selected", "true");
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
  await expect(page.getByRole("tab", { name: "Unidades" })).toHaveCount(0);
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

test("activities belong directly to the selected unit", async ({page}) => {
  await openEditor(page);
  const button = (name:string) => page.getByRole("button",{name,exact:true});
  await button("Añadir unidad").click();
  await page.getByLabel("Nombre de la unidad",{exact:true}).fill("Otra unidad");
  await expect(page.getByLabel("Objetivo de aprendizaje")).toHaveCount(0);
  await button("Elegir actividad").click();
  const dialog=page.getByRole("dialog");
  await expect(dialog.getByLabel(/Objetivo/)).toHaveCount(0);
  await dialog.getByRole("button",{name:"Relaciones",exact:true}).click();
  await expect(dialog.getByLabel("Modalidad")).toHaveCount(0);
  await dialog.getByRole("button",{name:"Crear actividad"}).click();
  await button("Añadir par").click();
  await page.getByLabel("Enunciado 2",{exact:true}).fill("Dos");
  await page.getByLabel("Correspondencia 2").fill("Segundo");
  await button("Retirar enunciado 1").click();
  await expect(page.getByLabel("Correspondencia 1")).toHaveValue("Segundo");
  await button("Añadir distractor").click();
  await page.getByLabel("Distractor 1",{exact:true}).fill("Alternativa");
  await expect(page.locator("[data-student-preview]")).toContainText("Sobran opciones");
  await expect(page.getByRole("button",{name:/Otra unidad/}).first()).toBeVisible();
  await noOverflow(page);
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

test("creating from a unit opens the panels and validation returns to the same activity", async ({ page }) => {
  await openEditor(page);
  await page.getByRole("button",{name:"Añadir actividad",exact:true}).click();
  const prompt = page.getByLabel("Nombre", { exact: true });
  await expect(prompt).toBeFocused();
  await expect(page.getByLabel("Configuración de la actividad")).toBeVisible();
  await expect(page.locator("[data-student-preview]")).toBeVisible();
  await page.getByRole("button", { name: "Unidades", exact: true }).click();
  await expect(page.locator("[data-activity-form]")).toHaveCount(0);
  await page.getByRole("button", { name: "Guardar borrador" }).click();
  await expect(prompt).toBeFocused();
  await expect(prompt).toHaveValue("");
  await noOverflow(page);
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
  await expect(page.getByRole("tab", { name: "Actividades" })).toHaveAttribute("aria-selected", "true");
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
  await page.getByRole("button", { name: "Unidades", exact: true }).press("Enter");
  await expect(page.getByRole("button", { name: "Unidades", exact: true })).toBeFocused();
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
  const remove = async (name: string) => {
    const trigger = page.getByRole("complementary").getByRole("button", {name, exact:true}).last();
    await trigger.focus();
    await trigger.press("Enter");
    await expect(page.getByRole("alertdialog")).toBeVisible();
  };
  await remove("Eliminar unidad");
  await expect(page.getByRole("alertdialog")).not.toContainText("objetivo");
  await button("Cancelar").click();
  await expect(page.getByLabel("Nombre de la unidad")).toHaveValue("Unidad temporal");
  await remove("Eliminar unidad");
  await button("Confirmar eliminación").click();
  await expect(page.getByLabel("Nombre de la unidad")).toHaveValue("Unidad de ejemplo");
  await remove("Eliminar unidad");
  await expect(page.getByRole("alertdialog")).toContainText("evaluaciones");
  await button("Entendido").click();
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
  await dialog.getByRole("button", { name: "Enviar respuesta", exact: true }).click();
  await expect(dialog.getByRole("heading", { name: "Respuesta modelo" })).toBeVisible();
  await dialog.getByRole("button", { name: "Parcial", exact: true }).click();
  await expect(dialog.getByRole("status")).toContainText("Respuesta de prueba enviada");
  await dialog.getByRole("button", { name: "Crear actividad", exact: true }).click();
  await expect(page.getByLabel("Nombre", { exact: true })).toBeFocused();
  await expect(page.getByLabel("Nombre", { exact: true })).toHaveValue("");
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
  await page.getByLabel("Nombre", { exact: true }).fill("Lee este contenido antes de practicar");
  await page.getByLabel("Contenido de estudio", { exact: true }).fill("Contenido actualizado desde el lienzo editable.");
  const configuration = page.getByRole("complementary", { name: "Configuración de la actividad", exact: true });
  await expect(configuration.getByLabel("Nombre", { exact: true })).toBeVisible();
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
  await page.getByRole("button", {name:"Añadir unidad"}).click();
  await page.getByRole("button", {name:"Elegir tipo de actividad"}).click();
  await page.getByRole("menuitem", {name:"Estudio", exact:true}).click();
  await expect(page.getByLabel("Nombre", { exact: true })).toBeFocused();
  await page.getByLabel("Nombre", { exact: true }).fill("Lee la sección de estructuras");
  await page.getByRole("tab", { name: "Evaluación y repaso", exact: true }).click();
  await page.getByRole("button", { name: "Añadir evaluación", exact: true }).click();
  await page.getByRole("menuitem", { name: "Evaluación final" }).click();
  await expect(page.locator('[data-field-path="package.assessments.0.objectiveKeys"]')).toBeFocused();
  await page.getByRole("tab", { name: "Publicar", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Revisión de la ruta" })).toBeVisible();
  await page.getByRole("tab", { name: "Unidades", exact: true }).click();
  await expect(page.getByLabel("Título de la ruta", { exact: true })).toHaveValue("Ruta nueva de ejemplo");
  await expect(page.getByLabel("Nombre", { exact: true })).toHaveValue("Lee la sección de estructuras");
  await page.getByRole("button", { name: "Unidades", exact: true }).click();
  await expect(page.getByLabel("Nombre de la unidad")).toBeVisible();
  await page.getByRole("tab", { name: "Detalles" }).click();
  await expect(page.getByLabel("Descripción", { exact: true })).toHaveValue("Ruta nueva de ejemplo");
  await noOverflow(page);
});

test("editing the route preserves the package and saves the confirmed version", async ({ page }) => {
  await openEditor(page);
  await page.getByLabel("Título de la ruta", { exact: true }).fill("Ruta editada con el nuevo flujo");
  await expect(page.getByLabel("Dirigida a", { exact: true })).toHaveCount(0);
  await expect(page.getByLabel("Portada", { exact: true })).toHaveCount(0);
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

test("assessment questions can be authored with answers in place and remain exclusive", async ({ page }, info) => {
  await openEditor(page);
  await page.getByRole("tab", { name: "Evaluación y repaso", exact: true }).click();
  await page.getByRole("button", { name: "Crear pregunta", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Elegir tipo de pregunta", exact: true });
  await expect(dialog.getByRole("button", { name: "Estudio", exact: true })).toHaveCount(0);
  await expect(dialog.getByRole("button", { name: "Respuesta breve", exact: true })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Respuesta abierta" })).toHaveCount(0);
  await dialog.getByRole("button", { name: "Crear pregunta", exact: true }).click();
  await expect(page.getByLabel("Nombre", { exact: true })).toBeFocused();
  await page.getByLabel("Nombre", { exact: true }).fill("¿Qué relación permite distinguir los dos territorios?");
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
  await page.getByRole("button", { name: "Unidades", exact: true }).click();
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

test("editing steps, explanations and a single case stage survives saving", async ({page})=>{
  await openEditor(page);
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  const pick=async (name:string)=>page.locator(`summary[aria-label^="${name}"]`).first().click();
  await pick("Secuencia");
  for(const n of [1,2,3]) await page.getByLabel("Paso "+n,{exact:true}).fill("Texto "+n);
  const preview=page.locator("[data-student-preview]");
  await expect(preview).toContainText(/Texto 1.*Texto 2.*Texto 3/s);
  await button("Subir paso 3").click();
  await expect(preview).toContainText(/Texto 1.*Texto 3.*Texto 2/s);
  await pick("Caso progresivo");
  await page.getByLabel("Por qué es incorrecta: opción 2",{exact:true}).fill("Detalle");
  await page.getByLabel("Marcar opción 2 como correcta").check();
  await expect(page.getByLabel("Por qué es correcta",{exact:true})).toHaveValue("Detalle");
  await page.getByLabel("Respuesta modelo",{exact:true}).fill("Respuesta nueva");
  await expect(page.getByLabel(/Respuesta aceptada/)).toHaveCount(0);
  await button("Retirar etapa 2").click();
  await expect(button("Retirar etapa 1")).toBeDisabled();
  await button("Guardar borrador").click();
  await expect(page.getByText("Borrador al día",{exact:true})).toBeVisible();
  const activities=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("t023:fixture-server:ready")!).definition.activities);
  expect(activities[2].payload.acceptedAnswers).toEqual(["Respuesta nueva"]);
  expect(activities[6].payload.acceptedOrders[0]).toEqual(["one","three","two"]);
  expect(activities[7].payload.stages).toHaveLength(1);
  await noOverflow(page);
});

test("lesson formatting and guide pictures persist without copying the file", async ({page})=>{
  const src="/api/guide-images/"+id(75);
  let uploads=0;
  await page.route("**/api/guide-images",route=>{uploads++;return route.fulfill({json:{src}});});
  await page.route("**/api/guide-images/library",route=>route.fulfill({json:[{src,title:"Lámina",subject:"Anatomía",unit:"Unidad 1",topic:"Tórax"}]}));
  await page.route("**/api/guide-images/"+id(75)+"*",route=>route.fulfill({path:"public/anatomy/heart.png"}));
  await openEditor(page);
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await page.getByRole("textbox",{name:"Lección"}).click();
  await page.keyboard.press("End");
  await button("Negrita").click();
  await page.keyboard.type(" Texto destacado");
  await page.keyboard.press("Enter");
  await button("Viñetas").click();
  await page.keyboard.type("Primer punto");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Segundo punto");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-student-preview] li")).toHaveText(["Primer punto","Segundo punto"]);
  await button("Añadir imagen").click();
  await page.getByLabel("Materia",{exact:true}).selectOption({label:"Anatomía"});
  await page.getByRole("button",{name:/Lámina/}).click();
  await page.getByLabel("Descripción de la imagen").fill("Figura para estudiar");
  await button("Insertar imagen").click();
  await expect(page.locator("[data-student-preview] article img")).toHaveAttribute("src",src);
  await button("Guardar borrador").click();
  await expect(page.getByText("Borrador al día",{exact:true})).toBeVisible();
  const blocks=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("t023:fixture-server:ready")!).definition.activities[0].payload.blocks);
  expect(JSON.stringify(blocks)).toContain('"bold"');
  expect(blocks).toContainEqual({type:"image",attrs:{src,alt:"Figura para estudiar"}});
  expect(uploads).toBe(0);
  await page.reload();
  await expect(page.locator("[data-student-preview] li")).toHaveText(["Primer punto","Segundo punto"]);
  await expect(page.getByRole("textbox",{name:"Lección"}).locator("li")).toHaveCount(2);
  await page.locator('summary[aria-label^="Imagen"]').click();
  await button("Cambiar imagen").click();
  await page.getByLabel("Subir del equipo").setInputFiles("public/anatomy/heart.png");
  await page.getByLabel("Descripción de la imagen").fill("Otra figura");
  await button("Insertar imagen").click();
  await expect(page.locator("[data-student-preview] img")).toHaveAttribute("src",src);
  expect(uploads).toBe(1);
  await noOverflow(page);
});

test("new case saves independent simple selections and flashcards live in Publicar", async ({page})=>{
  await openEditor(page);
  const button=(name:string)=>page.getByRole("button",{name,exact:true});
  await expect(button("Añadir flashcard")).toHaveCount(0);
  await button("Añadir actividad").click();
  const dialog=page.getByRole("dialog");
  await dialog.getByRole("button",{name:"Caso progresivo",exact:true}).click();
  await dialog.getByRole("button",{name:"Crear actividad"}).click();
  await page.getByLabel("Presentación del caso",{exact:true}).fill("Consulta");
  for(const i of [1,2]){
    if(i===2) await button("Añadir etapa").click();
    const stage=page.getByRole("group",{name:"Etapa "+i,exact:true});
    await stage.getByLabel("Enunciado de la etapa "+i).fill("Datos "+i);
    await stage.getByLabel("Pregunta",{exact:true}).fill(i===1?"Diagnóstico":"Tratamiento");
    for(const n of [1,2]) await stage.getByLabel("Opción "+n,{exact:true}).fill("Respuesta "+i+n);
    await stage.getByLabel("Marcar opción "+i+" como correcta").check();
  }
  await noOverflow(page);
  await button("Guardar borrador").click();
  await expect(page.getByText("Borrador al día",{exact:true})).toBeVisible();
  const saved=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("t023:fixture-server:ready")!).definition.activities);
  const children=saved.slice(-2);
  expect(children.map((a:{prompt:string})=>a.prompt)).toEqual(["Diagnóstico","Tratamiento"]);
  expect(children.map((a:{payload:{correctKey:string}})=>a.payload.correctKey)).toEqual(["opcion-1","opcion-2"]);
  await page.getByRole("tab",{name:"Publicar"}).click();
  await button("Añadir flashcard").click();
  await page.getByRole("textbox",{name:"Pregunta",exact:true}).last().fill("Anverso");
  await page.getByRole("textbox",{name:"Respuesta",exact:true}).last().fill("Reverso");
  await button("Guardar borrador").click();
  await expect(page.getByText("Borrador al día",{exact:true})).toBeVisible();
  const cards=await page.evaluate(()=>JSON.parse(sessionStorage.getItem("t023:fixture-server:ready")!).definition.units[0].flashcards);
  expect(cards.at(-1)).toMatchObject({front:"Anverso",back:"Reverso"});
  await noOverflow(page);
});
