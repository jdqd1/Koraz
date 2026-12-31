import { test, expect } from "@playwright/test";

test("organiza los temas de las rutas por unidad de catálogo", async ({ page }) => {
  const subjectId = crypto.randomUUID();
  const unitId = crypto.randomUUID();
  const topicId = crypto.randomUUID();
  const units: { id: string; subjectId: string; name: string }[] = [];
  const topics: { id: string; subjectId: string; unitId: string; title: string }[] = [];
  await page.route("**/api/editor/learning-directory**", route => {
    if (route.request().method() === "GET") {
      return route.fulfill({ json: { manage: true, subjects: [{ id: subjectId, name: "Anatomía" }], units, topics, paths: [] } });
    }
    const body = route.request().postDataJSON();
    if (body.action === "createUnit") {
      expect(body.subjectId).toBe(subjectId);
      units.push({ id: unitId, subjectId, name: body.name });
      return route.fulfill({ json: { id: unitId } });
    }
    expect(body).toEqual({ action: "create", name: "Neurocráneo", subjectId, unitId });
    topics.push({ id: topicId, subjectId, unitId, title: body.name });
    return route.fulfill({ json: { id: topicId } });
  });
  await page.goto("/visual-fixtures/editor-rutas?estado=ready&vista=indice");
  const button = (name: string) => page.getByRole("button", { name, exact: true });
  const select = (name: string) => page.getByRole("combobox", { name, exact: true });
  await button("Organizar catálogo").click();
  await select("Materia").selectOption(subjectId);
  await button("Crear unidad").click();
  await page.getByRole("textbox", {name: "Crear unidad"}).fill("Cabeza");
  await button("Guardar").click();
  await expect(select("Unidad del catálogo")).toHaveValue(unitId);
  await button("Crear tema").click();
  await page.getByRole("textbox", { name: "Crear tema" }).fill("Neurocráneo");
  await button("Publicar tema").click();
  await expect(select("Tema")).toHaveValue(topicId);
  await select("Unidad del catálogo").selectOption("none");
  await expect(select("Tema").locator("option")).toHaveCount(1);
  await select("Unidad del catálogo").selectOption(unitId);
  await expect(select("Tema").locator("option").last()).toHaveText("Neurocráneo");
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
});
