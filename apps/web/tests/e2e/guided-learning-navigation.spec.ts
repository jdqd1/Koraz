import { expect, test, type Page } from "@playwright/test";
const api = "http://127.0.0.1:41035";
async function actor(page: Page, token: string) {
  await page.context().addCookies([{ name: "t035", value: token, domain: "127.0.0.1", path: "/" }]);
  await page.clock.setFixedTime(new Date("2026-10-04T12:00:00Z"));
}

test("F09 V1 and V2 show the active unit on the initial route screen", async ({ page }, info) => {
  if (info.project.name === "mobile") await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ reducedMotion: "reduce" });
  const viewport = page.viewportSize()!;
  const v2Actor = info.project.name === "mobile" ? "student-33" : "student-32";
  await actor(page, v2Actor);
  const ready = await (await page.request.get(`${api}/__test/ready`)).json();
  const enrollment = await page.request.post("/api/v2/guided-learning/enrollments", {
    data: { pathId: ready.fixtures.small.pathId },
    headers: { "idempotency-key": crypto.randomUUID() },
  });
  expect(enrollment.ok()).toBe(true);

  const measurements = [];
  for (const route of [
    { engine: "guided-v1", slug: "simulacion-f06", title: "Simulación de navegación F06", unit: "lectura", token: `f06-${info.project.name}`, fault: "progress", retry: "Reintentar progreso" },
    { engine: "guided-v2", slug: "t035-small", title: "Ruta T035 pequeña", unit: "unit", token: v2Actor, fault: "state", retry: "Reintentar estado" },
  ]) {
    await actor(page, route.token);
    await page.goto(`/aprendizaje/rutas/${route.slug}?leccion=${route.unit}`);
    const detail = page.locator(`article[data-engine-version="${route.engine}"]:visible`);
    const heading = page.getByRole("heading", { level: 1 });
    await expect(heading).toHaveCount(1);
    await expect(heading).toHaveText(route.title);
    await expect(detail.getByRole("region", { name: "Acción recomendada" })).toBeVisible();
    const progress = detail.getByRole("region", { name: "Tu progreso" });
    await expect(progress).toBeVisible();
    await expect(detail.getByRole("tab", { name: "Actividades" })).toHaveAttribute("aria-selected", "true");
    const unit = detail.locator(`#leccion-${route.unit}`);
    if (route.engine === "guided-v1") await expect(unit).toHaveAttribute("open", "");
    const summary = route.engine === "guided-v1" ? unit.locator(":scope > summary") : unit;
    await expect(summary).toBeFocused();
    await detail.locator("header img").evaluate(image => (image as HTMLImageElement).decode());
    await page.evaluate(async () => {
      await document.fonts.ready;
      window.scrollTo({ top: 0, behavior: "instant" });
      await new Promise(requestAnimationFrame);
    });
    const dimensions = await summary.evaluate(element => {
      const navigation = document.querySelector('nav[aria-label="Navegación móvil"]');
      return {
        unitHeadingBottom: Math.round(element.getBoundingClientRect().bottom + window.scrollY),
        usableBottom: navigation?.getClientRects().length
          ? Math.min(window.innerHeight, navigation.getBoundingClientRect().top)
          : window.innerHeight,
        horizontalOverflow: document.documentElement.scrollWidth - window.innerWidth,
      };
    });
    await page.screenshot({ path: info.outputPath(`f09-${route.engine}.png`), scale: "css" });
    const twoLineTitleUnitBottom = info.project.name === "mobile" ? await summary.evaluate(element => {
      const title = element.closest("article")!.querySelector("h1")!;
      const original = title.textContent;
      title.textContent = "Vascularización del abdomen";
      const range = document.createRange();
      range.selectNodeContents(title);
      const bottom = range.getClientRects().length === 2
        ? Math.round(element.getBoundingClientRect().bottom + window.scrollY)
        : null;
      title.textContent = original;
      return bottom;
    }) : undefined;

    if (route.engine === "guided-v2") {
      await expect(progress.getByRole("button")).toHaveCount(0);
      await expect(page.getByRole("dialog", { name: "Detalles del progreso", includeHidden: true })).toHaveCount(0);
      await expect(progress.getByRole("progressbar")).toBeVisible();
    }

    // Exercise wrapping independently of the short titles in the seeded routes.
    await page.setViewportSize({ width: 320, height: 720 });
    const wrapsLongHeading = await heading.evaluate(element => {
      element.textContent = "Reconocimiento de las letras y las relaciones entre los elementos de una secuencia de práctica";
      const range = document.createRange();
      range.selectNodeContents(element);
      const lines = [...range.getClientRects()];
      return lines.length > 1 && lines.every(line => line.left >= 0 && line.right <= window.innerWidth);
    });
    await page.setViewportSize(viewport);
    measurements.push({ engine: route.engine, ...dimensions, twoLineTitleUnitBottom, wrapsLongHeadingAt320: wrapsLongHeading });

    await page.context().addCookies([{ name: "f07_fault", value: route.fault, domain: "127.0.0.1", path: "/" }]);
    await page.reload();
    await expect(heading).toHaveText(route.title);
    await expect(detail.getByRole("link", { name: route.retry })).toBeVisible();
    await expect(progress).toHaveCount(0);
    await page.context().clearCookies({ name: "f07_fault" });
    await detail.getByRole("link", { name: route.retry }).click();
    await expect(progress).toBeVisible();
  }

  await info.attach("f09-route-layout.json", {
    body: JSON.stringify({ viewport, measurements }), contentType: "application/json",
  });
  for (const result of measurements) {
    expect.soft(result.unitHeadingBottom, result.engine).toBeLessThanOrEqual(result.usableBottom);
    if (info.project.name === "mobile") {
      expect.soft(result.twoLineTitleUnitBottom ?? Infinity, result.engine).toBeLessThanOrEqual(result.usableBottom);
    }
    expect.soft(result.horizontalOverflow, result.engine).toBeLessThanOrEqual(1);
    expect.soft(result.wrapsLongHeadingAt320, result.engine).toBe(true);
  }
});

test("F06 V1 retains unit, activity, guide section and resource tab without duplicating work", async ({ page }, info) => {
  await actor(page, `f06-${info.project.name}`);
  const slug = "simulacion-f06", route = `/aprendizaje/rutas/${slug}`;
  const origin = "/aprendizaje";
  const { activePath } = await (await page.request.get(api + "/v1/guided-learning/home")).json();
  const v2Home = await (await page.request.get(api + "/v2/guided-learning/home")).json();
  expect(activePath.pathHref).toBe(route);
  expect(v2Home.activePath).toBeNull();
  await page.goto("/dashboard");
  await expect(page.getByText(activePath.title, { exact: true }).first()).toBeVisible();
  await expect(page.getByRole("link", { name: "Ver ruta", exact: true }).first()).toHaveAttribute("href", route);
  const progress = page.getByRole("progressbar", { name: `Progreso de ${activePath.title}` });
  await expect(progress).toHaveAttribute("value", String(activePath.completedSteps));
  await expect(progress).toHaveAttribute("max", String(activePath.totalSteps));

  const detail = (await (await page.request.get(api + `/v1/guided-learning/paths/${slug}`)).json());
  const guide = detail.version.units[0].steps[0];
  const counts = async () => (await (await page.request.get(api + "/__test/counts")).json());
  const before = await counts();
  await page.goto(`${route}?leccion=lectura&returnTo=${encodeURIComponent(origin)}`);
  const activities = page.getByRole("tabpanel", { name: "Actividades", exact: true });
  await expect(activities.locator("#leccion-lectura")).toHaveAttribute("open", "");
  await expect(page.getByRole("tab", { name: "Actividades" })).toBeVisible();
  await expect(page.locator("table")).toHaveCount(0);
  await page.locator(`[id="actividad-${guide.id}"]`).getByRole("button", { name: /Lectura con seguimiento/ }).click();
  await expect(page).toHaveURL(/\/aprendizaje\/sesiones\//);
  const sessionUrl = page.url();
  await expect(page.getByRole("cell", { name: "Primera", exact: true })).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Letra", exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width + 1);
  await page.getByRole("button", { name: "Siguiente", exact: true }).click();
  await expect(page.getByText("La letra B sigue a A.", { exact: true })).toBeVisible();
  await expect.poll(async () => (await counts()).learning_attempts).toBe(before.learning_attempts + 1);
  await page.getByRole("link", { name: "Volver a la unidad", exact: true }).first().click();
  await expect(page).toHaveURL(new RegExp(`actividad=${guide.id}`));
  await expect(page.locator(`[id="actividad-${guide.id}"]`)).toBeFocused();
  await page.reload();
  await page.locator(`[id="actividad-${guide.id}"]`).getByRole("button", { name: /Lectura con seguimiento/ }).click();
  await expect(page).toHaveURL(sessionUrl);
  await expect(page.getByText("La letra B sigue a A.", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Terminé esta lectura" }).click();
  await expect(page.getByRole("heading", { name: "Actividad completada" })).toBeVisible();
  await page.getByRole("link", { name: "Volver a la unidad", exact: true }).first().click();
  const saved = await counts();
  await page.locator(`[id="actividad-${guide.id}"]`).getByRole("link", { name: "Consultar resultado", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Actividad completada" })).toBeVisible();
  expect(await counts()).toEqual(saved);
  await page.getByRole("link", { name: "Volver a la unidad", exact: true }).first().click();
  await page.getByRole("tab", { name: "Recursos" }).click();
  await expect(page).toHaveURL(/pestana=resources/);
  await page.reload();
  await expect(page.getByRole("tab", { name: "Recursos" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("link", { name: "Consultar Lectura con seguimiento" }).click();
  await expect(page.getByRole("cell", { name: "Primera", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Siguiente", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("region", { name: "Lectura de consulta" }).getByText("La letra B sigue a A.", { exact: true })).toBeVisible();
  await page.getByRole("link", { name: "Volver a los recursos de la unidad" }).click();
  await expect(page.getByRole("tab", { name: "Recursos" })).toHaveAttribute("aria-selected", "true");
  expect(await counts()).toEqual(saved);
  await page.screenshot({ path: info.outputPath("recursos-v1.png"), fullPage: true });
  await page.getByRole("tab", { name: "Recursos" }).focus(); await page.keyboard.press("ArrowLeft");
  await expect(page.getByRole("tab", { name: "Actividades" })).toHaveAttribute("aria-selected", "true");
  await page.goBack(); await expect(page.getByRole("tab", { name: "Recursos" })).toHaveAttribute("aria-selected", "true");
  await page.goForward(); await expect(page.getByRole("tab", { name: "Actividades" })).toHaveAttribute("aria-selected", "true");
  const viewport = page.viewportSize()!;
  const activitiesTab = page.getByRole("tab", { name: "Actividades" });
  for (const width of [320, 360, 390, 430, 1440]) {
    await page.setViewportSize({ width, height: viewport.height });
    await activitiesTab.evaluate(element => element.scrollIntoView({ block: "center", behavior: "instant" }));
    const geometry = await activitiesTab.evaluate(element => {
      const rect = element.getBoundingClientRect(), hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
      return { reachable: element.contains(hit), client: document.documentElement.clientWidth, scroll: document.documentElement.scrollWidth };
    });
    expect(geometry.reachable, `Actividades is reachable at ${width}px`).toBe(true);
    expect(geometry.scroll, `Route fits at ${width}px`).toBeLessThanOrEqual(geometry.client + 1);
  }
  await page.setViewportSize(viewport);
  const quiz = detail.version.units[0].steps[1], cards = detail.version.units[0].steps[2];
  await page.locator(`[id="actividad-${quiz.id}"]`).getByRole("button", { name: /Cuestionario con seguimiento/ }).click();
  await page.getByRole("radio", { name: "A", exact: true }).check();
  await page.getByRole("button", { name: "Enviar respuesta", exact: true }).click();
  await page.getByRole("button", { name: "Ver resultado", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Actividad completada" })).toBeVisible();
  await page.getByRole("link", { name: "Volver a la unidad", exact: true }).first().click();
  await page.locator(`[id="actividad-${cards.id}"]`).getByRole("button", { name: /Tarjetas con seguimiento/ }).click();
  await page.getByRole("button", { name: "Mostrar respuesta", exact: true }).click();
  await page.reload();
  await expect(page.getByRole("button", { name: "La recordé", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "La recordé", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Actividad completada" })).toBeVisible();
  await page.getByRole("link", { name: "Volver a la unidad", exact: true }).first().click();
  await page.goto(`${route}?leccion=removed&actividad=removed&returnTo=https%3A%2F%2Fevil.test`);
  await expect(page.getByRole("status").filter({ hasText: "El lugar que abriste cambió" })).toBeVisible();
  await expect(page.locator('a[href*="evil.test"]')).toHaveCount(0);
});

test("F06 catalog opens V2 detail and retains context through study and authorized resources", async ({ page }, info) => {
  const token = info.project.name === "mobile" ? "student-38" : "student-37";
  await actor(page, token);
  await page.goto("/aprendizaje/rutas/t035-small?leccion=unit&returnTo=%2Faprendizaje");
  await expect(page).toHaveURL(/leccion=unit/);
  await expect(page.locator("#leccion-unit")).toBeVisible();
  await page.getByRole("button", { name: "Comenzar", exact: true }).click();
  const row = page.locator("#actividad-study-1");
  await expect(row.getByRole("button", { name: "Abrir actividad", exact: true })).toBeVisible();
  await page.route("**/api/v2/guided-learning/attempts/*/image?*", route => route.fulfill({ status: 503, contentType: "application/json", body: '{"error":"fixture_unavailable"}' }));
  await row.getByRole("button", { name: "Abrir actividad", exact: true }).click();
  await expect(page).toHaveURL(/\/aprendizaje\/sesiones\//);
  await expect(page.getByRole("button", { name: "Guardar lectura" })).toBeDisabled();
  await expect(page.getByRole("alert").filter({ hasText: "Imagen no disponible" })).toBeVisible();
  await page.unroute("**/api/v2/guided-learning/attempts/*/image?*");
  await page.getByRole("button", { name: "Reintentar imagen", exact: true }).click();
  await expect(page.getByRole("img", { name: "Píxel sintético para comprobar coordenadas" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Guardar lectura" })).toBeEnabled();
  await page.getByRole("button", { name: "Guardar lectura" }).click();
  await page.getByRole("link", { name: "Volver a la unidad", exact: true }).first().click();
  await expect(page.locator("#actividad-study-1")).toBeFocused();
  const path = (await (await page.request.get(api + "/v2/guided-learning/paths/t035-small")).json()).path;
  const state = (await (await page.request.get(api + `/v2/guided-learning/enrollments/${path.enrollmentId}/state`)).json()).state;
  expect(state.nextAction.kind).toBe("resume");
  const before = await (await page.request.get(api + "/__test/counts")).json();
  await page.getByRole("tab", { name: "Recursos" }).click();
  await page.getByRole("link", { name: "Guía T035", exact: true }).click();
  await expect(page.getByRole("region", { name: "Lectura de consulta" })).toBeVisible();
  expect(await (await page.request.get(api + "/__test/counts")).json()).toEqual(before);
  await page.getByRole("link", { name: "Volver a los recursos de la unidad" }).click();
  await page.getByRole("link", { name: "Volver a mis rutas", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Mis rutas" })).toBeVisible();
  await page.screenshot({ path: info.outputPath("catalogo-retorno-v2.png"), fullPage: true });
});

test("lista las rutas publicadas y guarda tarjetas propias y de la guía por separado", async ({ page, isMobile }) => {
  await actor(page, isMobile ? "student-30" : "student-29");
  await page.goto("/aprendizaje");
  await expect(page.getByRole("main")).toHaveCSS("border-radius", "0px");
  const search = page.getByRole("searchbox", { name: "Buscar por ruta o tema" });
  await search.fill("pequena");
  await page.getByRole("button", { name: /^Ruta T035 pequeña/ }).click();
  await page.getByRole("link", { name: "Abrir ruta Ruta T035 pequeña" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Ruta T035 pequeña" })).toBeVisible({ timeout: 30_000 });
  await page.getByRole("link", { name: "Volver a mis rutas" }).click();
  await expect(page.getByRole("heading", { name: "Mis rutas" })).toBeVisible();

  if (isMobile) await page.getByRole("button", { name: "Materiales" }).click();
  await page.getByRole("link", { name: "Flashcards", exact: true }).click();
  await page.getByRole("button", { name: "Nueva tarjeta" }).click();
  await page.getByLabel("Frente", { exact: true }).fill("¿Cuál es la primera letra?");
  await page.getByLabel("Reverso", { exact: true }).fill("La A");
  await page.getByRole("button", { name: "Guardar tarjeta" }).click();
  await page.getByRole("button", { name: "Estudiar ahora" }).click();
  await expect(page.getByText("La A", { exact: true })).toHaveCount(0);
  await page.getByRole("button", { name: "Mostrar respuesta" }).click();
  await expect(page.getByText("La A", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: /La recordé/ }).click();
  await page.getByRole("button", { name: "Ver mis mazos" }).click();
  await expect(page.getByText("Estás al día")).toBeVisible();

  await page.goto("/contenido/guia-f06");
  await page.getByLabel(isMobile ? "Abrir recursos de estudio" : "Expandir recursos de estudio").click();
  await page.getByRole("button", { name: /^Flashcards/ }).click();
  await page.getByRole("button", { name: "Añadir a mis flashcards" }).click();
  await expect(page.getByRole("button", { name: "Añadida" })).toBeDisabled();
  await page.reload();
  await page.getByLabel(isMobile ? "Abrir recursos de estudio" : "Expandir recursos de estudio").click();
  await page.getByRole("button", { name: /^Flashcards/ }).click();
  await expect(page.getByRole("button", { name: "Añadida" })).toBeDisabled();
  await page.goto("/flashcards");
  await expect(page.getByText("1 tarjeta pendiente")).toBeVisible();
  await expect(page.getByText("Lectura estructurada F06")).toBeVisible();
  await expect(page.getByText("Mis tarjetas")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)).toBeLessThanOrEqual(1);
});
