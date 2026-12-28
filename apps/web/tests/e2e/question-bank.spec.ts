import { test, expect } from "@playwright/test";

test("combina materias y temas, conserva la selección y reintenta el resultado", async ({ page, isMobile }) => {
  const guides = ["Anatomía", "Fisiología", "Histología", "Farmacología"].map((name, i) => ({
    title: "Guía de " + name, subjects: i === 1 ? [name, "Anatomía"] : [name],
    topics: [["Abdomen"], ["Tórax"], ["Tejido epitelial"], ["Antibióticos"]][i],
    questions: [1, 2].map(n => ({ key: (i * 2 + n).toString().padStart(64, "0"),
      question: { prompt: name + " · ¿Qué opción corresponde al ejemplo " + n + "?", options: ["Primera", "Segunda"], correctOptionIndex: 0, explanation: "Explicación del ejemplo." } })),
  }));
  let previous = "";
  await page.route("**/api/question-bank", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { guides, stats: { exams: 3, answered: 20, correct: 15 } } });
    const body = route.request().postDataJSON();
    expect(Object.keys(body.answers)).toHaveLength(2);
    if (!previous) {
      previous = body.id;
      return route.fulfill({ status: 503 });
    }
    expect(body.id).toBe(previous);
    return route.fulfill({ json: { exams: 4, answered: 22, correct: 17 } });
  });
  await page.goto("/visual-fixtures/aprendizaje?estado=question-bank");
  const check = (name: string) => page.getByRole("checkbox", { name, exact: true });
  await expect(check("Anatomía")).toBeVisible();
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
  await check("Fisiología").check();
  await expect(check("Anatomía")).toHaveJSProperty("indeterminate", true);
  await check("Anatomía").check();
  await expect(page.getByText("4 seleccionadas")).toBeVisible();
  await page.getByRole("button", { name: "Anatomía" }).click();
  await check("Abdomen").uncheck();
  await page.getByRole("button", { name: "Abdomen" }).click();
  await page.getByRole("checkbox", { name: /Anatomía · .*1/ }).check();
  const search = page.getByRole("searchbox", { name: "Buscar en el banco" });
  await search.fill("inexistente");
  await expect(page.getByText(/No hay coincidencias/)).toBeVisible();
  await search.fill("epitelial");
  await check("Tejido epitelial").check();
  await search.clear();
  await expect(page.getByText("5 seleccionadas")).toBeVisible();
  await page.getByRole("spinbutton").fill("2");
  await page.screenshot({ scale: "css", path: test.info().outputPath("selected.png") });
  await page.getByRole("button", { name: "Iniciar examen" }).click();
  const dialog = page.getByRole("dialog", { name: "Examen" });
  await dialog.getByRole("button", { name: /Primera/ }).click();
  await dialog.getByRole("button", { name: "Siguiente" }).click();
  await dialog.getByRole("button", { name: /Primera/ }).click();
  await dialog.getByRole("button", { name: /Ver resultado/ }).click();
  await dialog.getByRole("button", { name: "Reintentar" }).click();
  await dialog.getByRole("button", { name: "Volver al banco" }).click();
  await expect(page.getByText("77%")).toBeVisible();
  await expect(page.getByText("5 seleccionadas")).toBeVisible();
});
