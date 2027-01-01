import { randomUUID } from "node:crypto";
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
  const cardAction = async (name: string) => {
    if (info.project.name === "mobile") await click("Opciones de tarjeta 1");
    await click(name);
  };
  await click("Nuevo mazo");
  await page.getByLabel("Nombre del mazo").fill("Anatomía");
  await click("Crear mazo");
  await click("Nueva tarjeta");
  await page.getByLabel("Frente").fill("Pregunta");
  await page.getByLabel("Reverso").fill("Respuesta");
  await click("Guardar tarjeta");
  await cardAction("Editar tarjeta");
  await page.getByLabel("Frente").fill("Pregunta editada");
  await click("Guardar tarjeta");
  await expect(page.getByText("Pregunta editada")).toBeVisible();
  await page.screenshot({ path: info.outputPath("detail.png"), scale: "css" });
  await cardAction("Mover tarjeta");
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
  await cardAction("Retirar tarjeta");
  await expect(page.getByText(/aún no tiene tarjetas/)).toBeVisible();
});

test("busca, ordena y practica la selección en ambas vistas", async ({ page }, info) => {
  const now = new Date().toISOString();
  const cards = [
    ["¿Qué cavidad comunica el oído medio con las celdillas mastoideas?", "El antro mastoideo."],
    ["¿Con qué superficies del atlas se articulan los cóndilos occipitales?", "Con las carillas articulares superiores del atlas."],
    ["¿Qué se fija en cada línea temporal del parietal?", "La fascia temporal se fija en la superior. La inferior marca el límite superior de la inserción del músculo temporal."],
    ["¿En qué aberturas del temporal entra y sale el tronco del facial?", "Entra por el meato acústico interno junto al VIII y emerge por el foramen estilomastoideo."],
    ["¿Qué pared del conducto auditivo externo linda con la fosa mandibular?", "La pared anterior de su porción ósea, relativamente delgada."],
  ].map(([front, back], i) => ({ front, back, id: randomUUID(), deck: "Mazo del QBank", version: 1, revision: 1,
    box: 0, dueAt: now, addedAt: new Date(2026, 1, 10 - i).toISOString(), sourceId: null, sourceCardId: null }));
  cards.reverse();
  await page.route("**/api/flashcards", route => route.fulfill({ json: { now, cards } }));
  await page.goto("/visual-fixtures/aprendizaje?estado=flashcards");
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await click("Ver mazo");
  const rows = page.getByRole("button", { name: /^¿/ });
  await expect(rows.first()).toContainText("cavidad");
  const checkWidth = async () => {
    for (const width of [320, 360, 390, 760, 768, 1024, 1440]) {
      await page.setViewportSize({ width, height: 900 });
      expect(await page.locator("#mazos").evaluate(el => el.scrollWidth - el.clientWidth), String(width)).toBeLessThanOrEqual(1);
    }
  };
  if (!info.project.use.isMobile) await checkWidth();
  await page.screenshot({ path: info.outputPath("lista.png"), scale: "css" });
  await page.getByLabel("Ordenar tarjetas").selectOption("alpha");
  await expect(rows.first()).toContainText("atlas");
  await page.getByLabel("Ordenar tarjetas").selectOption("recent");
  await page.getByLabel("Seleccionar tarjeta 1", { exact: true }).check();
  await click("Vista de tarjetas");
  if (!info.project.use.isMobile) await checkWidth();
  await page.screenshot({ path: info.outputPath("tarjetas.png"), scale: "css" });
  await click("Practicar (1)");
  await expect(page.getByRole("dialog")).toContainText("cavidad");
  await page.keyboard.press("Escape");
  const search = page.getByLabel("Buscar en este mazo");
  await search.fill("limite");
  await expect(rows).toHaveCount(1);
  await click("Vista de lista");
  await expect(rows).toHaveCount(1);
  await search.fill("xyz");
  await expect(page.getByText(/No hay tarjetas/)).toBeVisible();
});
