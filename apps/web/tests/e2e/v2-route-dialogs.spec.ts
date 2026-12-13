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

  await page.getByRole("button", { name: "Prueba de conocimientos", exact: true }).click();
  await expect(dialog.getByRole("button", { name: "Comenzar prueba" })).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Continuar sin la prueba" })).toBeVisible();
  await dialog.getByRole("button", { name: "Cerrar" }).click();

  await page.getByRole("button", { name: "Repaso", exact: true }).click();
  await expect(dialog.getByText("Sin repasos pendientes")).toBeVisible();
  await dialog.getByText("Comprobaciones", { exact: true }).click();
  await dialog.getByText("Territorios y trayectos arteriales", { exact: true }).click();
  await expect(dialog.locator("details[open] > p").filter({ hasText: /Mínimo para aprobar: 80/ })).toBeVisible();
  await dialog.getByText("Agenda de repaso", { exact: true }).click();
  await expect(dialog.getByText("Cómo se comprueba lo aprendido")).toBeVisible();
});

test("the route keeps progress read-only and launches only the offered review", async ({ page }) => {
  await page.goto("/visual-fixtures/aprendizaje-v2?surface=route&estado=abdomen", { waitUntil: "networkidle" });
  const progress = page.getByRole("region", { name: "Tu progreso" });
  await expect(progress.getByRole("button")).toHaveCount(0);
  await expect(progress.getByRole("progressbar")).toHaveAttribute("value", "16");
  await expect(page.locator("dialog").filter({ hasText: "Detalles del progreso" })).toHaveCount(0);
  await page.getByRole("button", { name: "1 repaso pendiente" }).click();
  const dialog = page.getByRole("dialog", { name: "Repaso y comprobaciones" });
  await expect(dialog.getByText("Relacionar la VCI con sus trayectos y tributarias", { exact: true }).first()).toBeVisible();
  await expect(dialog.getByText("Mínimo para aprobar", { exact: false }).first()).toBeHidden();
  const endpoint = "**/api/v2/guided-learning/attempts";
  await page.route(endpoint, route => route.fulfill({ status: 503, json: {} }));
  const request = page.waitForRequest(endpoint);
  await dialog.getByRole("button", { name: "Repasar", exact: true }).click();
  expect((await request).postDataJSON().target).toEqual({ kind: "review", key: "review-vci" });
  await expect(dialog.getByRole("alert")).toBeVisible();
});
