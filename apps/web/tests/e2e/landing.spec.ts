import { expect, test } from "@playwright/test";

test("la portada permite repasar sin cuenta y mantiene el destino al registrarse", async ({ page, isMobile }) => {
  const { plans } = await import("@cediah/contracts");
  await page.goto("/");
  const header = page.locator("header");
  await expect(header.getByRole("link", { name: "Koraz, inicio" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aprende medicina con claridad.");
  const demo = page.getByRole("region", { name: "Prueba Koraz" });
  await demo.getByLabel("Vista siguiente").focus();
  await expect(demo.getByRole("link")).toHaveCount(0);
  await expect(demo).toContainText("repetición espaciada");
  await expect(page.getByRole("region", { name: "Recursos de estudio" })).toHaveCount(0);
  await demo.getByRole("button", { name: "Ver respuesta" }).click();
  await expect(demo.getByRole("heading", { name: "El hueso frontal" })).toBeFocused();
  await expect(demo).not.toContainText(/Tarjeta \d+ de/);
  await demo.getByRole("button", { name: "Ver pregunta" }).click();
  await expect(demo.getByRole("button", { name: "Ver respuesta" })).toBeFocused();
  await expect(demo.getByRole("heading", { name: /techo de la órbita/ })).toBeVisible();
  await demo.getByRole("button", { name: "Ver respuesta" }).click();
  await demo.getByRole("button", { name: "Lo recordé parcialmente" }).click();
  await expect(demo).toContainText("¿Qué hueso une el borde lateral de la órbita con el arco cigomático?");
  await expect(demo.getByRole("button", { name: "Ver respuesta" })).toBeFocused();
  const title = demo.locator("[aria-live] > :not([inert]) > strong");
  const forward = demo.getByLabel("Vista siguiente");
  const previous = demo.getByLabel("Vista anterior");
  await forward.click();
  const topics = demo.getByRole("list", { name: "Temas del cráneo" });
  await expect(topics).not.toContainText(/Lo recordé|Me costó/);
  const current = topics.locator("h3[aria-current=step]");
  const next = topics.getByRole("button", { name: "Siguiente paso" });
  await expect(current).toContainText("Hueso frontal");
  await expect(topics).toContainText("fosa craneal anterior");
  await expect(topics).toHaveCSS("overflow-y", "hidden");
  await expect(topics.getByRole("button")).toHaveCount(1);
  await topics.scrollIntoViewIfNeeded();
  await topics.getByRole("heading", { name: /cigomático/ }).click();
  await expect(current).toContainText("Hueso frontal");
  await expect(topics).toHaveJSProperty("scrollTop", 0);
  await next.click();
  await expect(current).toContainText("Hueso cigomático");
  await expect(current).toBeFocused();
  await expect.poll(() => topics.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
  await expect(topics).toContainText("pared lateral");
  await next.click();
  await expect(current).toContainText("Maxilar");
  await expect(topics).toContainText("seno maxilar");
  await topics.getByRole("button", { name: "Volver al inicio" }).click();
  await expect(current).toContainText("Hueso frontal");
  await expect(title).toHaveText("Rutas de aprendizaje");
  await expect(topics).toHaveJSProperty("scrollTop", 0);
  await forward.click();
  await expect(title).toHaveText("Guías");
  await expect(demo).toContainText("ilustraciones y referencias");
  await expect(demo.getByRole("heading", { name: "Puntos clave" })).toBeVisible();
  const citation = demo.getByRole("button", { name: "Ver cita 1" });
  await citation.click();
  const dialog = page.getByRole("dialog", { name: "Fuentes científicas [1]" });
  await expect(dialog).toContainText("fuente científica que respalda el texto");
  if (isMobile) await dialog.getByRole("button", { name: "Cerrar cita" }).tap();
  else await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(citation).toBeFocused();
  await forward.click();
  await expect(title).toHaveText("Banco de preguntas");
  await demo.getByRole("button", { name: /Hueso frontal/ }).click();
  await expect(demo.getByRole("status")).toContainText("Inténtalo");
  await demo.getByRole("button", { name: /C Maxilar/ }).click();
  await expect(demo.getByRole("status")).toContainText("¡Correcto!");
  await forward.click();
  await expect(title).toHaveText("Flashcards");
  await previous.click();
  await expect(demo.getByRole("status")).toContainText("¡Correcto!");
  await forward.click();
  await expect(demo.getByRole("heading", { name: "¿Qué hueso une el borde lateral de la órbita con el arco cigomático?" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Crear cuenta gratis" })).toHaveAttribute("href", "/acceder?modo=registro");
  await expect(page.locator("#planes article h3")).toHaveText(["Gratis", "Básico", "Pro"]);
  await expect(page.locator("#planes article strong")).toHaveText(["$0", "$7.99", "$9.99"]);
  await expect(page.locator("#planes article").filter({ hasText: "Más vendido" }).locator("h3")).toHaveText("Básico");
  await expect(header.getByRole("button")).toHaveCount(0);
  await expect(header.getByRole("link", { name: "Iniciar sesión" })).toBeVisible();
  if (isMobile) await page.getByRole("link", { name: "Ver planes" }).click();
  else await header.getByRole("link", { name: "Planes" }).click();
  await expect(page.locator("#planes")).toBeInViewport();
  if (isMobile) await expect(header.getByRole("navigation")).toBeHidden();

  for (const cycle of ["anual", "mensual"]) {
    await page.getByRole("button", { name: new RegExp(cycle, "i") }).click();
    for (const plan of plans) {
      const next = `/dashboard/suscripcion?plan=${plan.slug}&cycle=${cycle}`;
      const link = page.getByRole("link", { name: `Elegir ${plan.name}` });
      await expect(link).toHaveAttribute("href", `/acceder?modo=registro&next=${encodeURIComponent(next)}`);
      const price = cycle === "anual" ? plan.annualPrice / 12 : plan.monthlyPrice;
      await expect(page.getByRole("article").filter({ has: link })).toContainText(`$${price.toFixed(2)}`);
    }
  }
  await page.getByRole("link", { name: "Elegir Pro" }).click();
  await expect(page.getByRole("heading", { name: "Crea tu cuenta" })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("next")).toBe("/dashboard/suscripcion?plan=pro&cycle=mensual");
  await page.getByRole("link", { name: "Inicia sesión" }).click();
  await expect(page.getByRole("heading", { name: "Accede a Koraz" })).toBeVisible();
  expect(new URL(page.url()).searchParams.get("next")).toBe("/dashboard/suscripcion?plan=pro&cycle=mensual");
  await page.getByLabel("Contraseña", { exact: true }).fill("ejemplo");
  await page.getByRole("button", { name: "Mostrar contraseña" }).click();
  await expect(page.locator("#auth-password")).toHaveAttribute("type", "text");
  await page.getByRole("link", { name: "Regístrate" }).click();
  await expect(page.locator("#auth-confirmPassword")).toBeVisible();
  await expect(page.locator("#auth-password")).toHaveValue("");
});

test("la demo se alterna hasta que recibe el foco y respeta el movimiento reducido", async ({ page }) => {
  await page.clock.install();
  await page.goto("/");
  const cards = page.getByRole("region", { name: "Prueba Koraz" }).locator("[aria-live] > :not([inert]) > strong");
  const demo = page.getByRole("region", { name: "Prueba Koraz" });
  await expect(demo.getByRole("button", { name: /animación/ })).toHaveCount(0);
  await expect(cards).toHaveText("Flashcards");
  await page.clock.fastForward(7100);
  await expect(cards).toHaveText("Rutas de aprendizaje");
  await page.getByLabel("Vista siguiente").focus();
  await page.clock.fastForward(7100);
  await expect(cards).toHaveText("Rutas de aprendizaje");
  const moving = () => demo.evaluate(el => el.getAnimations({ subtree: true })
    .filter(a => a.playState === "running" && a.effect?.getTiming().iterations === Infinity).length);
  await expect.poll(moving).toBe(3);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(cards).toHaveText("Flashcards");
  await page.clock.fastForward(7100);
  await expect(cards).toHaveText("Flashcards");
  await expect.poll(moving).toBe(0);
});

test("deslizar en la demo cambia de vista y permite bajar por la página", async ({ page, isMobile }) => {
  test.skip(!isMobile);
  await page.goto("/#plataforma");
  const demo = page.locator("#plataforma");
  await demo.getByLabel("Vista siguiente").focus();
  const client = await page.context().newCDPSession(page);
  const dots = demo.locator("span[data-active]");
  await expect(dots).toHaveCount(4);
  const positions = () => dots.evaluateAll(nodes => nodes.map(node => {
    const { x, y, width, height } = node.getBoundingClientRect();
    return [x, y, width, height];
  }));
  const initial = await positions();
  const shapes = () => dots.evaluateAll(nodes => nodes.map(node => getComputedStyle(node).clipPath));
  const [active, inactive] = await shapes();
  expect(active).not.toBe(inactive);
  async function swipe(dx: number, dy: number) {
    const box = (await demo.boundingBox())!;
    for (let i = 0; i <= 6; i++) {
      await client.send("Input.dispatchTouchEvent", {
        type: i ? "touchMove" : "touchStart",
        touchPoints: [{ x: box.x + box.width / 2 + dx * i / 6, y: box.y + box.height / 2 + dy * i / 6 }],
      });
    }
    const track = demo.locator("[data-swipe-track]");
    if (Math.abs(dx) > Math.abs(dy)) {
      await expect.poll(() => track.evaluate(el => parseFloat(getComputedStyle(el).translate))).toBeCloseTo(dx, 0);
      await expect(track.locator("[data-peek]")).toHaveCount(2);
      await expect(track.locator("span[data-active]")).toHaveCount(0);
      expect(await positions()).toEqual(initial);
      await expect(track.locator("[data-peek] > strong + p")).toHaveCount(1);
    }
    await client.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }
  await swipe(-24, 0);
  await expect(demo.locator("[data-peek]")).toHaveCount(0);
  await expect(demo.locator("[aria-live] > :not([inert]) > strong")).toHaveText("Flashcards");
  await swipe(-100, 5);
  await expect(demo.locator("[aria-live] > :not([inert]) > strong")).toHaveText("Rutas de aprendizaje");
  await expect(dots.nth(1)).toHaveAttribute("data-active", "true");
  expect(await positions()).toEqual(initial);
  await expect.poll(shapes).toEqual([inactive, active, inactive, inactive]);
  expect(await positions()).toEqual(initial);
  await swipe(100, 0);
  await expect(demo.locator("[aria-live] > :not([inert]) > strong")).toHaveText("Flashcards");
  const y = await page.evaluate(() => scrollY);
  await swipe(5, -105);
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(y);
  await expect(demo.locator("[aria-live] > :not([inert]) > strong")).toHaveText("Flashcards");
  await client.detach();
});
