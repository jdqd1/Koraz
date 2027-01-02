import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";

test("volver a una ruta completada abre su unidad en Mis rutas", async ({ page }, info) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.goto("/visual-fixtures/aprendizaje-v2?surface=route&estado=completed&leccion=unit-b&actividad=apply-b&returnTo=%2Faprendizaje%3Fvista%3Diniciadas#actividad-apply-b");
  const mobile = info.project.name === "mobile";
  const panel = page.locator(mobile ? "dialog[open]" : "aside").filter({ has: page.locator("#leccion-unit-b") });
  await expect(panel.locator("#leccion-unit-b[open] #actividad-apply-b")).toBeVisible();
  await expect(panel.locator("#leccion-unit-a[open]")).toHaveCount(0);
  await expect(panel.getByText("100%", { exact: true })).toBeVisible();
  await expect(panel.getByRole("link", { name: "Recursos" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Unidades de la ruta" })).toHaveCount(0);
  await panel.locator("#leccion-unit-a summary").press("Enter");
  await expect(panel.locator("#actividad-study-a")).toBeVisible();
  const axe = await new AxeBuilder({ page }).include("#learning-main article").analyze();
  expect(axe.violations.flatMap(item => item.nodes.map(node => node.failureSummary))).toEqual([]);
  if (mobile) await panel.getByRole("button", { name: /Volver/ }).click();
  await expect(page.getByRole("heading", { name: "Mis rutas" })).toBeVisible();
  expect(errors).toEqual([]);
});
