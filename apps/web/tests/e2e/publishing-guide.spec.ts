import { expect, test, type Page } from "@playwright/test";

const fixture = "/visual-fixtures/publicar-local";

async function openEditor(page: Page) {
  await page.goto(fixture);
  const guide = JSON.parse(await page.locator("#mock-data").textContent() || "");
  await page.route("**/api/editor/content-index?*", (route) => route.fulfill({
    json: { items: [guide], index: { nextCursor: null, totalItems: 1, totalPublications: 1 } },
  }));
  await page.route(`**/api/editor/content/${guide.id}`, (route) => route.fulfill({ json: guide }));
  const response = page.waitForResponse((r) => new URL(r.url()).searchParams.get("subjectId") === guide.subjectIds[0]);
  await page.getByLabel("Filtrar por materia").selectOption({ label: "Anatomía" });
  await response;
  await expect(page.locator(".studio-item")).toHaveCount(1);
  await page.locator(".studio-item").click();
  await page.getByRole("button", { name: "Abrir editor de guía" }).click();
  await expect(page.locator(".guide-editor-workspace")).toBeVisible();
  await expect(page.locator(".app-sidebar")).toBeHidden();
  await expect(page.locator(".app-topbar")).toBeHidden();
}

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
  if (isMobile) await page.getByLabel("Abrir índice").click();
  const parent = page.getByRole("link", { name: /Organización general/ });
  await expect(parent).toHaveAttribute("aria-expanded", "false");
  await parent.press("Enter");
  if (isMobile) await page.getByLabel("Abrir índice").click();
  await expect(parent).toHaveAttribute("aria-expanded", "true");
  await expect(page.getByRole("link", { name: "Partes de la vértebra" })).toBeVisible();
  await expect(page.locator(".outline-node-row button")).toHaveCount(0);
  if (isMobile) await page.getByLabel("Abrir recursos de estudio").click();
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
  await page.getByLabel("Editar la guía", { exact: true }).click();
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
  await expect(page.locator(".app-topbar")).toBeVisible();
  if (isMobile) {
    await expect(page.locator(".published-reader-mobile-toolbar")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    return;
  }
  await expect(page.locator(".app-sidebar")).toBeVisible();
  await expect(page.locator(".app-shell")).toHaveClass(/sidebar-collapsed/);
  await page.locator(".menu-trigger").click();
  await expect(page.locator(".app-shell")).not.toHaveClass(/sidebar-collapsed/);
  await page.locator(".sidebar-menu-trigger").click();
  expect(await page.evaluate(() => localStorage.getItem("cediah:sidebar-collapsed"))).toBe("false");
  await page.locator(".published-rich-guide-outline-toggle").click();
  await page.locator(".published-rich-guide-support-toggle").click();
  await expect.poll(() => page.locator(".published-rich-guide-article").evaluate((el) => {
    const sheet = el.getBoundingClientRect();
    const layout = el.parentElement!.getBoundingClientRect();
    return Math.round(sheet.width) === 794 && Math.abs(sheet.x + sheet.width / 2 - layout.x - layout.width / 2) < 1;
  })).toBe(true);
});

for (const view of ["editor", "lector"] as const) {
  test(`el índice del ${view} sigue los saltos y el desplazamiento manual`, async ({ page, isMobile }) => {
    const editing = view === "editor";
    if (editing) {
      await openEditor(page);
      await page.getByLabel("Editar la guía", { exact: true }).click();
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
  await page.getByLabel("Editar la guía", { exact: true }).click();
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

test("inserta una imagen local y conserva su descripción en el lector", async ({ page }) => {
  await openEditor(page);
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.getByLabel("Editar la guía", { exact: true }).click();
  const src = "/api/guide-images/7927c987-fd60-427b-826e-2ff05571b91e";
  const buffer = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64");
  await page.route("**/api/guide-images", (route) => {
    expect(route.request().postDataBuffer()).toEqual(buffer);
    return route.fulfill({ status: 201, json: { src, width: 1200, height: 900 } });
  });
  await page.route("**/api/guide-images/*", (route) => route.fulfill({ body: buffer, contentType: "image/png" }));
  await page.getByLabel("Insertar imagen", { exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Insertar imagen" });
  await dialog.locator("input[type=file]").setInputFiles({ name: "figura.png", mimeType: "image/png", buffer });
  await dialog.getByLabel("Descripción alternativa").fill("Vértebra cervical");
  await dialog.getByRole("button", { name: "Insertar", exact: true }).click();
  await expect(page.locator(".tiptap img").first()).toHaveAttribute("src", src);
  await page.getByLabel("Vista previa de lector").click();
  const img = page.locator(".rich-guide-image[alt='Vértebra cervical']");
  await expect(img).toHaveAttribute("src", src);
  await expect(img).toHaveAttribute("srcset", /800w/);
  await expect(img).toHaveAttribute("height", "900");
  await page.getByLabel("Volver al editor", { exact: true }).first().click();
  const save = page.waitForRequest((request) => request.method() === "PATCH" && request.url().includes("/api/editor/content/"));
  await page.getByLabel("Guardar guía", { exact: true }).click();
  expect((await save).postDataJSON().content.document.content).toContainEqual({
    type: "image", attrs: { src, alt: "Vértebra cervical", width: 1200, height: 900 },
  });
});

test("pegar y soltar imágenes permite cancelar sin modificar la guía", async ({ page }) => {
  await openEditor(page);
  await page.addStyleTag({ content: "nextjs-portal { display: none }" });
  await page.getByLabel("Editar la guía", { exact: true }).click();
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
