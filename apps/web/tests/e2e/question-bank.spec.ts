import { test, expect } from "@playwright/test";

test("combina materias y temas, conserva la selección y reintenta el resultado", async ({ page, isMobile }) => {
  const guides = ["Anatomía", "Fisiología", "Histología", "Farmacología"].map((name, i) => ({
    title: "Guía de " + name,
    subjects: i === 1 ? [name, "Anatomía"] : [name],
    topics: [["Abdomen"], ["Tórax"], ["Tejido epitelial"], ["Antibióticos"]][i],
    units: i === 0 ? [{ subject: name, topic: "Abdomen", unit: "Tronco" }] : [],
    questions: [1, 2].map((n) => ({
      key: (i * 2 + n).toString().padStart(64, "0"),
      difficulty: n === 1 ? 2 : null,
      marked: false,
      last: null,
      hasImage: false,
      correct: false,
      incorrect: false,
    })),
  }));
  const history = [8, 7, 6, 9, 10, 5].map((correct, i) => ({
    id: crypto.randomUUID(),
    title: "Repaso " + i,
    reviewable: false,
    omitted: 0,
    mode: "exam",
    answered: 10,
    correct,
    date: new Date(2026, 11, 27 - i).toISOString(),
    seconds: 128,
  }));
  let previous = "";
  await page.route("**/api/question-bank", (route) => {
    if (route.request().method() === "GET") return route.fulfill({ json: { guides, history } });
    const body = route.request().postDataJSON();
    if (body.action === "start")
      return route.fulfill({
        json: {
          id: crypto.randomUUID(),
          questions: body.keys.slice(0, body.count).map((key: string) => ({
            key,
            prompt: "Pregunta del examen",
            difficulty: 5,
            topics: ["Neuroanatomía"],
            options: ["Primera", "Segunda"],
          })),
        },
      });
    if (body.action === "check")
      return route.fulfill({ json: { correctOptionIndex: 0, explanation: "Explicación de prueba" } });
    if (body.action === "report") return route.fulfill({ json: { reported: true } });
    if (body.action === "review")
      return route.fulfill({
        json: {
          cards: 1,
          decks: ["Anatomía", "Banco de preguntas"],
          average: 72,
          items: [0, 1].map((i) => ({
            prompt: "Pregunta del examen " + (i + 1),
            subjects: ["Anatomía"],
            topics: ["Tórax"],
            options: ["Primera", "Segunda"],
            choice: i === 1 ? null : 0,
            correctOptionIndex: 0,
            explanation: "Explicación de la pregunta " + (i + 1),
            peers: i === 0 ? 63 : null,
          })),
        },
      });
    if (body.action === "mark") return route.fulfill({ json: { marked: true } });
    if (body.action === "cards") {
      expect(body.deck).toBe("Anatomía");
      expect(body).not.toHaveProperty("indices");
      return route.fulfill({ json: { added: 1 } });
    }
    expect(body.answers).toEqual([0, 1]);
    if (!previous) {
      previous = body.id;
      return route.fulfill({ status: 503 });
    }
    expect(body.id).toBe(previous);
    history.unshift({
      ...history[0]!,
      id: previous,
      title: "Simulacro",
      answered: 2,
      correct: 1,
      omitted: 0,
      reviewable: true,
    });
    return route.fulfill({ json: history[0] });
  });
  await page.goto("/visual-fixtures/aprendizaje?estado=question-bank");
  const check = (name: string) => page.getByRole("checkbox", { name, exact: true });

  await expect(page.getByText("75%")).toBeVisible();
  for (const width of isMobile ? [360, 390] : [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: width < 768 ? 844 : 900 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
    await page.screenshot({ scale: "css", path: test.info().outputPath("bank-" + width + ".png") });
  }
  if (isMobile) {
    const nav = page.getByRole("navigation", { name: "Navegación móvil" });
    await expect(nav.getByRole("link").first()).toHaveAccessibleName("Inicio");
    await expect(nav.getByRole("link").first()).toHaveAttribute("href", "/dashboard");
    await expect(page.locator(".app-topbar .topbar-guide-home")).toBeHidden();
  }
  const bankLink = page.getByRole("link", { name: isMobile ? "QBank" : "Banco de preguntas" });
  await expect(bankLink).toHaveAttribute("href", "/banco-de-preguntas");
  await page.getByText("Repaso 0", { exact: true }).click();
  await expect(page.getByText("2 min 8 s")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("detail.png"), scale: "css" });
  await page.getByText("Volver al banco").click();
  await page.getByRole("button", { name: "Crear examen" }).click();
  const config = page.getByRole("tab", { name: "Configuración" });
  await expect(page.locator(".app-topbar")).toBeInViewport();
  await expect(page.locator(isMobile ? ".mobile-primary-nav" : ".app-sidebar")).toBeInViewport();
  await expect(page.getByRole("spinbutton", { name: "Preguntas" })).toHaveCount(0);
  const bankTab = page.getByRole("tab", { name: "Banco de preguntas" });
  const quantity = page.getByRole("spinbutton", { name: "Preguntas" });
  if (isMobile) {
    await bankTab.press("ArrowRight");
    await expect(config).toBeFocused();
  }
  await page.getByLabel("Nombre de la evaluación").fill("Simulacro");
  await check("Incorrectas").check();
  if (isMobile) await bankTab.click();
  await expect(check("Anatomía")).toBeEnabled();
  await expect(check("Anatomía")).not.toBeChecked();
  if (isMobile) await config.click();
  await check("Incorrectas").uncheck();
  if (isMobile) await bankTab.click();
  await check("Fisiología").check();
  await expect(check("Anatomía")).toHaveJSProperty("indeterminate", true);
  await check("Anatomía").check();
  await expect(quantity).toHaveAttribute("max", "4");
  await page.getByRole("button", { name: "Anatomía" }).click();
  if (isMobile) await config.click();
  await expect(check("Fácil")).toBeChecked();
  await check("Sin asignar").uncheck();
  await expect(quantity).toHaveAttribute("max", "2");
  await check("Fácil").uncheck();
  await expect(quantity).toBeDisabled();
  await check("Fácil").check();
  await check("Sin asignar").check();
  await expect(quantity).toHaveAttribute("max", "4");
  if (isMobile) await bankTab.click();
  await expect(check("Tronco")).toBeChecked();
  await page.getByRole("button", { name: "Tronco" }).click();
  await check("Abdomen").uncheck();
  await expect(page.getByText("Pregunta del examen")).toHaveCount(0);
  const search = page.getByRole("searchbox", { name: "Buscar en el banco" });
  await search.fill("inexistente");
  await expect(page.getByText(/No hay coincidencias/)).toBeVisible();
  await search.fill("epitelial");
  await check("Tejido epitelial").check();
  await search.clear();
  await expect(quantity).toHaveAttribute("max", "4");
  await page.getByLabel("Quitar una pregunta").click();
  await expect(quantity).toHaveValue("3");
  await page.getByLabel("Añadir una pregunta").click();
  await expect(quantity).toHaveValue("4");
  await quantity.fill("2");
  await page.screenshot({ scale: "css", path: test.info().outputPath("selected.png") });
  await page.getByRole("button", { name: "Iniciar examen" }).click();
  const player = page.getByRole("main", { name: "Simulacro" });
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(player.locator("article").getByLabel("Dificultad 5 de 5")).toBeVisible();
  await expect(player.getByText(/^Total [0-9]+:/)).toBeVisible();
  await expect(player.getByText("Volver")).toHaveCount(0);
  for (const width of isMobile ? [360, 390] : [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 800 });
    await page.screenshot({ scale: "css", path: test.info().outputPath("player-" + width + ".png") });
  }
  await expect(player.getByRole("tab", { name: "Explicación" })).toHaveCount(0);
  await expect(player.getByRole("tab", { name: "Bioquímica" })).toHaveCount(0);
  if (!isMobile) {
    const toggle = player.locator("aside").getByRole("button", { name: /^(Colapsar|Desplegar) preguntas$/ });
    await toggle.click();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await expect(player.locator("aside nav")).toHaveCount(0);
    await toggle.click();
  }
  await player.getByRole("button", { name: "Valores de laboratorio" }).click();
  await expect(player.locator("header").getByText("Neuroanatomía")).toBeVisible();
  await expect(player.locator("article").getByLabel("Dificultad 5 de 5").locator("i")).toHaveCount(0);
  const lab = isMobile ? page.getByRole("dialog") : player;
  await lab.getByRole("tab", { name: "Bioquímica" }).press("ArrowRight");
  await expect(lab.getByText("Eritrocitos", { exact: true }).first()).toBeVisible();
  await lab.getByRole("tab", { name: "LCR" }).click();
  await expect(lab.getByText("Líquido cefalorraquídeo")).toBeVisible();
  if (isMobile) await page.keyboard.press("Escape");
  const cross = player.getByLabel("Tachar respuesta B");
  if (!isMobile) {
    await cross.hover();
    await expect(player.getByRole("tooltip")).toContainText("sin responder");
  }
  await cross.click();
  await expect(player.getByRole("button", { name: /Segunda/ })).toBeDisabled();
  await cross.click();
  page.on("dialog", (dialog) => dialog.accept());
  await player.getByText("Reportar error").click();
  await expect(player.getByText("Error reportado")).toBeVisible();
  await player.getByText("Saltar pregunta").click();
  if (isMobile) await player.getByRole("button", { name: "Preguntas", exact: true }).click();
  await page.getByText("Volver", { exact: true }).click();
  await player.getByRole("button", { name: /Segunda/ }).click();
  await expect(player.getByRole("button", { name: /Segunda/ })).toHaveAttribute("aria-pressed", "true");
  await expect(player.getByText("Mostrar respuesta")).toHaveCount(0);
  await player.getByText("Siguiente").click();
  await player.getByRole("button", { name: /Segunda/ }).click();
  if (isMobile) await player.getByRole("button", { name: "Preguntas", exact: true }).click();
  await page.getByText("Volver", { exact: true }).click();
  await expect(player.getByRole("heading", { name: "Pregunta del examen" })).toBeInViewport();
  await player.getByRole("button", { name: /Primera/ }).click();
  await expect(player.getByText("Respuesta correcta")).toHaveCount(0);
  await expect(player.getByRole("button", { name: /Primera/ })).toHaveAttribute("aria-pressed", "true");
  await expect(player.getByText("Explicación de prueba")).toHaveCount(0);
  await expect(player.getByText("Incorrecta")).toHaveCount(0);
  await player.getByText("Ver resultado").click();
  await player.getByText("Reintentar", { exact: true }).click();
  const report = page.getByRole("region", { name: "Simulacro" });
  await expect(report.getByText("63%")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  for (const width of isMobile ? [360, 390] : [768, 1024, 1440]) {
    await page.setViewportSize({ width, height: 844 });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
    await page.screenshot({ path: test.info().outputPath("report-" + width + ".png"), fullPage: true, scale: "css" });
  }
  await report.getByText("Guardar flashcards").click();
  const dialog = page.getByRole("dialog", { name: "Guardar flashcards" });
  await expect(report.getByText("Para repasar")).toHaveCount(0);
  await expect(dialog.getByRole("checkbox")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await report.getByText("Guardar flashcards").click();
  await dialog.getByLabel("Mazo de destino").selectOption("Anatomía");
  await page.screenshot({ path: test.info().outputPath("cards.png"), scale: "css" });
  await dialog.getByText("Guardar 1 tarjeta").click();
  await expect(report.getByText("Flashcards añadidas a «Anatomía»: 1")).toBeVisible();
  await report.getByRole("button", { name: "Incorrectas 1" }).click();
  await expect(report.getByText("Incorrecta · Respuesta consultada")).toBeVisible();
  await expect(report.getByText("1. Pregunta del examen 1")).toHaveCount(0);
  await report.getByText("2. Pregunta del examen 2").click();
  await expect(report.getByText("Explicación de la pregunta 2")).toHaveCount(0);
  await report.getByRole("button", { name: /Todas/ }).click();
  await report.getByText("1. Pregunta del examen 1").click();
  await expect(report.getByText("Siguiente")).toBeEnabled();
  await expect(report.getByText("Explicación de la pregunta 1")).toHaveCount(0);
  await report.getByText("Pregunta 1", { exact: true }).click();
  await expect(report.getByText("1. Pregunta del examen 1")).toBeVisible();
  await report.getByRole("button", { name: "Volver al banco" }).click();
  await expect(page.getByText("Simulacro")).toBeVisible();
  await expect(page.getByText("74%")).toBeVisible();
  await expect(page.getByText(/NaN/)).toHaveCount(0);
});

test("filtra el historial y salta las omisiones al navegar y guardar", async ({ page }) => {
  const id = crypto.randomUUID();
  const history = [{ id, title: "Mi repaso", reviewable: true, omitted: 1, mode: "study",
    answered: 3, correct: 1, date: new Date().toISOString(), seconds: 90 }];
  const items = [1, null, 0].map((choice, i) => ({
    choice, prompt: "Enunciado " + i, subjects: [], topics: [], peers: null,
    ...(choice === null ? { options: [], explanation: "" } : {
      options: ["A", "B"], correctOptionIndex: 0, explanation: "Solución " + i,
    }),
  }));
  await page.route("**/api/question-bank", (route) => {
    if (route.request().method() === "GET") return route.fulfill({json: {history, guides: []}});
    const body = route.request().postDataJSON();
    if (body.action === "review") return route.fulfill({json: {items, cards: 2, average: null, decks: ["Otro"]}});
    expect(body).toEqual({action: "cards", id, deck: "Repaso"});
    return route.fulfill({json: {added: 1}});
  });
  await page.goto("/visual-fixtures/aprendizaje?estado=question-bank");
  await page.getByText("Mi repaso", {exact: true}).click();
  const report = page.getByRole("region", {name: "Mi repaso"});
  const filter = (name: string) => report.getByRole("button", {name, exact: true}).click();
  await filter("Incorrectas 1");
  await expect(report.getByText(/Enunciado/)).toHaveCount(1);
  await expect(report.getByText("1. Enunciado 0")).toBeVisible();
  await filter("Correctas 1");
  await expect(report.getByText("3. Enunciado 2")).toBeVisible();
  await expect(report.getByText("Aciertos de otros")).toHaveCount(0);
  await filter("Todas 3");
  await report.getByText("1. Enunciado 0").click();
  await report.getByText("Siguiente").click();
  await expect(report.getByText("Solución 2")).toBeVisible();
  await report.getByText("Guardar flashcards").click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox").selectOption("");
  await expect(dialog.getByLabel("Nombre del mazo")).toHaveValue("");
  await dialog.getByLabel("Nombre del mazo").fill(" ");
  await expect(dialog.getByText("Guardar 2 tarjetas")).toBeDisabled();
  await dialog.getByLabel("Nombre del mazo").fill("Repaso");
  await page.screenshot({ path: test.info().outputPath("new-deck.png"), scale: "css" });
  await dialog.getByText("Guardar 2 tarjetas").click();
  await expect(report.getByText("Flashcards añadidas a «Repaso»: 1")).toBeVisible();
});

test("administra y previsualiza copias y preguntas independientes", async ({ page, isMobile }) => {
  const item = {
    id: crypto.randomUUID(),
    version: 1,
    hidden: false,
    guide: "Guía",
    subject: null,
    subjects: ["Anatomía"],
    topic: "Tórax",
    archived: false,
    question: { prompt: "Ejemplo", options: ["A", "B"], correctOptionIndex: 0, explanation: "" },
  };
  const items = [item];
  await page.route("**/api/admin/question-bank**", (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON();
      if (body.action === "delete") {
        expect(body.items).toEqual(items.map(({ id, version }) => ({ id, version })));
        items.length = 0;
        return route.fulfill({ json: { saved: true } });
      }
      if (body.action === "removeBranch") {
        expect(body).toEqual({ action: "removeBranch", subject: "Anatomía", unit: "Tronco", topic: null,
          confirmed: [{ topic: "Tórax", count: 1 }] });
        return route.fulfill({ status: 409, json: { error: "bank_conflict" } });
      }
      if (body.items && body.action !== "importReviewed") {
        expect(body.items).toEqual([{ id: item.id, version: 1 }]);
        item.archived = body.archived;
        return route.fulfill({ json: { saved: true } });
      }
      if (body.action === "importReviewed") {
        expect(body.items[0].topic).toBe("Tórax");
        expect(body.items[0].question.card.back).toBe("B editada");
        return route.fulfill({ json: { saved: true } });
      }
      expect(body).toMatchObject({ subject: "Anatomía", topic: "Tórax", question: { difficulty: 3 } });
      items[1] = { ...body, hidden: false, id: crypto.randomUUID(), version: 1, subjects: [], guide: null };
      if (body.archived) {
        for (let i = 3; i <= 28; i++)
          items.push({ ...item, id: crypto.randomUUID(), question: { ...item.question, prompt: "Ejercicio " + i } });
      }
      return route.fulfill({ json: { saved: true } });
    }
    const params = new URL(route.request().url()).searchParams;
    const current = Number(params.get("page") ?? 1);
    const selection = params.get("view") === "selection";
    return route.fulfill({
      json: {
        units: [{ subject: "Anatomía", name: "Tronco" }],
        folders: [
          { subject: "Anatomía", unit: "Tronco", topic: "Tórax", count: items.length },
          { subject: "Anatomía", topic: "Abdomen", count: 12 },
          { subject: "Fisiología", topic: "Regulación de la presión arterial y mecanismos de control", count: 10 },
          { subject: "Histología", topic: "Tejidos", count: 0 },
        ],
        subjects: ["Anatomía"],
        items: selection ? [] : items.slice((current - 1) * 25, current * 25),
        selection: selection ? items.map(({ id, version, archived }) => ({ id, version, archived })) : undefined,
        total: items.length,
        page: current,
        topics: ["Tórax"],
      },
    });
  });
  await page.goto("/visual-fixtures/aprendizaje?estado=bank-admin");
  await expect(page.getByText("Ejemplo", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: /^Anatomía/ }).click();
  const catalogDialog = page.getByRole("dialog");
  await page.getByRole("button", { name: "Nueva unidad en Anatomía" }).click();
  await expect(catalogDialog.getByText("Nueva unidad")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /Nuevo tema en Tronco/ }).click();
  await expect(catalogDialog.getByLabel("Unidad")).toHaveValue("Tronco");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: "Eliminar tema Tórax" }).click();
  await expect(catalogDialog.getByText(/copias compartidas/)).toBeVisible();
  await catalogDialog.getByText("Cancelar").click();
  await page.getByRole("button", { name: "Eliminar unidad Tronco" }).click();
  await catalogDialog.getByRole("button", { name: "Eliminar", exact: true }).click();
  await expect(catalogDialog.getByRole("alert")).toContainText("contenido cambió");
  await page.keyboard.press("Escape");
  await page.getByRole("button", {name: "Editar tema Tórax"}).click();
  await expect(page.getByRole("dialog").getByLabel("Unidad")).toHaveValue("Tronco");
  await page.getByRole("button", {name:"Cancelar", exact:true}).click();
  await page.screenshot({ path: test.info().outputPath("catalog.png"), scale: "css" });
  const viewport = page.viewportSize()!;
  await page.getByLabel("Buscar materia, unidad o tema").fill("regulacion");
  await expect(page.getByText(/Regulación de la presión/)).toBeVisible();
  for (const width of [360, 390, 768, 1024, 1440]) {
    await page.setViewportSize({ width, height: viewport.height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  }
  await page.setViewportSize(viewport);
  await page.getByLabel("Buscar materia, unidad o tema").clear();
  await page.getByRole("button", { name: /^Tórax/ }).click();
  const drop = page.locator('input[accept=".json,application/json"]');
  const file = (name: string, data: object) => ({
    name,
    mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify(data)),
  });
  const source = {
      formato: "koraz-editorial-1",
      lote: "qa",
      materia: "Anatomía",
      preguntas: [
        {
          id: "P001",
          dificultad: 3,
          enunciado: "¿Qué letra sigue a la A?",
          punto_clave: "Secuencia",
          clave: "B",
          opciones: [..."ABCD"].map((id) => ({ id, texto: id, explicacion: "Explicación " + id })),
        },
      ],
  };
  await drop.setInputFiles(file("unificado.json", {
    ...source,
    preguntas: source.preguntas.map(q => ({ ...q, flashcard: { anverso: "Tras A", reverso: "B" } })),
  }));
  await expect(page.getByLabel("Reverso")).toHaveValue("B");
  page.once("dialog", d => d.accept());
  await page.getByRole("button", { name: "Volver al tema" }).click();
  await drop.setInputFiles(file("preguntas.json", source));
  await expect(page.getByText(/Añade el JSON/)).toBeVisible();
  const transfer = await page.evaluateHandle(() => {
    const data = new DataTransfer();
    data.items.add(
      new File(
        [
          JSON.stringify({
            formato: "koraz-flashcards-1",
            lote: "qa",
            flashcards: [{ pregunta_id: "P001", anverso: "Tras A", reverso: "B" }],
          }),
        ],
        "flashcards.json",
        { type: "application/json" },
      ),
    );
    return data;
  });
  await page.getByRole("button", { name: /Suelta aquí/ }).dispatchEvent("drop", { dataTransfer: transfer });
  await transfer.dispose();
  await page.getByLabel("Reverso").fill("B editada");
  await page.getByText("Guardar lote (1)").click();
  await expect(page.getByText("Preguntas importadas: 1")).toBeVisible();
  await page.getByText("Ejemplo", { exact: true }).click();
  await expect(page.getByText("Respuesta correcta")).toBeVisible();
  await page.keyboard.press("Escape");
  await page.getByLabel("Buscar preguntas").fill("Ejemplo");
  await page.getByText("Añadir pregunta").click();
  const dialog = page.getByRole("dialog");
  const editor = page.getByRole("region", { name: /Nueva pregunta|Editar pregunta/ });
  await expect(dialog).toHaveCount(0);
  await expect(editor.getByLabel(/^(Materia|Tema)$/)).toHaveCount(0);
  await editor.getByLabel("Enunciado").fill("¿Cuál es la opción correcta?");
  await editor.getByLabel("Opción 1").fill("Uno");
  await editor.getByLabel("Opción 2").fill("Dos");
  await editor.getByLabel("Correcta 2").check();
  await editor.getByLabel("Justificación 2").fill("Esta es la segunda alternativa.");
  const picture = "/api/guide-images/" + crypto.randomUUID();
  await page.route("**/api/guide-images/storage", route => route.fulfill({ json: { images: [{ src: picture, guides: ["Atlas"] }] } }));
  await page.route("**" + picture + "**", route => route.fulfill({ contentType: "image/svg+xml", body: '<svg xmlns="http://www.w3.org/2000/svg" width="100" height="80"/>' }));
  await editor.getByText("Imágenes de la plataforma").click();
  await editor.getByRole("button", { name: /Añadir imagen 1 a la explicación/ }).click();
  await editor.getByLabel("Anverso").fill("Primera cifra positiva");
  await editor.getByLabel("Reverso").fill("Uno");
  const levels = editor.getByRole("group", { name: "Dificultad" });
  await expect(levels.locator('svg[fill="#bec9d9"]')).toHaveCount(5);
  const easyButton = levels.getByRole("button", { name: "Fácil", exact: true });
  await easyButton.click();
  await expect(levels.locator('svg[fill="currentColor"]')).toHaveCount(2);
  await easyButton.click();
  await expect(levels.locator('svg[fill="#bec9d9"]')).toHaveCount(5);
  await levels.getByRole("button", { name: "Media" }).click();
  await expect(levels.locator('svg[fill="currentColor"]')).toHaveCount(3);
  await editor.getByText("Adicionales · guías y rutas").click();
  await editor.getByText("Añadir material").click();
  await editor.getByLabel("Título del material").fill("Lectura");
  await editor.getByLabel("Enlace de Koraz").fill("/guias/lectura");
  await editor.getByLabel("Enunciado").focus();
  await page.screenshot({ path: test.info().outputPath("editor.png"), scale: "css" });
  if (!isMobile) await expect(editor.getByRole("heading", { name: "¿Cuál es la opción correcta?" })).toBeInViewport();
  await editor.getByText("Vista previa").click();
  await expect(editor.getByLabel("Enunciado")).toBeHidden();
  await editor.getByRole("button", { name: /Uno/ }).click();
  await expect(editor.getByText("Esta es la segunda alternativa.").filter({ visible: true })).toBeVisible();
  await editor.getByRole("button", { name: "Editar", exact: true }).click();
  await expect(editor.getByLabel("Correcta 2")).toBeChecked();
  await editor.getByText("Guardar pregunta").click();
  await expect(page.getByLabel("Buscar preguntas")).toHaveValue("");
  await page.getByText("¿Cuál es la opción correcta?").click();
  await expect(dialog.getByRole("link", { name: /Lectura/ })).toHaveAttribute("href", "/guias/lectura");
  await expect(dialog.getByText("Esta es la segunda alternativa.")).toBeVisible();
  await expect(dialog.getByAltText("Imagen de la explicación 1")).toHaveAttribute("src", picture);
  await page.getByText("Editar pregunta").click();
  await expect(editor.getByLabel("Correcta 2")).toBeChecked();
  await editor.getByLabel(/Archivar/).check();
  await editor.getByText("Guardar pregunta").click();
  await expect(page.getByText("Archivada", { exact: true })).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("admin.png"), scale: "css" });
  await expect(page.getByLabel("Origen")).toHaveCount(0);
  const first = page.getByText("Ejemplo", { exact: true });
  const edit = page.getByRole("button", { name: "Editar pregunta", exact: true }).first();
  if (!isMobile) {
    await page.mouse.move(0, 0);
    await expect(edit.locator("..")).toHaveCSS("opacity", "0");
    await first.hover();
  }
  await expect(edit.locator("..")).toHaveCSS("opacity", "1");
  await page.getByRole("button", { name: "Archivar pregunta", exact: true }).first().click();
  await expect(page.getByText("Archivada", { exact: true })).toHaveCount(2);
  const all = page.getByLabel("Seleccionar todas las preguntas");
  await all.click();
  await expect(all).toBeChecked();
  await expect(page.getByText("28 seleccionadas")).toBeVisible();
  await page.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(page.getByText("Ejercicio 28", { exact: true })).toBeVisible();
  const one = page.getByLabel("Seleccionar pregunta 1", { exact: true });
  await expect(one).toBeChecked();
  await one.uncheck();
  await expect(page.getByText("27 seleccionadas")).toBeVisible();
  await all.click();
  await expect(all).toBeChecked();
  await expect(page.getByText("28 seleccionadas")).toBeVisible();
  for (const name of ["Archivar", "Restaurar", "Eliminar"]) {
    const action = page.getByRole("button", { name, exact: true });
    await expect(action.locator("svg")).toBeVisible();
    await expect(action).toHaveText("");
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  const remove = page.getByRole("button", { name: "Eliminar", exact: true });
  page.once("dialog", (dialog) => dialog.dismiss());
  await remove.click();
  await expect(page.getByText("28 seleccionadas")).toBeVisible();
  page.once("dialog", (dialog) => dialog.accept());
  await remove.click();
  await expect(page.getByText("0 preguntas", { exact: true })).toBeVisible();
  await expect(remove).toHaveCount(0);
});

test("estudio muestra la corrección al responder y permite marcar", async ({ page, isMobile }) => {
  let checks = 0;
  const src = "/api/guide-images/" + crypto.randomUUID();
  await page.route("**" + src, (route) =>
    route.fulfill({
      contentType: "image/svg+xml",
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="150"><circle cx="100" cy="70" r="50" fill="blue"/></svg>',
    }),
  );
  const key = "a".repeat(64),
    id = crypto.randomUUID();
  const item = { key, marked: false, hasImage: false, last: null, correct: false, incorrect: false };
  await page.route("**/api/question-bank", (route) => {
    if (route.request().method() === "GET")
      return route.fulfill({
        json: {
          history: [],
          guides: [
            {
              title: "",
              subjects: ["Anatomía"],
              topics: ["Tórax"],
              questions: [item, { ...item, key: "b".repeat(64) }],
            },
          ],
        },
      });
    const data = route.request().postDataJSON();
    if (data.action === "mark") return route.fulfill({ json: { marked: true } });
    if (data.action === "check") {
      if (data.answer === null)
        return route.fulfill({ json: { correctOptionIndex: 1, explanation: "Solución consultada" } });
      expect(data.answer).toBe(1);
      if (!checks++) return route.fulfill({ status: 503 });
      return route.fulfill({ json: { correctOptionIndex: 0, explanation: "Explicación de prueba\nPuntos clave:\n• Primero\n• Segundo", explanationImages: [src], rationales: ["Razón A", "Razón B"] } });
    }
    expect(data.mode).toBe("study");
    return route.fulfill({
      json: {
        id,
        questions: [
          { key, prompt: "Ejemplo de estudio. ".repeat(45), image: src, difficulty: 1, options: ["Uno", "Dos"] },
          { key: "b".repeat(64), prompt: "Otra pregunta", options: ["Tres", "Cuatro"] },
        ],
      },
    });
  });
  await page.goto("/visual-fixtures/aprendizaje?estado=question-bank");
  await expect(page.getByText("Aún no has terminado un examen")).toBeVisible();
  await page.getByText("Crear examen").click();
  await page.getByRole("checkbox", { name: "Anatomía" }).check();
  if (isMobile) await page.getByRole("button", { name: "Configurar" }).click();
  await page.getByRole("button", { name: "Estudio", exact: true }).click();
  await page.getByRole("button", { name: "Iniciar examen" }).click();
  const dialog = page.getByRole("main");
  await expect(dialog.locator("article").getByLabel("Dificultad 1 de 5")).toBeVisible();
  await expect(dialog.locator("article").getByText("Muy fácil")).toBeVisible();
  await expect(dialog.getByText(/^Total [0-9]+:/)).toBeVisible();
  const list = page.getByRole("navigation", { name: "Preguntas" });
  async function showList() {
    if (isMobile) await dialog.getByRole("button", { name: "Preguntas", exact: true }).click();
  }
  await showList();
  await expect(list.getByRole("button").nth(1)).toHaveText("2");
  await expect(list.getByLabel(/Dificultad/)).toHaveCount(2);
  await expect(list.getByText("En curso")).toHaveCount(1);
  if (isMobile) await page.keyboard.press("Escape");
  await dialog.getByText("Saltar pregunta").click();
  await showList();
  await expect(list.getByText("Sin ver")).toHaveCount(0);
  await list.getByRole("button", { name: /Saltada/ }).click();
  await dialog.getByRole("button", { name: "Ampliar imagen 1" }).click();
  await expect(page.getByRole("dialog").getByRole("img", { name: "Imagen ampliada" })).toBeVisible();
  await page.keyboard.press("Escape");
  const mark = dialog.getByLabel("Marcar pregunta");
  await mark.click();
  await expect(mark).toHaveAttribute("aria-pressed", "true");
  await dialog.getByRole("button", { name: /Dos/ }).click();
  await expect(dialog.getByRole("button", { name: /Uno/ })).toBeDisabled();
  await dialog.getByText("Reintentar", { exact: true }).click();
  await expect(dialog.getByText("Tu respuesta · Incorrecta")).toBeVisible();
  if (isMobile) await dialog.getByRole("tab", { name: "Explicación" }).click();
  await expect(dialog.getByText("Explicación de prueba")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("explanation.png"), scale: "css" });
  await expect(dialog.getByAltText("Ampliar imagen de la explicación 1")).toBeVisible();
  await expect(dialog.getByRole("listitem").filter({ hasText: "Segundo" })).toBeVisible();
  await expect(dialog.getByText("Explicación de prueba")).toHaveCount(1);
  if (isMobile) await dialog.getByRole("tab", { name: "Pregunta", exact: true }).click();
  await expect(dialog.getByText("Razón B")).toBeVisible();
  const first = dialog.getByRole("button", { name: /Uno/ });
  await expect(first).toHaveAttribute("aria-expanded", "true");
  await expect(first).toHaveAttribute("aria-pressed", "false");
  await expect(dialog.getByText("Razón A")).toBeVisible();
  await first.click();
  await expect(dialog.getByText("Razón A")).toHaveCount(0);
  expect(checks).toBe(2);
  await expect(dialog.getByLabel("Salir del examen")).toHaveCount(0);
  await showList();
  await expect(list.getByText("Saltada")).toHaveCount(1);
  await expect(list.getByLabel("Dificultad 1 de 5")).toBeVisible();
  if (isMobile) {
    await expect(page.getByRole("dialog").getByText(/Ejemplo de estudio/)).toBeVisible();
    await page.keyboard.press("Escape");
  }
  await dialog.getByText("Siguiente").click();
  await expect(dialog.getByRole("heading", { name: "Otra pregunta" })).toBeInViewport();
  await dialog.getByText("Mostrar respuesta").click();
  if (isMobile) await dialog.getByRole("tab", { name: "Explicación" }).click();
  await expect(dialog.getByText("Solución consultada")).toBeVisible();
  await showList();
  await expect(list.getByText("Saltada")).toHaveCount(0);
  await expect(list.getByText("Respuesta consultada")).toHaveCount(1);
  await expect(list.getByLabel("Incorrecta")).toHaveCount(2);
  await page.getByText("Volver", { exact: true }).click();
  await expect(dialog.getByRole("heading", { name: /Ejemplo de estudio/ })).toBeInViewport();
  await expect(dialog.getByText("Tu respuesta · Incorrecta")).toBeVisible();
});

test("detalle del examen con una incorrecta y una sin responder", async ({ page, isMobile }) => {
  const history = [{ id: crypto.randomUUID(), title: "Examen 9", reviewable: true, omitted: 1, mode: "exam",
    answered: 2, correct: 0, date: new Date(2026, 11, 31, 20, 59).toISOString(), seconds: 203 }];
  const base = { subjects: [], topics: [], peers: null, explanation: "" };
  const items = [
    { ...base, choice: 2, correctOptionIndex: 1, difficulty: 4,
      rationales: ["", "Explicación de B", "Explicación de C", ""],
      prompt: "Desde la confluencia de los senos se sigue el relieve mediano que separa las dos fosas cerebelosas. ¿Hacia dónde se avanza y qué pliegue se fija allí?",
      options: [
        "Hacia el lambda, por la inserción de la hoz del cerebro",
        "Hacia el foramen magno, por la inserción de la hoz del cerebelo",
        "Hacia el temporal, por la inserción de la tienda del cerebelo",
        "Hacia el foramen magno, por la inserción de la hoz del cerebro",
      ] },
    { ...base, choice: null, options: [],
      prompt: "¿Qué superficies del occipital se apoyan directamente en las carillas articulares superiores del atlas?" },
  ];
  await page.route("**/api/question-bank", route => route.fulfill({
    json: route.request().method() === "GET" ? { history, guides: [] } : { items, cards: 1, average: null },
  }));
  await page.goto("/visual-fixtures/aprendizaje?estado=question-bank");
  await page.getByText("Examen 9", { exact: true }).click();
  const report = page.getByRole("region", { name: "Examen 9" });
  await expect(report.getByText("Respuesta correcta")).toBeVisible();
  await expect(report.getByText("Tu respuesta")).toBeVisible();
  await expect(report.getByText("102 s")).toBeVisible();
  await expect(report.getByText(/Modo:/)).toContainText("Examen");
  await expect(page.locator(".app-topbar")).toBeVisible();
  await expect(page.locator(isMobile ? ".mobile-primary-nav" : ".app-sidebar")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  for (const width of isMobile ? [320, 360, 390] : [768, 901, 1024, 1344, 1440]) {
    await page.setViewportSize({ width, height: width === 1344 ? 756 : 900 });
    expect(await report.evaluate(el => el.scrollWidth <= el.clientWidth)).toBe(true);
    expect(await report.getByText("Pregunta 1", { exact: true }).evaluate(el => el.clientHeight)).toBeLessThan(30);
    if (isMobile) await report.getByText("Pregunta 1", { exact: true }).evaluate(el => el.closest("button")!.scrollIntoView());
    await page.screenshot({ path: test.info().outputPath("detail-" + width + ".png"), scale: "css" });
  }
  const toggle = (letter: string) => report.getByRole("button", { name: new RegExp("explicación de la opción " + letter) });
  await expect(toggle("A")).toHaveCount(0);
  await expect(toggle("B")).toHaveAttribute("aria-expanded", "false");
  await toggle("B").click();
  const reason = report.getByText("Explicación de B");
  await expect(reason).toBeVisible();
  expect((await reason.boundingBox())!.y).toBeGreaterThan((await toggle("B").boundingBox())!.y);
  await expect(report.getByText("Explicación de C")).toHaveCount(0);
  await toggle("C").press("Enter");
  await toggle("B").click();
  await expect(report.getByText("Explicación de B")).toHaveCount(0);
  await expect(report.getByText("Explicación de C")).toBeVisible();
  await report.getByText("Siguiente").click();
  await expect(report.getByText("Pregunta 2", { exact: true })).toBeVisible();
  await expect(report.getByText("Respuesta correcta")).toHaveCount(0);
  await report.getByText("Anterior").click();
  await expect(report.getByRole("button", { name: /Pregunta 1/ })).toBeFocused();
  await page.keyboard.press("Space");
  await expect(report.getByText("Tu respuesta")).toHaveCount(0);
});
