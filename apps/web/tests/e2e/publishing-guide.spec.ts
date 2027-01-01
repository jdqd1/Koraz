import { expect, test, type Page } from "@playwright/test";

const fixture = "/visual-fixtures/publicar-local";

test("el temario abre ramas con teclado y conserva el contexto de cada guía", async ({ page }) => {
  await page.route("**/api/content-order?*", route => route.fulfill({ json: { topics: [] } }));
  await page.goto(fixture + "?ordering=student&asignatura=anatomia&tema=torax");
  const tree = page.getByRole("navigation", { name: "Temario de guías" });
  const topic = tree.getByRole("button", { name: "Tórax" });
  await expect(topic).toHaveAttribute("aria-expanded", "true");
  const links = tree.getByRole("link");
  await expect(links).toHaveCount(3);
  await expect(links.first()).toHaveAttribute("href", /asignatura=anatomia&tema=T%C3%B3rax.*origen=guias/);
  await topic.press("Space");
  await expect(links).toHaveCount(0);
  await topic.press("Enter");
  await expect(links).toHaveCount(3);
  await tree.getByText("Contraer todo").click();
  await expect(topic).toHaveCount(0);
  await tree.getByText("Expandir todo").click();
  await expect(links).toHaveCount(5);
  await links.first().locator("span").evaluate(node => { node.textContent = "Neuroanatomía".repeat(12); });
  expect(await tree.evaluate(node => node.scrollWidth <= node.clientWidth && node.clientWidth <= 760)).toBe(true);
});

async function openEditor(page: Page, imageSrc?: string) {
  await page.goto(fixture);
  const guide = JSON.parse(await page.locator("#mock-data").textContent() || "");
  if (imageSrc) guide.content.document.content.unshift({
    type: "image", attrs: { src: imageSrc, alt: "Figura guardada", figure: 1 },
  });
  await page.route("**/api/editor/content-index?*", (route) => route.fulfill({
    json: { items: [guide], index: { nextCursor: null, totalItems: 1, totalPublications: 1 } },
  }));
  await page.route(`**/api/editor/content/${guide.id}`, (route) => route.fulfill({ json: guide }));
  const response = page.waitForResponse((r) => new URL(r.url()).searchParams.get("subjectId") === guide.subjectIds[0]);
  await page.getByLabel("Filtrar por materia").selectOption({ label: "Anatomía" });
  await response;
  await expect(page.locator(".studio-item")).toHaveCount(1);
  await page.locator(".studio-item").click();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await expect(page.locator(".guide-editor-workspace")).toBeVisible();
  await expect(page.locator(".app-sidebar")).toBeHidden();
  await expect(page.locator(".app-topbar")).toBeHidden();
}

test("importa flashcards sin modificar el cuestionario", async ({ page, isMobile }) => {
  await openEditor(page);
  if (isMobile) await page.getByRole("button", { name: /^Complementos/ }).click();
  const panel = page.getByRole("button", { name: /^Flashcards/ });
  await panel.click();
  const file = page.getByLabel("Seleccionar archivo JSON con flashcards");
  const upload = (flashcards: unknown[]) => file.setInputFiles({
    name: "tarjetas.json", mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ version: 1, flashcards })),
  });
  const card = { frente: "¿Qué letra precede a B?", reverso: "La A" };
  await upload([card, { frente: "Incompleta" }]);
  await expect(page.getByText(/Revisa la tarjeta 2/)).toBeVisible();
  await expect(panel).toContainText("2");
  await upload([card]);
  await expect(panel).toContainText("3");
  await expect(page.getByRole("textbox", { name: "Frente", exact: true }).last()).toHaveValue(card.frente);
  await expect(page.getByRole("textbox", { name: "Reverso", exact: true }).last()).toHaveValue(card.reverso);
  await expect(page.getByRole("button", { name: /^Cuestionario/ })).toContainText("8");
  await page.getByLabel("Eliminar tarjeta 3").click();
  await expect(panel).toContainText("2");
  await upload([card]);
  await expect(panel).toContainText("3");
  if (isMobile) await page.keyboard.press("Escape");
  const saving = page.waitForRequest(request => request.method() === "PATCH" && request.url().includes("/api/editor/content/"));
  await page.getByLabel("Guardar guía", { exact: true }).click();
  const { content } = (await saving).postDataJSON();
  expect(content.cards).toHaveLength(3);
  expect(content.cards[2]).toMatchObject({ front: card.frente, back: card.reverso, id: expect.any(String), memoryVersion: 1 });
  expect(content.quiz.questions).toHaveLength(8);
  expect(content.keyPoints).toHaveLength(18);
});

test("el cuestionario explica la respuesta y permite continuar con el teclado", async ({ page, isMobile }) => {
  await page.goto(fixture + "?reader=1");
  await page.getByLabel(isMobile ? "Abrir recursos de estudio" : "Expandir recursos de estudio").click();
  await page.getByRole("button", { name: /^Cuestionario/ }).click();
  const dialog = page.getByRole("dialog");
  const options = dialog.getByRole("group", { name: "Opciones de respuesta" }).getByRole("button");
  await expect(dialog.getByText("Pregunta 1 de 8")).toBeVisible();
  await expect(dialog.getByRole("status")).toHaveCount(0);
  await options.last().press("Enter");
  await expect(options.first()).toBeDisabled();
  await expect(dialog.getByRole("status")).toContainText("Respuesta incorrecta");
  await expect(dialog.getByRole("status")).toContainText("Cuerpo vertebral");
  await dialog.getByRole("button", { name: "Siguiente" }).press("Enter");
  await expect(dialog.getByText("Pregunta 2 de 8")).toBeVisible();
  await expect(dialog.getByRole("heading", { level: 3 })).toBeFocused();
  await expect(options.first()).toBeEnabled();
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("filtra por materia y abre los complementos sin recortar respuestas", async ({ page, isMobile }) => {
  await openEditor(page);
  if (isMobile) await page.getByRole("button", { name: /^Complementos/ }).click();
  await page.getByRole("button", { name: /^Puntos clave/ }).click();
  const option = page.getByLabel("Opción 2 de la pregunta 1", { exact: true });
  await expect(option).toBeVisible();
  await expect.poll(() => option.evaluate((el) => el.scrollHeight <= el.clientHeight + 1)).toBe(true);
});

test("unifica el índice, muestra tarjetas sin enlaces y abre la práctica en un toque", async ({ page, isMobile }) => {
  await page.goto(`${fixture}?reader=1`);
  // The Next development indicator overlaps the first control on small screens.
  if (isMobile) await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.getByLabel(isMobile ? "Abrir índice" : "Expandir índice de la guía").click();
  const parent = page.getByRole("link", { name: /Organización general/ });
  await expect(parent).toHaveAttribute("aria-expanded", "false");
  await parent.press("Enter");
  if (isMobile) await page.getByLabel("Abrir índice").click();
  await expect(parent).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("link", { name: "Partes de la vértebra" })).toBeVisible();
  await expect(page.locator(".outline-node-row button")).toHaveCount(0);
  await page.getByLabel(isMobile ? "Abrir recursos de estudio" : "Expandir recursos de estudio").click();
  await page.getByRole("button", { name: /^Puntos clave/ }).click();
  const cards = page.locator(".published-rich-guide-key-points li");
  await expect(cards).toHaveCount(18);
  await expect(cards.locator("button, a")).toHaveCount(0);
  await cards.last().scrollIntoViewIfNeeded();
  await expect(cards.last()).toBeInViewport();
  for (const name of [/^Cuestionario/, /^Flashcards/]) {
    await page.getByRole("button", { name }).click();
    await expect(page.getByRole("dialog")).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    if (isMobile) await page.getByLabel("Abrir recursos de estudio").click();
  }
});

test("resalta selecciones sucesivas y alterna una sola desde la barra flotante", async ({ page, isMobile }) => {
  await openEditor(page);
  await expect(page.locator(".guide-editor-heading").getByRole("button", { name: "Editar", exact: true, pressed: true })).toBeVisible();
  const editor = page.locator(".guide-editor-canvas .tiptap");
  const mode = page.locator(".guide-format-toolbar").getByLabel("Resaltar");
  const once = page.locator(".guide-selection-toolbar").getByLabel("Resaltar");
  async function selectWord(text: string) {
    const word = editor.getByText(text, { exact: true });
    await word.scrollIntoViewIfNeeded();
    await word.evaluate((node) => {
      node.closest<HTMLElement>("[contenteditable]")?.focus();
      const range = document.createRange();
      range.selectNodeContents(node);
      window.getSelection()?.removeAllRanges();
      window.getSelection()?.addRange(range);
    });
  }
  await mode.click();
  await expect(mode).toHaveAttribute("aria-pressed", "true");
  await selectWord("resistencia");
  await expect(editor.locator("mark")).toHaveText(["resistencia"]);
  await selectWord("movilidad");
  await expect(editor.locator("mark")).toHaveText(["resistencia", "movilidad"]);
  await page.keyboard.press("Escape");
  await expect(mode).toHaveAttribute("aria-pressed", "false");
  await selectWord("conducto vertebral");
  await expect(once).toBeVisible();
  await once.click();
  await expect(editor.locator("mark")).toHaveCount(3);
  await once.click();
  await expect(editor.locator("mark")).toHaveCount(2);
  if (!isMobile) {
    await page.getByLabel("Contraer índice de la guía").click();
    await page.getByLabel("Contraer complementos de la guía").click();
    await expect.poll(() => page.locator(".guide-editor-canvas").evaluate((el) => Math.round(el.getBoundingClientRect().width))).toBe(794);
  }
  await page.getByLabel("Vista previa de lector").click();
  await expect(page.locator(".published-rich-guide-article")).toBeVisible();
  await expect(page.locator(".app-topbar")).toBeHidden();
  await page.getByLabel("Volver al editor", { exact: true }).getByRole("link").click();
  await expect(editor.locator("mark")).toHaveCount(2);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(mode).toBeInViewport();
  await page.getByRole("button", { name: "Volver a Publicar contenido" }).click();
  await page.getByRole("button", { name: "Volver sin guardar" }).click();
  await expect(page.locator(".studio-main")).toBeVisible();
  await expect(page.locator(".app-topbar")).toBeVisible();
});

test("conserva la navegación del lector y centra la hoja con los paneles contraídos", async ({ page, isMobile }) => {
  await page.addInitScript(() => localStorage.setItem("cediah:sidebar-collapsed", "false"));
  await page.goto(`${fixture}?reader=1`);
  const header = page.locator(".app-topbar");
  await expect(page.getByText("Resaltar lo importante")).toBeVisible();
  await page.getByLabel("Aumentar tamaño de texto").click();
  await expect(page.locator(".reading-scale output")).toHaveText("110%");
  if (isMobile) {
    await expect(header).toBeHidden();
    await expect(page.locator(".published-reader-mobile-toolbar")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    return;
  }
  await expect(header).toBeVisible();
  await expect(header.getByRole("combobox")).toBeVisible();
  await expect(header.getByRole("link", { name: "Ir al inicio" })).toBeVisible();
  await expect(header.getByRole("button")).toHaveCount(0);
  await page.mouse.wheel(0, 260);
  await expect(header).not.toBeInViewport();
  await page.mouse.wheel(0, -80);
  await expect(header).toBeInViewport({ ratio: 0.99 });
  await page.evaluate(() => window.scrollTo(0, 0));
  await expect(page.locator(".app-sidebar")).toBeVisible();
  await expect(page.locator(".app-shell")).toHaveClass(/sidebar-collapsed/);
  await page.locator(".sidebar-menu-trigger").click();
  await expect(page.locator(".app-shell")).not.toHaveClass(/sidebar-collapsed/);
  await page.locator(".sidebar-menu-trigger").click();
  expect(await page.evaluate(() => localStorage.getItem("cediah:sidebar-collapsed"))).toBe("false");
  for (const side of ["outline", "support"]) {
    const tab = page.locator(`.published-rich-guide-${side}-toggle`);
    await expect(tab).toHaveAttribute("aria-expanded", "false");
    await expect(tab).toHaveCSS("width", "60px");
    await tab.hover();
    await expect(tab).toHaveCSS("width", "72px");
    await expect(tab).toHaveAttribute("aria-expanded", "false");
    await tab.click();
    await expect(tab).toHaveAttribute("aria-expanded", "true");
    await tab.press("Enter");
  }
  await expect.poll(() => page.locator(".published-rich-guide-article").evaluate((el) => {
    const sheet = el.getBoundingClientRect();
    const layout = el.parentElement!.getBoundingClientRect();
    return Math.round(sheet.width) === 688 && Math.abs(sheet.x + sheet.width / 2 - layout.x - layout.width / 2) < 1;
  })).toBe(true);
});

for (const view of ["editor", "lector"] as const) {
  test(`el índice del ${view} sigue los saltos y el desplazamiento manual`, async ({ page, isMobile }) => {
    const editing = view === "editor";
    if (editing) {
      await openEditor(page);
      await expect(page.locator(".guide-editor-heading").getByRole("button", { name: "Editar", exact: true, pressed: true })).toBeVisible();
    } else {
      await page.goto(`${fixture}?reader=1`);
    }
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.addStyleTag({ content: `
      nextjs-portal { display: none }
      :is(.guide-editor-canvas .tiptap, .published-rich-guide-article) h2 { margin-bottom: 110vh !important }
    ` });
    const list = page.locator(editing ? ".guide-editor-outline ol" : ".published-rich-guide-outline-links");
    const toggle = editing
      ? page.locator(".guide-editor-mobile-sidebar-controls button").first()
      : page.getByLabel("Abrir índice");
    if (isMobile) await toggle.click();
    else if (!editing) await page.getByLabel("Expandir índice de la guía").click();
    await list.getByText("Referencias", { exact: false }).last().click();
    const heading = page.locator(editing ? ".tiptap h2" : ".published-rich-guide-article h2").last();
    await expect(heading).toBeInViewport();
    const current = list.locator('[aria-current="location"]');
    await expect(current).toContainText("Referencias");
    await page.evaluate(() => window.scrollTo({ top: 0, behavior: "instant" }));
    await expect(current).toContainText("Organización general");
    if (isMobile) await toggle.click();
    await expect(current).toBeInViewport();
  });
}

test("ordena todas las páginas por materia y conserva los filtros", async ({ page }) => {
  await page.goto(fixture);
  const guide = JSON.parse(await page.locator("#mock-data").textContent() || "");
  const rows = page.locator(".studio-item");
  const topic = page.getByLabel("Filtrar por materia");
  await expect(rows.first()).toContainText("Ciclo cardíaco");
  await topic.selectOption("subject");
  await expect(rows.first()).toContainText("Columna vertebral");
  await expect(rows.first().locator("b")).toHaveText("Anatomía");
  const physiology = await topic.locator("option", { hasText: "Fisiología" }).getAttribute("value");
  await page.route("**/api/editor/content-index?*", (route) => {
    const params = new URL(route.request().url()).searchParams;
    const second = params.has("cursor");
    const other = { ...guide, id: "a1000000-0000-4000-8000-000000000123", title: "Aorta", subjectIds: [physiology] };
    return route.fulfill({ json: {
      items: [second ? guide : other],
      index: { nextCursor: second ? null : "next", totalItems: 2, totalPublications: 2 },
    } });
  });
  await page.getByLabel("Filtrar por tipo").selectOption("guide");
  await page.getByLabel("Filtrar por estado").selectOption("draft");
  await expect(rows).toHaveCount(2);
  await expect(rows.locator("strong")).toHaveText(["Columna vertebral", "Aorta"]);
  await expect(page.locator(".studio-active-filters button")).toHaveCount(3);
  await expect(page.locator(".studio-items").evaluate((el) => el.scrollWidth <= el.clientWidth)).resolves.toBe(true);
});

async function insertGuideTable(page: Page) {
  await openEditor(page);
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await expect(page.locator(".guide-editor-heading").getByRole("button", { name: "Editar", exact: true, pressed: true })).toBeVisible();
  const editor = page.locator(".guide-editor-canvas .tiptap");
  await editor.getByText("resistencia", { exact: true }).click();
  await page.keyboard.press("End");
  const count = await editor.locator("table").count();
  await page.getByLabel("Insertar tabla", { exact: true }).click();
  await page.getByLabel("3 filas por 3 columnas").click();
  await expect(editor.locator("table")).toHaveCount(count + 1);
  const table = editor.locator("table").first();
  await expect(table.locator("th")).toHaveCount(3);
  await table.evaluate(el => el.scrollIntoView({ block: "center" }));
  return { editor, table };
}

test("edita tablas, limita la selección a las celdas y conserva el formato", async ({ page }) => {
  const { editor, table } = await insertGuideTable(page);
  const cells = table.locator("td");
  await cells.first().click();
  await page.keyboard.type("Uno");
  await cells.nth(1).click();
  await page.keyboard.type("Dos");
  await cells.first().dragTo(cells.nth(1));
  await expect(editor.locator(".selectedCell")).toHaveCount(2);
  expect(await cells.first().evaluate(el => getComputedStyle(el).position)).toBe("relative");
  const bar = page.locator(".guide-selection-toolbar");
  await bar.getByLabel("Centrar").click();
  await expect(cells.locator("p").first()).toHaveCSS("text-align", "center");
  await expect(cells.locator("p").nth(1)).toHaveCSS("text-align", "center");
  await bar.getByLabel("Combinar celdas").click();
  await expect(cells.first()).toHaveAttribute("colspan", "2");
  await expect(cells.first()).toContainText("Dos");
  await page.locator(".guide-format-toolbar").getByLabel("Dividir celda").click();
  await expect(cells).toHaveCount(6);
  await page.getByLabel("Deshacer", { exact: true }).click();
  await expect(cells.first()).toHaveAttribute("colspan", "2");
  await page.getByLabel("Vista previa de lector").click();
  await expect(page.locator(".rich-guide-table td").first()).toHaveAttribute("colspan", "2");
});

test("edita tablas con arrastre de columnas y de la tabla completa", async ({ page }) => {
  const { editor, table } = await insertGuideTable(page);
  const count = await editor.locator("table").count();
  const cell = table.locator("th").first();
  const rect = (await cell.boundingBox())!;
  await page.mouse.move(rect.x + rect.width - 2, rect.y + 12);
  await expect(editor.locator(".column-resize-handle").first()).toBeAttached();
  await page.mouse.down();
  await page.mouse.move(rect.x + rect.width + 28, rect.y + 12, { steps: 5 });
  await page.mouse.up();
  expect((await cell.boundingBox())!.width).toBeGreaterThan(rect.width + 15);
  const grip = editor.getByLabel("Mover tabla").first();
  const order = () => grip.evaluate(el => Array.from(el.parentElement!.parentElement!.children).indexOf(el.parentElement!));
  const before = await order();
  const target = await grip.evaluate(el => el.parentElement!.previousElementSibling!.getBoundingClientRect().top);
  const box = (await grip.boundingBox())!;
  await page.mouse.move(box.x + 10, box.y + 10);
  await page.mouse.down();
  await page.mouse.move(box.x + 15, target + 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(order).toBe(before - 1);
  await expect(editor.locator("table")).toHaveCount(count);
  await page.getByLabel("Vista previa de lector").click();
  await expect(page.locator(".rich-guide-table col").first()).toHaveAttribute("style", /width/);
});

test("borra la imagen con el teclado y guarda la guía sin la referencia", async ({ page }) => {
  const src = "/api/guide-images/7927c987-fd60-427b-826e-2ff05571b91e";
  await page.route("**/api/guide-images/*", route => route.fulfill({
    body: '<svg xmlns="http://www.w3.org/2000/svg" width="150" height="100"></svg>', contentType: "image/svg+xml",
  }));
  await openEditor(page, src);
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  for (const key of ["Delete", "Backspace"]) {
    await page.locator(".tiptap img").first().click();
    await page.keyboard.press(key);
    await expect(page.locator(".tiptap img")).toHaveCount(0);
    await page.keyboard.press("Control+z");
    await expect(page.locator(".tiptap img")).toHaveCount(1);
  }
  await page.locator(".tiptap img").first().click();
  await page.keyboard.press("Delete");
  await expect(page.locator(".tiptap img")).toHaveCount(0);
  const saved = page.waitForRequest(r => r.method() === "PATCH" && r.url().includes("/api/editor/content/"));
  await page.getByLabel("Guardar guía", { exact: true }).click();
  expect(JSON.stringify((await saved).postDataJSON().content.document)).not.toContain(src);
});

async function insertLocalImage(page: Page) {
  await openEditor(page);
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await expect(page.locator(".guide-editor-heading").getByRole("button", { name: "Editar", exact: true, pressed: true })).toBeVisible();
  const src = "/api/guide-images/7927c987-fd60-427b-826e-2ff05571b91e";
  const buffer = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  await page.route("**/api/guide-images", (route) => {
    expect(route.request().postDataBuffer()).toEqual(buffer);
    return route.fulfill({ status: 201, json: { src, width: 1200, height: 900 } });
  });
  await page.route("**/api/guide-images/*", (route) => route.fulfill({ body: buffer, contentType: "image/png" }));
  await page.route("**/api/editor/figure-sources?*", route => route.fulfill({
    json: { sources: ["Atlas de anatomía"] },
  }));
  await page.getByLabel("Insertar imagen", { exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Insertar imagen" });
  await dialog.locator("input[type=file]").setInputFiles({ name: "figura.png", mimeType: "image/png", buffer });
  await dialog.getByLabel("Descripción alternativa").fill("Vértebra cervical");
  await expect(dialog.locator("datalist option")).toHaveAttribute("value", "Atlas de anatomía");
  await dialog.getByLabel("Fuente", { exact: true }).fill("Atlas cervical");
  await dialog.getByRole("button", { name: "Insertar", exact: true }).click();
  await expect(page.locator(".tiptap img").first()).toHaveAttribute("src", src);
  return src;
}

test("borra la imagen subida antes de guardar", async ({ page }) => {
  const src = await insertLocalImage(page);
  await page.locator(".tiptap img").first().click();
  await page.keyboard.press("Delete");
  await expect(page.locator(".tiptap img")).toHaveCount(0);
  await page.keyboard.insertText("Texto de prueba");
  const removed = page.waitForRequest(r => r.method() === "DELETE" && r.url().endsWith(src));
  await page.getByLabel("Guardar guía", { exact: true }).click();
  await removed;
});

test("inserta una imagen local y conserva su descripción en el lector", async ({ page }) => {
  const src = await insertLocalImage(page);
  await page.getByLabel("Vista previa de lector").click();
  await expect(page.locator(".figure-source")).toHaveText("Atlas cervical");
  const img = page.locator(".rich-guide-image[alt='Vértebra cervical']");
  await expect(img).toHaveAttribute("src", src);
  await expect(img).toHaveAttribute("srcset", /800w/);
  await expect(img).toHaveAttribute("height", "900");
  await page.getByLabel("Volver al editor", { exact: true }).first().click();
  const save = page.waitForRequest((request) => request.method() === "PATCH" && request.url().includes("/api/editor/content/"));
  await page.getByLabel("Guardar guía", { exact: true }).click();
  expect((await save).postDataJSON().content.document.content).toContainEqual({
    type: "image", attrs: { src, figure: 1, figureId: expect.any(String), source: "Atlas cervical", alt: "Vértebra cervical", width: 1200, height: 900 },
  });
});

test("pegar y soltar imágenes permite cancelar sin modificar la guía", async ({ page }) => {
  await openEditor(page);
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await expect(page.locator(".guide-editor-heading").getByRole("button", { name: "Editar", exact: true, pressed: true })).toBeVisible();
  const editor = page.locator(".guide-editor-canvas .tiptap");
  for (const type of ["paste", "drop"]) {
    await editor.evaluate((element, type) => {
      const data = new DataTransfer();
      data.items.add(new File(["test"], "test.png", { type: "image/png" }));
      const options = { bubbles: true, cancelable: true };
      element.dispatchEvent(type === "paste"
        ? new ClipboardEvent(type, { ...options, clipboardData: data })
        : new DragEvent(type, { ...options, dataTransfer: data }));
    }, type);
    await page.getByRole("dialog", { name: "Insertar imagen" }).getByText("Cancelar").click();
    await expect(editor.locator("img")).toHaveCount(0);
  }
});

test("ordena por título y abre el contenido desde las acciones rápidas", async ({ page, isMobile }) => {
  await page.goto(fixture);
  const guide = JSON.parse(await page.locator("#mock-data").textContent() || "");
  await page.route(`**/api/editor/content/${guide.id}`, (route) => route.fulfill({ json: guide }));
  const sort = page.getByLabel("Ordenar por título");
  await sort.selectOption("asc");
  await expect(page.locator(".studio-item strong").first()).toHaveText("Ciclo cardíaco");
  await sort.selectOption("desc");
  await expect(page.locator(".studio-item strong").first()).toHaveText("Ventilación alveolar");
  const row = page.locator(".studio-publication-row").filter({ hasText: guide.title });
  const actions = row.locator(".studio-quick-buttons");
  if (isMobile) {
    await row.getByLabel(`Acciones de ${guide.title}`).click();
  } else {
    await expect(actions).toHaveCSS("opacity", "0");
    await row.hover();
  }
  await expect(actions).toHaveCSS("opacity", "1");
  await row.getByLabel(`Editar contenido de ${guide.title}`).click();
  await expect(page.locator(".guide-editor-workspace")).toBeVisible();
});

test("confirma el archivo y la eliminación desde la lista", async ({ page, isMobile }) => {
  await page.goto(fixture);
  const guide = JSON.parse(await page.locator("#mock-data").textContent() || "");
  const title = "Ciclo cardíaco";
  const row = page.locator(".studio-publication-row").filter({ hasText: title });
  const showActions = async () => {
    if (isMobile) {
      const toggle = row.getByLabel(`Acciones de ${title}`);
      if (await toggle.getAttribute("aria-expanded") !== "true") await toggle.click();
    } else await row.hover();
  };
  const calls: string[] = [];
  await page.route("**/api/editor/content/**", (route) => {
    const request = route.request();
    const id = new URL(request.url()).pathname.split("/")[4];
    calls.push(request.method());
    return route.fulfill({ json: request.method() === "DELETE" ? { id } : { ...guide, id, title, status: "archived" } });
  });
  await showActions();
  await row.getByLabel(`Archivar ${title}`).click();
  await page.getByRole("button", { name: "Cancelar" }).click();
  expect(calls).toEqual([]);
  await showActions();
  await row.getByLabel(`Archivar ${title}`).click();
  await page.getByRole("dialog").getByRole("button", { name: "Archivar", exact: true }).click();
  await expect(row).toContainText("Archivado");
  await expect(page.locator(".studio-workspace")).toHaveClass(/is-list/);
  await showActions();
  page.once("dialog", (dialog) => dialog.dismiss());
  await row.getByLabel(`Eliminar guía ${title}`).click();
  expect(calls).toEqual(["POST"]);
  await showActions();
  page.once("dialog", (dialog) => dialog.accept());
  await row.getByLabel(`Eliminar guía ${title}`).click();
  await expect(row).toHaveCount(0);
  expect(calls).toEqual(["POST", "DELETE"]);
});

test("oculta los textos del panel y despliega los temas en lista sin cambiar la selección", async ({ page, isMobile }) => {
  await page.goto(fixture);
  const guide = JSON.parse(await page.locator("#mock-data").textContent() || "");
  guide.content.regions = ["Cabeza", "Miembro superior", "Pelvis y periné", "Miembro inferior", "Tórax"];
  await page.route(`**/api/editor/content/${guide.id}`, (route) => route.fulfill({ json: guide }));
  await page.locator(".studio-item").filter({ hasText: guide.title }).click();
  if (isMobile) await page.getByLabel("Expandir publicaciones").click();
  await expect(page.locator(".studio-columns")).toBeVisible();
  await expect(page.locator(".studio-column > span:visible")).toHaveCount(0);
  const grid = page.getByRole("group", { name: "Seleccionar tema" });
  const topics = grid.locator("[data-topic-drag-preview]");
  await expect(topics).toHaveCount(5);
  const columns = await grid.evaluate((element) => getComputedStyle(element).gridTemplateColumns.split(" ").length);
  expect(columns).toBe(1);
  const head = grid.getByRole("button", { name: "Cabeza", exact: true });
  await head.click();
  await expect(head).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByLabel("Elementos de Cabeza")).toBeVisible();
  const choice = grid.getByRole("checkbox", { name: "Seleccionar tema Cabeza" });
  await expect(choice).toBeChecked();
  await choice.uncheck();
  await expect(choice).not.toBeChecked();
  await page.getByLabel("Buscar tema", { exact: true }).fill("miembro");
  await expect(topics).toHaveCount(2);
});

test("arrastra temas y guías, guarda y respeta el orden en Guías", async ({ page, isMobile }) => {
  async function drag(from: string, to: string) {
    const source = page.getByLabel(from);
    const target = page.getByLabel(to);
    if (!isMobile) return source.dragTo(target);
    await source.scrollIntoViewIfNeeded();
    await target.scrollIntoViewIfNeeded();
    const start = await source.boundingBox();
    const end = await target.boundingBox();
    if (!start || !end) throw new Error("No se encontraron los controles para mover");
    const session = await page.context().newCDPSession(page);
    await session.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: start.x + 10, y: start.y + 10 }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: end.x + 10, y: end.y + 10 }] });
    await session.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await session.detach();
  }
  let topicOrder: string[] = [];
  let topics: { topic: string; contentIds: string[] }[] = [];
  await page.route("**/api/content-order?*", (route) => route.fulfill({ json: { topicOrder, topics } }));
  await page.route("**/api/editor/topic-list-order", (route) => {
    const order = route.request().postDataJSON();
    topicOrder = order.topics;
    return route.fulfill({ json: { order } });
  });
  await page.route("**/api/editor/content-order", (route) => {
    const order = route.request().postDataJSON();
    topics = [order];
    return route.fulfill({ json: { order } });
  });
  await page.goto(fixture + "?ordering=editor");
  const guide = JSON.parse(await page.locator("#mock-data").textContent() || "");
  await page.route(`**/api/editor/content/${guide.id}`, (route) => route.fulfill({ json: { ...guide, status: "archived" } }));
  await expect(page.locator(".app-shell")).toHaveClass(/sidebar-collapsed/);
  await page.locator(".studio-item").filter({ hasText: guide.title }).click();
  await expect(page.locator(".studio-editor-title-block")).toContainText("Archivado");
  const restore = page.getByRole("button", { name: "Desarchivar" });
  await expect(restore).toHaveCSS("background-image", "none");
  await expect(restore).toHaveText("");
  await expect(restore.locator("svg")).toBeVisible();
  await drag("Mover tema Tórax", "Mover tema Cabeza");
  const labels = page.locator("[data-topic-drag-preview] button[aria-expanded] span");
  await expect(labels).toHaveText(["Tórax", "Cabeza", "Columna"]);
  await page.getByRole("button", { name: "Tórax", exact: true }).click();
  await drag("Mover Ventilación alveolar", "Mover Ciclo cardíaco");
  const titles = ["Ventilación alveolar", "Ciclo cardíaco", "Potenciales de acción"];
  await expect(page.locator("[data-topic-item-drag-preview] strong")).toHaveText(titles);
  await page.getByRole("button", { name: "Guardar orden" }).click();
  await expect(page.getByText("Orden guardado")).toBeVisible();
  expect(topicOrder).toEqual(["Tórax", "Cabeza", "Columna"]);
  expect(topics[0]?.contentIds).toHaveLength(3);
  await page.goto(fixture + "?ordering=student&asignatura=anatomia");
  await expect(page.locator("nav[aria-label='Temario de guías'] ul ul button strong")).toHaveText(topicOrder);
  await page.getByRole("button", { name: "Tórax", exact: true }).click();
  await expect(page.locator("nav[aria-label='Temario de guías'] a span")).toHaveText(titles);
});

test("edita anotaciones y abre la figura citada dentro del carrusel", async ({ page, isMobile }) => {
  test.setTimeout(135000);
  page.setDefaultTimeout(12000);
  await page.goto(fixture);
  await page.addStyleTag({ content: "nextjs-portal { display:none }" });
  const guide = JSON.parse(await page.locator("#mock-data").textContent() || "");
  const base = "/api/guide-images/7927c987-fd60-427b-826e-2ff05571b91e";
  const edited = "/api/guide-images/7927c987-fd60-427b-826e-2ff05571b91f";
  const photo = (figure: number) => ({ type: "image", attrs: { src: base, figure,
    title: figure === 1 ? "Frontal" : "Occipital", caption: "Anatomía " + figure, alt: "Cráneo", width: 600, height: 400 } });
  guide.content.document = { type: "doc", content: [
    { type: "paragraph", content: [{ type: "text", text: "Ver figura 2 y Figura 1." }] },
    photo(1), photo(2), { type: "paragraph", content: [{ type: "text", text: "Fin" }] },
  ] };
  await page.route("**/api/editor/content-index?*", route => route.fulfill({
    json: { items: [guide], index: { nextCursor: null, totalItems: 1, totalPublications: 1 } },
  }));
  await page.route("**/api/editor/content/" + guide.id, route => route.fulfill({ json: guide }));
  const data = await page.evaluate(() => {
    const canvas = document.createElement("canvas");
    canvas.width = 600; canvas.height = 400;
    const ctx = canvas.getContext("2d")!;
    ctx.fillStyle = "#cedbe1"; ctx.fillRect(0, 0, 600, 400);
    return canvas.toDataURL().split(",")[1]!;
  });
  let scene: unknown = null;
  let uploads = 0;
  await page.route("**/api/guide-images/*", route => route.fulfill({ body: Buffer.from(data, "base64"), contentType: "image/png" }));
  await page.route("**/api/guide-images/*/composition", route => route.fulfill({ json: { base, scene } }));
  await page.route("**/api/guide-images", async route => {
    uploads++;
    const body = route.request().postDataJSON();
    scene = body.scene;
    if (uploads === 1) {
      const dimensions = await page.evaluate(async src => {
        const img = new Image();
        img.src = src;
        await img.decode();
        return [img.naturalWidth, img.naturalHeight];
      }, body.image);
      expect(dimensions).toEqual([2400, 1800]);
    }
    expect(body.image).toMatch(/^data:image\/webp/);
    await route.fulfill({ status: 201, json: { src: edited, width: 600, height: 400 } });
  });
  await page.getByLabel("Filtrar por materia").selectOption({ label: "Anatomía" });
  await page.locator(".studio-item").click();
  await page.getByRole("button", { name: "Editar", exact: true }).click();
  await expect(page.locator(".guide-editor-heading").getByRole("button", { name: "Editar", exact: true, pressed: true })).toBeVisible();
  await page.addStyleTag({ content: ".figure-drag img { max-height:160px }" });
  const photos = page.locator(".tiptap .figure-drag");
  await expect(photos).toHaveCount(2);
  await page.locator(".tiptap p").first().evaluate(node => {
    node.closest<HTMLElement>("[contenteditable]")?.focus();
    const range = document.createRange();
    range.setStart(node.firstChild!, 0);
    range.setEnd(node.firstChild!, 3);
    window.getSelection()?.removeAllRanges();
    window.getSelection()?.addRange(range);
  });
  await page.getByLabel("Enlazar con figura").click();
  await expect(page.locator(".figure-picker img")).toHaveCount(2);
  await page.locator(".figure-picker").getByText(/Occipital/).click();
  await expect(page.locator(".tiptap .figure-ref")).toHaveText("Ver");
  await photos.last().click();
  if (isMobile) await page.getByRole("button", { name: "Agrupar", exact: true }).click();
  else {
    await photos.last().dragTo(photos.first(), { targetPosition: { x: 15, y: 75 } });
    await expect(photos.first()).toContainText("Figura 1: Occipital");
  }
  await expect(photos.first()).toContainText("Carrusel");
  await expect(page.locator(".figure-drag:visible")).toHaveCount(1);
  const navigate = async (root: import("@playwright/test").Locator, next: boolean) => {
    const arrow = root.getByLabel(next ? "Imagen siguiente" : "Imagen anterior");
    if (!isMobile) {
      await arrow.click();
      return;
    }
    await expect(arrow).toBeHidden();
    const target = root.locator(".figure-track, .figure-drag").first();
    await target.scrollIntoViewIfNeeded();
    const box = (await target.boundingBox())!;
    const client = await page.context().newCDPSession(page);
    for (let i = 0; i <= 6; i++) {
      await client.send("Input.dispatchTouchEvent", { type: i ? "touchMove" : "touchStart",
        touchPoints: [{ x: box.x + box.width * (.5 + (next ? 1 : -1) * (.24 - i * .08)), y: box.y + box.height * .5 }] });
    }
    if (await target.locator("[data-swipe-track]").count()) {
      await expect(target.locator(".figure-neighbor")).toHaveCount(1);
      await expect.poll(() => target.locator("[data-swipe-track]").evaluate(el =>
        Math.abs(parseFloat(getComputedStyle(el).translate)))).toBeGreaterThan(32);
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await client.detach();
  };
  const slides = page.locator(".figure-node:visible");
  await navigate(slides, true);
  if (!isMobile) await navigate(slides, false);
  await expect(photos.first()).toBeVisible();
  expect(uploads).toBe(0);
  await photos.first().click();
  await page.locator(".figure-actions").getByText("Editar", { exact: true }).click();
  const modal = page.getByRole("dialog", { name: "Editar imagen" });
  const button = (name: string) => modal.getByRole("button", { name, exact: true });
  await expect(button("Texto")).toBeEnabled();
  const surface = modal.locator(".upper-canvas");
  const initialBox = (await surface.boundingBox())!;
  expect(initialBox.width / initialBox.height).toBeCloseTo(4/3, 2);
  await surface.click({ position: { x: initialBox.width / 2, y: initialBox.height / 2 } });
  await expect(button("Bloquear imagen")).toBeVisible();
  const drag = async (x: number, y: number, endX: number, endY: number) => {
    const box = (await modal.locator(".upper-canvas").boundingBox())!;
    if (isMobile) {
      const client = await page.context().newCDPSession(page);
      for (let i = 0; i <= 8; i++) {
        await client.send("Input.dispatchTouchEvent", { type: i ? "touchMove" : "touchStart",
          touchPoints: [{ x: box.x + box.width * (x + (endX - x) * i / 8), y: box.y + box.height * (y + (endY - y) * i / 8) }] });
      }
      await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      await client.detach();
      return;
    }
    await page.mouse.move(box.x + box.width * x, box.y + box.height * y);
    await page.mouse.down();
    await page.mouse.move(box.x + box.width * endX, box.y + box.height * endY, { steps: 8 });
    await page.mouse.up();
  };
  const pixel = (layer: string, x: number, y: number) => modal.locator(layer).evaluate((el, [x,y]) => {
    const c = el as HTMLCanvasElement;
    return [...c.getContext("2d")!.getImageData(x! * c.width, y! * c.height, 1, 1).data];
  }, [x,y]);
  await drag(.5, .118 + 28 / initialBox.height, .65, .154);
  await expect.poll(() => pixel(".lower-canvas", .87, .17)).toEqual([255,255,255,255]);
  await expect.poll(() => pixel(".lower-canvas", .83, .754)).toEqual([206,219,225,255]);
  await button("Recortar").click();
  await drag(.872, .787, .76, .7);
  await button("Aplicar recorte").click();
  await expect.poll(() => pixel(".lower-canvas", .83, .754)).toEqual([255,255,255,255]);
  await expect.poll(() => pixel(".lower-canvas", .5, .5)).toEqual([206,219,225,255]);
  await modal.getByText("Restablecer", { exact: true }).click();
  await drag(.93, .882, .78, .75);
  await expect.poll(() => pixel(".lower-canvas", .88, .83)).toEqual([255,255,255,255]);
  await modal.getByText("Restablecer", { exact: true }).click();
  if (!isMobile) {
    await page.keyboard.down("Shift");
    await drag(.5, .118 + 28 / initialBox.height, .72, .32);
    await page.keyboard.up("Shift");
    await expect.poll(() => pixel(".lower-canvas", .16, .5)).toEqual([255,255,255,255]);
    await modal.getByText("Restablecer", { exact: true }).click();
  }
  await button("Texto").click();
  await page.keyboard.type("Frontal");
  expect(await modal.evaluate(el => el.scrollHeight - el.clientHeight)).toBeLessThan(2);
  await button("Fondo").click();
  await button("Fondo #facc15").click();
  await button("Borde").click();
  await button("Borde #ffffff").click();
  await button("Negrita").click();
  await button("Alineación").click();
  await button("Centro").click();
  await button("Texto").click();
  await expect(button("Negrita")).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.type("Uno dos tres cuatro");
  await expect.poll(() => pixel(".lower-canvas", .44, .64)).not.toEqual([206,219,225,255]);
  await button("Seleccionar").click();
  await drag(.5, .57, .5, .57);
  await drag(.593, .57, .92, .57);
  await expect.poll(() => pixel(".lower-canvas", .44, .64)).toEqual([206,219,225,255]);
  await button("Eliminar elemento").click();
  await button("Flecha").click();
  if (!isMobile) await page.keyboard.down("Shift");
  await drag(.2, .25, .75, isMobile ? .25 : .29);
  if (!isMobile) await page.keyboard.up("Shift");
  await drag(.75, .25, .8, .5);
  await modal.getByLabel("Grosor").fill("5");
  await expect(modal.getByLabel("Grosor")).toBeFocused();
  await button("Color").click();
  await button("Color #175cca").click();
  await button("Extremos rectos").click();
  await button("Curva").click();
  await drag(.2, .82, .8, .82);
  await drag(.4, .62, .35, .42);
  await button("Óvalo").click();
  await drag(.1, .12, .3, .2);
  await button("Deshacer").click();
  await button("Rehacer").click();
  if (!isMobile) {
    await button("Rectángulo").click();
    await page.keyboard.down("Shift");
    await drag(.65, .1, .85, .2);
    await page.keyboard.up("Shift");
    await button("Relleno").click();
    await button("Relleno #175cca").click();
    await button("Eliminar elemento").click();
  }
  await button("Seleccionar").click();
  await drag(.38, .65, .48, .7);
  await button("Centrar imagen").click();
  await button("Bloquear imagen").click();
  await expect(button("Recortar")).toBeDisabled();
  await button("Desbloquear imagen").click();
  await button("Seleccionar").click();
  if (isMobile) await drag(.02, .02, .93, .92);
  else {
    const { x, y, width, height } = (await surface.boundingBox())!;
    await page.mouse.move(x + width * .02, y + height * .02);
    await page.mouse.down();
    await page.mouse.move(x + width * .93, y + height * .92, { steps: 6 });
    const inside = await pixel(".upper-canvas", .2, .16);
    const outside = await pixel(".upper-canvas", .4, .16);
    expect(inside[3]!).toBeGreaterThan(outside[3]!);
    await page.mouse.up();
  }
  await expect(button("Eliminar selección")).toBeVisible();
  await button("Seleccionar").click();
  if (!isMobile) {
    await modal.locator(".upper-canvas").hover();
    await page.keyboard.down("Control");
    await page.mouse.wheel(0, -120);
    await page.keyboard.up("Control");
    await expect(modal.getByTitle("Ajustar vista")).not.toHaveText("100%");
    await modal.getByTitle("Ajustar vista").click();
  }
  await button("Línea").click();
  await drag(.5, .5, .2, .25);
  await button("Deshacer").click();
  await button("Rehacer").click();
  await button("Recortar").click();
  await drag(.07, .118, .156, .194);
  await drag(.93, .882, .844, .806);
  await button("Aplicar recorte").click();
  await expect(surface).toHaveCSS("width", initialBox.width + "px");
  await button("Bloquear imagen").click();
  await button("Guardar").click();
  await expect(modal).toHaveCount(0);
  expect(uploads).toBe(1);
  const { objects } = scene as { objects: { path: [string, ...number[]][] }[] };
  const arrow = objects[1]!.path;
  const curve = objects[2]!.path;
  const near = (n: number) => expect.closeTo(n, -1);
  expect(arrow[0]).toEqual(["M", near(240), near(225)]);
  expect(arrow[1]).toEqual(["L", near(960), near(450)]);
  expect(arrow[3]).toEqual(arrow[1]);
  expect(curve[1]).toEqual(["C", near(420), near(378), near(720), near(558), near(960), near(738)]);
  expect(scene).toMatchObject({ version: 2, image: { locked: true, angle: 0, scale: 1.72, x: near(0), y: near(0) }, crop: { width: near(480), height: near(320) },
    anchors: [{ line: 4, end: 0, target: 0, point: 0 }, { line: 4, end: 1, target: 1, point: 0 }],
    objects: [{ type: "Textbox", text: "Frontal", fill: "#000000", stroke: "#ffffff", strokeWidth: 3, backgroundColor: "#facc15" }, { type: "Path", strokeWidth: 5 }, { type: "Path", strokeWidth: 5, stroke: "#175cca", strokeLineCap: "butt" }, { type: "Ellipse", rx: near(120), ry: near(36) }, { type: "Path" }] });
  await photos.first().click();
  await page.locator(".figure-actions").getByText("Editar", { exact: true }).click();
  await expect(button("Texto")).toBeEnabled();
  await expect(button("Desbloquear imagen")).toBeVisible();
  await drag(.55, .51, .65, .66);
  await expect(button("Negrita")).toBeVisible();
  await button("Guardar").click();
  await expect(modal).toHaveCount(0);
  const updated = scene as { objects: { left: number; top: number; path: [string, ...number[]][] }[] };
  const moved = updated.objects[0]!;
  expect(moved.left).toBeGreaterThan(680);
  expect(updated.objects[4]!.path[0]).toEqual(["M", near(moved.left), near(moved.top)]);
  expect(updated.objects[4]!.path[1]).toEqual(["L", near(240), near(225)]);

  // Isolate the linked text and connector from the overlapping curve.
  const editorErrors: string[] = [];
  page.on("pageerror", error => editorErrors.push(error.message));
  const links = [{ line: 2, end: 0, target: 0, point: 0 }, { line: 2, end: 1, target: 1, point: 0 }];
  scene = { ...updated, objects: [moved, updated.objects[1], updated.objects[4]], anchors: links };
  const reopen = async () => {
    await photos.first().click();
    await page.locator(".figure-actions").getByText("Editar", { exact: true }).click();
    await expect(button("Texto")).toBeEnabled();
  };
  await reopen();
  await drag(.77, .81, .48, .56);
  await button("Agrupar").click();
  await button("Color").click();
  await button("Color #16a34a").click();
  await modal.getByLabel("Grosor").fill("7");
  await button("Guardar").click();
  await expect(modal).toHaveCount(0);
  expect(scene).toMatchObject({ groups: [[0, 2]], anchors: links,
    objects: [{ fill: "#16a34a" }, { strokeWidth: 5 }, { stroke: "#16a34a", strokeWidth: 7 }] });
  await reopen();
  const tx = moved.left / 1200, ty = moved.top / 900;
  await drag(tx, ty, tx + .1, ty + .1);
  await expect(button("Desagrupar")).toBeVisible();
  await drag(tx + .1, ty + .1, tx + .1, ty + .1);
  await expect(button("Negrita")).toBeVisible();
  await button("Seleccionar").click();
  await drag(tx + .1, ty + .1, tx + .1, ty + .1);
  await expect(button("Desagrupar")).toBeVisible();
  await button("Duplicar selección").click();
  await button("Desagrupar").click();
  await expect(button("Agrupar")).toBeVisible();
  await button("Deshacer").click();
  await button("Guardar").click();
  await expect(modal).toHaveCount(0);
  expect(scene).toMatchObject({ groups: [[0, 2], [3, 4]], anchors: [...links,
    { line: 4, end: 0, target: 3, point: 0 }, { line: 4, end: 1, target: 1, point: 0 }] });
  expect(editorErrors).toEqual([]);
  const result = (scene as typeof updated).objects;
  expect(result[0]!.left).toBeGreaterThan(moved.left + 30);
  expect(result[3]!.left).toBeGreaterThan(result[0]!.left);
  for (const [text, line] of [[0, 2], [3, 4]] as const) {
    expect(result[line]!.path[0]).toEqual(["M", near(result[text]!.left), near(result[text]!.top)]);
    expect(result[line]!.path[1]).toEqual(["L", near(240), near(225)]);
  }
  await photos.first().click();
  await page.locator(".figure-actions").getByText("Texto", { exact: true }).click();
  await page.getByLabel("Pie de foto", { exact: true }).fill("Fuente propia");
  await expect(photos.first()).toContainText("Fuente propia");
  await page.getByLabel("Fuente", { exact: true }).fill("Atlas del cráneo");
  await page.getByLabel("Insertar imagen", { exact: true }).click();
  const upload = page.getByRole("dialog", { name: "Insertar imagen" });
  await expect(upload.locator('option[value="Atlas del cráneo"]')).toHaveCount(1);
  await upload.getByText("Cancelar").click();
  await page.getByLabel("Vista previa de lector").click();
  const strip = page.locator(".guide-figure");
  await expect(strip).toHaveCount(1);
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await navigate(strip, true);
  await expect(strip.locator("figcaption")).toContainText("Figura 2");
  await expect(strip.locator(".figure-track img")).toHaveCSS("animation-name", isMobile ? "none" : "figure-slide");
  await expect(strip.locator(".figure-dots i").first()).toHaveCSS("transition-property", /clip-path/);
  await expect(strip.locator("figcaption")).toContainText("Figura 2");
  await expect(page.locator(".figure-viewer")).toHaveCount(0);
  await navigate(strip, false);
  await expect(strip.locator("figcaption")).toContainText("Figura 1");
  await expect(page.locator(".figure-ref:visible")).toHaveText("Ver");
  await page.getByRole("button", { name: "Ver", exact: true }).click();
  const viewer = page.getByRole("dialog", { name: "Ver figura" });
  await expect(viewer.locator("figcaption")).toContainText(isMobile ? "Figura 2: Occipital" : "Figura 1: Occipital");
  await expect(viewer.locator("figcaption")).toContainText(isMobile ? "Anatomía 2" : "Fuente propia");
  await expect(viewer.getByLabel("Aumentar zoom")).toHaveCount(0);
  if (isMobile) {
    const frame = viewer.locator(".figure-track");
    await expect.poll(() => frame.evaluate(el => el.clientHeight / el.clientWidth)).toBeCloseTo(2/3, 2);
  }
  await expect(viewer.locator(".figure-dots i")).toHaveCount(2);
  await navigate(viewer, !isMobile);
  await expect(viewer.locator(".figure-neighbor")).toHaveCount(0);
  await expect(viewer.locator(".figure-track img")).toHaveCSS("animation-name", isMobile ? "none" : "figure-slide");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await expect(viewer.locator(".figure-track img")).toHaveCSS("animation-name", "none");
  await expect(viewer.locator("figcaption")).toContainText(isMobile ? "Figura 1: Frontal" : "Figura 2: Frontal");
  await page.keyboard.press("Escape");
  await expect(viewer).toHaveCount(0);
});

test("muestra el desglose del almacenamiento y distingue las imágenes base", async ({ page }) => {
  await page.route("**/api/guide-images/storage", route => route.fulfill({ json: {
    images: [
      { src: "/a", guides: ["Anatomía"], full: 880, small: 100, bytes: 1024, derivatives: 0, duplicateOf: null },
      { src: "/b", guides: [], full: 880, small: 100, bytes: 1024, derivatives: 1, duplicateOf: "/a" },
    ], incomplete: 0, missing: 0,
  } }));
  await page.goto(fixture);
  await page.getByLabel("Almacenamiento de imágenes").click();
  const panel = page.getByRole("dialog", { name: "Imágenes de guías" });
  await expect(panel.locator("strong")).toHaveText("2 KiB");
  await expect(panel.getByText("Sin referencia actual (0)")).toHaveCount(1);
  await panel.getByLabel("Filtrar imágenes").selectOption("copies");
  await expect(panel.getByText(/1 KiB · Imagen base/)).toBeVisible();
  await expect(panel.getByText(/1 KiB · Anatomía/)).toHaveCount(0);
});

test("edita una guía publicada sin confirmación ni panel intermedio", async ({ page, isMobile }) => {
  await page.goto(fixture);
  const guide = JSON.parse(await page.locator("#mock-data").textContent() || "");
  const dialogs: string[] = [];
  page.on("dialog", async dialog => { dialogs.push(dialog.message()); await dialog.dismiss(); });
  const path = `**/api/editor/content/${guide.id}`;
  await page.route(path, route => route.fulfill({ json: { ...guide, status: "published" } }));
  let release!: () => void;
  const waiting = new Promise<void>(resolve => { release = resolve; });
  await page.route(path + "/transition", async route => {
    expect(route.request().postDataJSON()).toEqual({ status: "archived" });
    await waiting;
    await route.fulfill({ json: { ...guide, status: "archived" } });
  });
  const row = page.locator(".studio-publication-row").filter({ hasText: guide.title });
  if (isMobile) await row.getByLabel(`Acciones de ${guide.title}`).click();
  else await row.hover();
  const transition = page.waitForRequest(req => req.url().endsWith("/transition"));
  await row.getByLabel(`Editar contenido de ${guide.title}`).click();
  await transition;
  await expect(row.getByRole("status", { name: "Abriendo editor" })).toBeVisible();
  await expect(page.locator(".studio-editor")).toHaveCount(0);
  release();
  await expect(page.locator(".guide-editor-heading").getByRole("button", { name: "Editar", exact: true, pressed: true })).toBeVisible();
  await expect(page.locator(".guide-editor-canvas .tiptap")).toHaveAttribute("contenteditable", "true");
  expect(dialogs).toEqual([]);
});


test("abre el término desde el icono flotante con el texto seleccionado", async ({ page }) => {
  await page.route("**/api/admin/interactive-terms?*", route => route.fulfill({ json: { items: [] } }));
  await openEditor(page);
  await page.locator(".tiptap").getByText("resistencia", { exact: true }).evaluate(node => {
    node.closest<HTMLElement>("[contenteditable]")?.focus();
    window.getSelection()?.selectAllChildren(node);
  });
  const term = page.locator(".guide-selection-toolbar").getByLabel("Término");
  await expect(term).toHaveText("");
  await term.click();
  await expect(page.getByRole("dialog", { name: "Crear o vincular término interactivo" })).toContainText("resistencia");
});
