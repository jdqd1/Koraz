import { test, expect } from "@playwright/test";

test("combina materias y temas, conserva la selección y reintenta el resultado", async ({ page, isMobile }) => {
  const guides = ["Anatomía", "Fisiología", "Histología", "Farmacología"].map((name, i) => ({
    title: "Guía de " + name,
    subjects: i === 1 ? [name, "Anatomía"] : [name],
    topics: [["Abdomen"], ["Tórax"], ["Tejido epitelial"], ["Antibióticos"]][i],
    questions: [1, 2].map((n) => ({
      key: (i * 2 + n).toString().padStart(64, "0"),
      marked: false,
      last: null,
      hasImage: false,
      correct: false,
      incorrect: false,
    })),
  }));
  const history = [8, 7, 6, 9, 10, 5].map((correct, i) => ({
    id: crypto.randomUUID(),
    title: "Repaso " + i,
    mode: "exam",
    answered: 10,
    correct,
    date: new Date(2026, 11, 27 - i).toISOString(),
    seconds: 128,
  }));
  let previous = "";
  await page.route("**/api/question-bank", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { guides, history } });
    const body = route.request().postDataJSON();
    if (body.action === "start")
      return route.fulfill({
        json: {
          id: crypto.randomUUID(),
          questions: body.keys.map((key: string) => ({
            key,
            prompt: "Pregunta del examen",
            options: ["Primera", "Segunda"],
          })),
        },
      });
    if (body.action === "mark") return route.fulfill({ json: { marked: true } });
    expect(Object.keys(body.answers)).toHaveLength(2);
    if (!previous) {
      previous = body.id;
      return route.fulfill({ status: 503 });
    }
    expect(body.id).toBe(previous);
    history.unshift({ ...history[0]!, id: previous, title: "Simulacro", answered: 2, correct: 2 });
    return route.fulfill({ json: history[0] });
  });
  await page.goto("/visual-fixtures/aprendizaje?estado=question-bank");
  const check = (name: string) => page.getByRole("checkbox", { name, exact: true });

  await expect(page.getByText("75%")).toBeVisible();
  for (const width of isMobile ? [360, 390] : [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ scale: "css", path: test.info().outputPath("bank-" + width + ".png") });
  }
  if (isMobile) await page.getByRole("button", { name: "Materiales" }).click();
  const bankLink = page.getByRole("link", { name: "Banco de preguntas" });
  await expect(bankLink).toHaveAttribute("href", "/banco-de-preguntas");
  if (isMobile) await page.keyboard.press("Escape");
  await page.getByText("Repaso 0", { exact: true }).click();
  await expect(page.getByText("2 min 8 s")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("detail.png"), scale: "css" });
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Crear examen" }).click();
  await page.getByLabel("Nombre", { exact: true }).fill("Simulacro");
  await check("Incorrectas").check();
  await expect(page.getByText(/No hay coincidencias/)).toBeVisible();
  await check("Incorrectas").uncheck();
  await check("Fisiología").check();
  await expect(check("Anatomía")).toHaveJSProperty("indeterminate", true);
  await check("Anatomía").check();
  await expect(page.getByText("4 seleccionadas")).toBeVisible();
  await page.getByRole("button", { name: "Anatomía" }).click();
  await check("Abdomen").uncheck();
  await expect(page.getByText("Pregunta del examen")).toHaveCount(0);
  const search = page.getByRole("searchbox", { name: "Buscar en el banco" });
  await search.fill("inexistente");
  await expect(page.getByText(/No hay coincidencias/)).toBeVisible();
  await search.fill("epitelial");
  await check("Tejido epitelial").check();
  await search.clear();
  await expect(page.getByText("4 seleccionadas")).toBeVisible();
  await page.getByRole("spinbutton").fill("2");
  await page.screenshot({ scale: "css", path: test.info().outputPath("selected.png") });
  await page.getByRole("button", { name: "Iniciar examen" }).click();
  const dialog = page.getByRole("dialog", { name: "Simulacro" });
  await dialog.getByRole("button", { name: /Primera/ }).click();
  await expect(dialog.getByText("Respuesta correcta")).toHaveCount(0);
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await dialog.getByRole("button", { name: /Primera/ }).click();
  await dialog.getByRole("button", { name: /Ver resultado/ }).click();
  await dialog.getByRole("button", { name: "Reintentar" }).click();
  await dialog.getByRole("button", { name: "Volver al banco" }).click();
  await expect(page.getByText("Simulacro")).toBeVisible();
  await expect(page.getByText("76%")).toBeVisible();
});

test("administra preguntas independientes y abre el origen de las guías", async ({ page }) => {
  const item = {
    id: crypto.randomUUID(),
    version: 0,
    guide: "Guía",
    subject: null,
    subjects: ["Anatomía"],
    topic: "Tórax",
    archived: false,
    question: { prompt: "Ejemplo", options: ["A", "B"], correctOptionIndex: 0, explanation: "" },
  };
  const items = [item];
  await page.route("**/api/admin/question-bank", (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      items[1] = { ...body, id: crypto.randomUUID(), version: 1, subjects: [], guide: null };
    }
    return route.fulfill({ json: { subjects: ["Anatomía"], items } });
  });
  await page.goto("/visual-fixtures/aprendizaje?estado=bank-admin");
  await expect(page.getByText("Editar en guía")).toHaveAttribute("href", "/panel/contenido?id=" + item.id);
  await page.getByText("Añadir pregunta").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByLabel("Tema").fill("Tórax");
  await dialog.getByLabel("Enunciado").fill("¿Cuál es la opción correcta?");
  await dialog.getByLabel("Opción 1").fill("Uno");
  await dialog.getByLabel("Opción 2").fill("Dos");
  await dialog.getByLabel("Correcta 2").check();
  await page.screenshot({ path: test.info().outputPath("editor.png"), scale: "css" });
  await dialog.getByText("Guardar pregunta").click();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await expect(dialog.getByLabel("Correcta 2")).toBeChecked();
  await dialog.getByLabel(/Archivar/).check();
  await dialog.getByText("Guardar pregunta").click();
  await expect(page.getByText(/Tórax · Archivada/)).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("admin.png"), scale: "css" });
});

test("estudio muestra la corrección al responder y permite marcar", async ({ page }) => {
  const key = "a".repeat(64),
    id = crypto.randomUUID();
  const item = { key, marked: false, hasImage: false, last: null, correct: false, incorrect: false };
  await page.route("**/api/question-bank", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: { history: [], guides: [{ title: "", subjects: ["Anatomía"], topics: ["Tórax"], questions: [item] }] },
      });
    const data = route.request().postDataJSON();
    if (data.action === "mark") return route.fulfill({ json: { marked: true } });
    if (data.action === "check")
      return route.fulfill({ json: { correctOptionIndex: 0, explanation: "Explicación de prueba" } });
    expect(data.mode).toBe("study");
    return route.fulfill({ json: { id, questions: [{ key, prompt: "Ejemplo de estudio", options: ["Uno", "Dos"] }] } });
  });
  await page.goto("/visual-fixtures/aprendizaje?estado=question-bank");
  await expect(page.getByText("Aún no has terminado un examen")).toBeVisible();
  await page.getByText("Crear examen").click();
  await page.getByRole("checkbox", { name: "Anatomía" }).check();
  await page.getByRole("button", { name: "Estudio", exact: true }).click();
  await page.getByRole("button", { name: "Iniciar examen" }).click();
  const dialog = page.getByRole("dialog");
  const mark = dialog.getByLabel("Marcar pregunta");
  await mark.click();
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: /Dos/ }).click();
  await expect(dialog.getByText("Respuesta incorrecta")).toBeVisible();
  await expect(dialog.getByText("Explicación de prueba")).toBeVisible();
});
