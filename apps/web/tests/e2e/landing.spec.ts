import { expect, test } from "@playwright/test";

test("la portada permite repasar sin cuenta y mantiene el destino al registrarse", async ({ page, isMobile }) => {
  const { plans } = await import("@cediah/contracts");
  await page.goto("/");
  const header = page.locator("header");
  await expect(header.getByRole("link", { name: "Koraz, inicio" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Aprende medicina con claridad.");
  const demo = page.getByRole("region", { name: "Prueba Koraz" });
  await demo.getByRole("tab", { name: "Flashcards" }).click();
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
  const route = demo.getByRole("tab", { name: "Rutas de aprendizaje" });
  await route.click();
  const topics = demo.getByRole("list", { name: "Temas del cráneo" });
  await expect(topics).not.toContainText(/Lo recordé|Me costó/);
  const current = topics.locator("h3[aria-current=step]");
  const next = topics.getByRole("button", { name: "Siguiente paso" });
  await expect(current).toContainText("Hueso frontal");
  await expect(topics).toContainText("fosa craneal anterior");
  await expect(topics).toHaveCSS("overflow-y", "hidden");
  await expect(topics.getByRole("button")).toHaveCount(1);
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
  await expect(route).toHaveAttribute("aria-selected", "true");
  await expect(topics).toHaveJSProperty("scrollTop", 0);
  await demo.getByRole("tab", { name: "Flashcards" }).click();
  await expect(demo.getByRole("tab", { name: "Flashcards" })).toHaveAttribute("aria-selected", "true");
  await expect(demo.getByRole("heading", { name: "¿Qué hueso une el borde lateral de la órbita con el arco cigomático?" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Crear cuenta gratis" })).toHaveAttribute("href", "/acceder?modo=registro");
  await expect(page.locator("#planes article h3")).toHaveText(["Gratis", "Básico", "Pro"]);
  await expect(page.locator("#planes article strong")).toHaveText(["$0", "$7.99", "$9.99"]);
  if (isMobile) {
    const toggle = header.getByRole("button");
    await toggle.click();
    await page.keyboard.press("Escape");
    await expect(toggle).toBeFocused();
    await expect(toggle).toHaveAttribute("aria-expanded", "false");
    await toggle.click();
  }
  await header.getByRole("link", { name: "Planes" }).click();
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
  const cards = page.getByRole("tab", { name: "Flashcards" });
  const demo = page.getByRole("region", { name: "Prueba Koraz" });
  await expect(demo.getByRole("button", { name: /animación/ })).toHaveCount(0);
  await expect(cards).toHaveAttribute("aria-selected", "true");
  await page.clock.fastForward(7100);
  await expect(cards).toHaveAttribute("aria-selected", "false");
  await page.getByRole("tab", { name: "Rutas de aprendizaje" }).focus();
  await page.clock.fastForward(7100);
  await expect(cards).toHaveAttribute("aria-selected", "false");
  const moving = () => demo.evaluate(el => el.getAnimations({ subtree: true })
    .filter(a => a.playState === "running" && a.effect?.getTiming().iterations === Infinity).length);
  await expect.poll(moving).toBe(3);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await expect(cards).toHaveAttribute("aria-selected", "true");
  await page.clock.fastForward(7100);
  await expect(cards).toHaveAttribute("aria-selected", "true");
  await expect.poll(moving).toBe(0);
});
