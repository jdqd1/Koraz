import { test, expect } from "@playwright/test";
import AxeBuilder from "@axe-core/playwright";
import { resolve } from "node:path";
import { mkdir, writeFile } from "node:fs/promises";

const evidence = resolve(process.cwd(), "../../tmp/route-curriculum");

test("route opens the recommended unit and tabs support keyboard and accessibility", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/visual-fixtures/aprendizaje-v2?surface=route&estado=abdomen", { waitUntil: "networkidle" });
  await expect(page.getByRole("heading", { name: "Abdomen", exact: true })).toBeVisible();
  await expect(page.locator("#leccion-vena-cava")).toBeVisible();
  const resources = page.getByRole("tab", { name: "Recursos", exact: true });
  await page.getByRole("tab", { name: "Actividades", exact: true }).press("ArrowRight");
  await expect(resources).toBeFocused();
  await expect(resources).toHaveAttribute("aria-selected", "true");
  await page.getByRole("button", { name: "Unidad siguiente" }).click();
  await expect(page.locator("#leccion-portal")).toBeVisible();
  await expect(resources).toHaveAttribute("aria-selected", "true");
  await expect(page.getByRole("region", { name: "Recursos de Sistema porta hepático" })).toBeVisible();
  await page.goBack();
  await expect(page.locator("#leccion-vena-cava")).toBeVisible();
  await expect(resources).toHaveAttribute("aria-selected", "true");
  await resources.press("Home");
  await expect(page.getByRole("tab", { name: "Actividades", exact: true })).toHaveAttribute("aria-selected", "true");
  await mkdir(evidence, { recursive: true });
  await page.screenshot({ path: resolve(evidence, "ruta-390.png"), fullPage: true });
  const axe = await new AxeBuilder({ page }).include('[data-engine-version="guided-v2"]').analyze();
  await writeFile(resolve(evidence, "accessibility-route.json"), JSON.stringify(axe.violations, null, 2));
  expect(axe.violations).toEqual([]);
  expect(errors).toEqual([]);
});
