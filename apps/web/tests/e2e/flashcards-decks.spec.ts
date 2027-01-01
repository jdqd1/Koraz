import { expect, test } from "@playwright/test";
import type { StudyCard } from "@cediah/contracts";

test("crea, abre, edita y organiza mazos personales", async ({ page }, info) => {
  const decks = ["Destino"];
  const cards: StudyCard[] = [];
  await page.route("**/api/flashcards", route => {
    if (route.request().method() === "GET")
      return route.fulfill({ json: { decks, cards, now: new Date().toISOString() } });
    const change = route.request().postDataJSON();
    if (change.action === "createDeck") decks.push(change.deck);
    if (change.action === "create") cards.push({ ...change, box: 0, version: 1, revision: 1,
      dueAt: new Date().toISOString(), sourceId: null, sourceCardId: null });
    if (change.action === "edit") Object.assign(cards[0]!, change);
    if (change.action === "renameDeck") decks[decks.indexOf(change.deck)] = change.name;
    if (change.action === "deleteDeck") decks.splice(decks.indexOf(change.deck), 1);
    if (change.action === "remove") cards.pop();
    return route.fulfill({ json: { affected: 1 } });
  });
  await page.goto("/visual-fixtures/aprendizaje?estado=flashcards");
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await click("Nuevo mazo");
  await page.getByLabel("Nombre del mazo").fill("Anatomía");
  await click("Crear mazo");
  await click("Nueva tarjeta");
  await page.getByLabel("Frente").fill("Pregunta");
  await page.getByLabel("Reverso").fill("Respuesta");
  await click("Guardar tarjeta");
  await click("Editar tarjeta");
  await page.getByLabel("Frente").fill("Pregunta editada");
  await click("Guardar tarjeta");
  await expect(page.getByText("Pregunta editada")).toBeVisible();
  await page.screenshot({ path: info.outputPath("detail.png"), scale: "css" });
  await click("Mover tarjeta");
  await page.getByLabel("Mazo de destino").selectOption("Destino");
  await click("Mover");
  await expect(page.getByText(/aún no tiene tarjetas/)).toBeVisible();
  await click("Volver a mis mazos");
  await click("Opciones de Anatomía");
  await click("Editar nombre");
  await page.getByLabel("Nombre del mazo").fill("Histología");
  await click("Guardar");
  await click("Opciones de Histología");
  await click("Eliminar mazo");
  await click("Eliminar");
  await click("Ver mazo");
  await expect(page.getByRole("heading", { name: "Destino" })).toBeVisible();
  page.once("dialog", d => d.accept());
  await click("Retirar tarjeta");
  await expect(page.getByText(/aún no tiene tarjetas/)).toBeVisible();
});
