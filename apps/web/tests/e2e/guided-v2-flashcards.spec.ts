import { randomUUID } from "node:crypto";
import { expect, test } from "@playwright/test";

test("combina mazos y rutas sin dejar repasos duplicados", async ({ page, baseURL }, info) => {
  await page.context().addCookies([{ name: "t035", value: `mixed-${info.project.name}`, url: baseURL! }]);
  await page.clock.setFixedTime(new Date("2026-10-04T12:00:00Z"));
  const response = await page.request.post("/api/flashcards", {
    headers: { origin: baseURL! },
    data: { action: "create", id: randomUUID(), deck: "Personal", front: "Frente", back: "Reverso" },
  });
  expect(response.ok()).toBeTruthy();
  await page.goto("/flashcards");
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByText("4 tarjetas pendientes", { exact: true })).toBeVisible();
  await click("Vista de lista");
  await click("Ver mazo");
  await expect(page.getByRole("button", { name: /^Frente/ })).toBeVisible();
  await click("Volver a mis mazos");
  await click("Vista de cuadrícula");
  await click("Estudiar ahora");
  await click("Mostrar respuesta");
  await page.getByRole("button", { name: /^La recordé/ }).click();
  await page.getByRole("combobox", { name: "Origen" }).selectOption("c");
  await click("Enviar respuesta");
  await click("Continuar");
  for (const next of ["Siguiente", "Ver resumen"]) {
    await click("Mostrar respuesta");
    await click("La recordé");
    await click(next);
  }
  await expect(page.getByText("Estás al día", { exact: true })).toBeVisible();
  const queue = await page.request.get("/api/v2/guided-learning/reviews");
  expect(await queue.json()).toEqual({ routes: [] });
});
