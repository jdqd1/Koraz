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
  await page.getByLabel("Frente", { exact: true }).fill("Pregunta");
  await page.getByLabel("Reverso", { exact: true }).fill("Respuesta");
  await click("Guardar tarjeta");
  await cardAction("Editar tarjeta");
  await page.getByLabel("Frente", { exact: true }).fill("Pregunta editada");
  await page.getByRole("textbox", { name: "Frente", exact: true }).selectText();
  const format = page.getByRole("group", { name: "Formato de Frente" });
  await format.getByLabel("Negrita").click();
  await expect(page.getByRole("textbox", { name: "Frente", exact: true }).locator("strong")).toHaveText("Pregunta editada");
  await format.getByLabel("Tamaño de letra").selectOption("big");
  await format.getByLabel("Viñetas").click();
  await click("Guardar tarjeta");
  await expect(page.getByText("Pregunta editada")).toBeVisible();
  await page.screenshot({ path: info.outputPath("detail.png"), scale: "css" });
  await click("Practicar");
  const face = page.getByRole("button", { name: "Girar tarjeta" });
  await expect(face.locator("ul li strong")).toHaveText("Pregunta editada");
  await expect(face.locator("big")).toHaveText("Pregunta editada");
  await face.click();
  await expect(face).toContainText("Respuesta");
  await page.screenshot({ path: info.outputPath("practice.png"), scale: "css" });
  await click("Otra vez");
  await click("Repetir pendientes (1)");
  await expect(face).toContainText("Pregunta editada");
  await page.keyboard.press("Escape");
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
  await expect(page.getByRole("heading", { name: "Mazo del QBank" }).locator("..").getByRole("button", { name: "Opciones de Mazo del QBank" })).toBeVisible();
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

test("filtra el repaso, gira con teclado y permite unir o mover mazos", async ({ page }, info) => {
  const now = new Date().toISOString();
  const decks = ["Anatomía", "Histología"];
  const cards = decks.map((deck, index) => ({ id: randomUUID(), deck, front: "Frente " + index, back: "Respuesta " + index,
    version: 1, revision: 1, box: index, dueAt: now, sourceId: null, sourceCardId: null }));
  const changes: unknown[] = [];
  let selection = { version: 0, excluded: [] as string[] };
  await page.route("**/api/flashcards?view=selection", route => route.fulfill({ json: selection }));
  await page.route("**/api/flashcards", route => {
    if (route.request().method() === "GET") return route.fulfill({ json: { decks, cards, now, selection } });
    const change = route.request().postDataJSON();
    changes.push(change);
    if (change.action === "selectDecks") {
      selection = { version: selection.version + 1, excluded: change.excluded };
      return route.fulfill({ json: { affected: 1, selection } });
    }
    if (change.action === "transferDeck") {
      for (const card of cards) if (card.deck === change.deck) card.deck = change.name;
      if (change.merge) decks.splice(decks.indexOf(change.deck), 1);
    }
    return route.fulfill({ json: { affected: 1 } });
  });
  await page.goto("/visual-fixtures/aprendizaje?estado=flashcards");
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  await expect(page.getByText("2 tarjetas pendientes")).toBeVisible();
  await page.screenshot({ path: info.outputPath("library.png"), scale: "css" });
  await click("Configurar repaso");
  await page.getByRole("checkbox", { name: "Anatomía" }).uncheck();
  await click("Guardar");
  await click("Configurar repaso");
  await expect(page.getByRole("checkbox", { name: "Anatomía" })).not.toBeChecked();
  await page.getByRole("checkbox", { name: "Anatomía" }).check();
  await click("Cancelar");
  await expect(page.getByText("1 tarjeta pendiente", { exact: true })).toBeVisible();
  await page.reload();
  await click("Estudiar ahora");
  const face = page.getByRole("button", { name: "Girar tarjeta" });
  await expect(face).toContainText("Frente 1");
  await expect(page.getByRole("progressbar", { name: "Progreso" })).toHaveAttribute("max", "1");
  const front = await face.boundingBox();
  await face.press("Space");
  await expect(face).toContainText("Respuesta 1");
  await expect(face).toBeInViewport();
  expect(await face.boundingBox()).toEqual(front);
  expect(front!.y).toBeLessThan(150);
  await face.evaluate(el => Promise.all(el.getAnimations({ subtree: true }).map(anim => anim.finished)).then(() => undefined));
  await page.screenshot({ path: info.outputPath("session.png"), scale: "css" });
  await face.click();
  await expect(face).toContainText("Frente 1");
  await face.click();
  for (const name of ["No lo recordé 10 min", "En parte 12 h", "Con esfuerzo 1 día", "Lo recordé 2 días"])
    await expect(page.getByRole("button", { name, exact: true })).toBeInViewport();
  await click(info.project.name === "mobile" ? "En parte 12 h" : "Con esfuerzo 1 día");
  await click("Ver mis mazos");
  await click("Opciones de Anatomía");
  await page.screenshot({ path: info.outputPath("options.png"), scale: "css" });
  await click("Mover tarjetas");
  await page.getByLabel("Mazo de destino").selectOption("Histología");
  await click("Mover todas");
  await click("Opciones de Histología");
  await click("Unir mazos");
  await page.getByLabel("Mazo de destino").selectOption("Anatomía");
  await click("Unir");
  await expect(page.getByText("2 tarjetas", { exact: true })).toBeVisible();
  expect(changes).toEqual([
    { action: "selectDecks", version: 0, excluded: ["personal:Anatomía"] },
    expect.objectContaining({ action: "review", id: cards[1]!.id, recall: info.project.name === "mobile" ? "partial" : "hard" }),
    { action: "transferDeck", name: "Histología", deck: "Anatomía", merge: false, count: 1 },
    { action: "transferDeck", name: "Anatomía", deck: "Histología", merge: true, count: 2 },
  ]);
});

test("importa ajustes locales una vez y sincroniza dos dispositivos sin pisar cambios", async ({ browser, baseURL, page }) => {
  const second = await browser.newPage({ baseURL });
  const decks = ["Uno", "Dos"];
  let selection = { version: 0, excluded: [] as string[] };
  const storage = "flashcards:excluded:fixture";
  for (const [index, device] of [page, second].entries()) {
    await device.addInitScript(([key, deck]) => localStorage.setItem(key!, JSON.stringify(["personal:" + deck])), [storage, decks[index]!]);
    await device.route("**/api/flashcards?view=selection", route => route.fulfill({ json: selection }));
    await device.route("**/api/flashcards", route => {
      if (route.request().method() === "GET") return route.fulfill({ json: { decks, cards: [], selection, now: new Date().toISOString() } });
      const change = route.request().postDataJSON();
      if (change.version !== selection.version) return route.fulfill({ status: 409 });
      selection = { version: change.version + 1, excluded: change.excluded };
      return route.fulfill({ json: { affected: 1, selection } });
    });
    await device.goto("/visual-fixtures/aprendizaje?estado=flashcards");
    await device.getByRole("button", { name: "Configurar repaso" }).click();
    await expect(device.getByRole("checkbox", { name: "Uno" })).not.toBeChecked();
    await expect(device.getByRole("checkbox", { name: "Dos" })).toBeChecked();
    expect(await device.evaluate(key => localStorage.getItem(key), storage)).toBeNull();
  }
  expect(selection.version).toBe(1);
  await page.getByRole("checkbox", { name: "Uno" }).check();
  await page.getByRole("button", { name: "Guardar" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await second.getByRole("button", { name: "Guardar" }).click();
  await expect(second.getByRole("dialog").getByRole("alert")).toContainText("otro dispositivo");
  await expect(second.getByRole("checkbox", { name: "Uno" })).toBeChecked();
  await second.getByRole("checkbox", { name: "Dos" }).uncheck();
  await second.getByRole("button", { name: "Guardar" }).click();
  await expect(second.getByRole("dialog")).toHaveCount(0);
  const sync = page.waitForResponse(response => response.url().endsWith("flashcards?view=selection"));
  await page.bringToFront();
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await sync;
  await page.getByRole("button", { name: "Configurar repaso" }).click();
  await expect(page.getByRole("checkbox", { name: "Dos" })).not.toBeChecked();
  await second.close();
});
test("explora guías y agrega una selección o el mazo completo", async ({ page }, info) => {
  const sourceId = randomUUID();
  const title = "Anatomía de la base del cráneo y sus principales relaciones";
  const now = new Date().toISOString();
  const cards = ["Primera", "Segunda"].map(front => {
    const id = randomUUID();
    return { id, front, back: "Respuesta de la guía", deck: title, sourceId, sourceCardId: id,
      version: 1, box: 0, revision: 1, dueAt: now };
  });
  const changes: unknown[] = [];
  await page.route("**/api/flashcards**", route => {
    const url = new URL(route.request().url());
    if (url.searchParams.get("view") === "catalog") return route.fulfill({ json: url.searchParams.has("sourceId")
      ? { now, cards } : [{ id: sourceId, title, topic: "Anatomía", count: cards.length }] });
    if (route.request().method() === "POST") {
      changes.push(route.request().postDataJSON());
      return route.fulfill({ json: { affected: changes.length } });
    }
    return route.fulfill({ json: { now, decks: ["Destino"], cards: [] } });
  });
  await page.goto("/visual-fixtures/aprendizaje?estado=flashcards");
  const click = (name: string) => page.getByRole("button", { name, exact: true }).click();
  const explore = page.getByRole("button", { name: "Explorar", exact: true });
  await expect(explore).toBeVisible();
  await expect(explore.locator("span")).toBeVisible();
  expect(await explore.evaluate(button => {
    const label = button.querySelector("span")!.getBoundingClientRect();
    const bounds = button.getBoundingClientRect();
    return label.width > label.height && label.right <= bounds.right && label.bottom <= bounds.bottom;
  })).toBe(true);
  await page.screenshot({ path: info.outputPath("explore.png"), scale: "css" });
  await click("Explorar");
  await page.getByLabel("Buscar por guía o tema").fill("anatomia");
  await page.getByRole("button", { name: /Anatomía de la base/ }).click();
  await expect(page.getByText("Primera")).toBeVisible();
  await expect(page.getByLabel("Retirar tarjeta")).toHaveCount(0);
  await page.getByLabel("Seleccionar tarjeta 1", { exact: true }).check();
  for (const width of [360,390,760,761,768,1024,1440]) {
    await page.setViewportSize({ width, height: 850 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: info.outputPath("catalog-" + width + ".png"), scale: "css" });
  }
  await page.setViewportSize(info.project.use.viewport!);
  await page.getByLabel("Buscar en este mazo").fill("Segunda");
  await page.getByLabel("Seleccionar todas las tarjetas visibles").check();
  await expect(page.getByText("Agregar seleccionadas (2)")).toBeVisible();
  await page.getByLabel("Seleccionar todas las tarjetas visibles").uncheck();
  await page.getByLabel("Buscar en este mazo").clear();
  await click("Agregar seleccionadas (1)");
  await page.keyboard.press("Escape");
  await click("Agregar seleccionadas (1)");
  await page.getByLabel("Mazo de destino").selectOption("Destino");
  await click("Agregar");
  await expect(page.getByText(/Se agregó 1 tarjeta/)).toBeVisible();
  await click("Agregar mazo completo");
  await click("Crear un mazo");
  await page.getByLabel("Nombre del nuevo mazo").fill("Nuevo");
  await click("Agregar");
  await expect(page.getByText(/Se agregaron 2 tarjetas/)).toBeVisible();
  expect(changes).toEqual([
    { action: "importGuide", sourceId, cardIds: [cards[0]!.id], deck: "Destino", create: false },
    { action: "importGuide", sourceId, cardIds: cards.map(c => c.id), deck: "Nuevo", create: true },
  ]);
  await click("Volver al catálogo");
  await expect(page.getByLabel("Buscar por guía o tema")).toHaveValue("anatomia");
  await click("Volver a mis mazos");
  await expect(page.getByLabel("Explorar")).toBeVisible();
});
