import { expect, test } from "@playwright/test";

test("route dialogs keep practice visible, explanations optional and focus on return", async ({ page }) => {
  await page.goto("/visual-fixtures/aprendizaje-v2?surface=route&estado=abdomen-xp", { waitUntil: "networkidle" });
  const points = page.getByRole("button", { name: /^20 XP/ });
  await points.click();
  const dialog = page.getByRole("dialog");
  await expect(dialog.getByRole("button", { name: "Practicar por hasta 5 XP" })).toBeInViewport();
  const rules = dialog.getByText(/Para ganar XP extra/);
  await expect(rules).toBeHidden();
  await dialog.getByText("Cómo ganar más XP").click();
  await expect(rules).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(points).toBeFocused();

  await page.getByRole("button", { name: "Diagnóstico", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Comenzar diagnóstico" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Aprender sin diagnóstico" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cerrar" }).click();

  await page.getByRole("button", { name: "Repaso", exact: true }).click();
  await dialog.getByText("Territorios y trayectos arteriales", { exact: true }).click();
  await expect(dialog.locator("details[open]").getByText(/Necesitas un 80/)).toBeVisible();
  await dialog.getByText("Agenda de repaso", { exact: true }).click();
  await expect(dialog.getByText("Cómo se comprueba lo aprendido")).toBeVisible();
});
