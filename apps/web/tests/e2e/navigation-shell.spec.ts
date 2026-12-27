import { expect, test } from "@playwright/test";

test("abre un solo grupo y mantiene los iconos alineados al colapsar", async ({ page, isMobile }) => {
  test.skip(isMobile, "El panel lateral se contrae en escritorio");
  await page.addInitScript(() => localStorage.setItem("cediah:sidebar-collapsed", "false"));
  await page.goto("/visual-fixtures/aprendizaje?estado=dashboard-admin");
  const study = page.locator('[aria-controls="sidebar-submenu-study"]');
  const admin = page.locator('[aria-controls="sidebar-submenu-admin"]');
  await study.click();
  await expect(study).toHaveAttribute("aria-expanded", "true");
  await admin.click();
  await expect(study).toHaveAttribute("aria-expanded", "false");
  await expect(admin).toHaveAttribute("aria-expanded", "true");

  const drift = await page.locator(".sidebar-menu-trigger").evaluate(async (trigger) => {
    const icons = Array.from(document.querySelectorAll(
      ".sidebar-nav-group > .sidebar-link > svg:first-child, .sidebar-group-link > svg:first-child",
    ));
    const start = icons.map((icon) => icon.getBoundingClientRect().left);
    if (!(trigger instanceof HTMLButtonElement)) throw new Error("Se esperaba un botón");
    trigger.click();
    let max = 0;
    const until = performance.now() + 400;
    do {
      await new Promise(requestAnimationFrame);
      icons.forEach((icon, i) => {
        max = Math.max(max, Math.abs(icon.getBoundingClientRect().left - start[i]!));
      });
    } while (performance.now() < until);
    return icons.length ? max : Infinity;
  });
  await expect(page.locator(".app-shell")).toHaveClass(/sidebar-collapsed/);
  expect(drift).toBeLessThanOrEqual(1);
  await study.click();
  await expect(study).toHaveAttribute("aria-expanded", "true");
  await expect(admin).toHaveAttribute("aria-expanded", "false");
});

test("muestra resultados sin resumen y conserva el aviso de lista vacía", async ({ page }) => {
  await page.route("**/api/search?*", (route) => {
    const query = new URL(route.request().url()).searchParams.get("query");
    return route.fulfill({ json: { query, guides: query === "columna" ? [{
      id: "1", kind: "guide", title: "Columna vertebral", topic: "Anatomía",
      excerpt: "La columna", excerptType: "content", href: "/guias",
    }] : [] } });
  });
  await page.goto("/visual-fixtures/aprendizaje?estado=dashboard");
  const input = page.locator(".app-topbar").getByRole("combobox");
  await input.fill("columna");
  await expect(page.locator(".global-search-result")).toBeVisible();
  await expect(page.locator(".global-search-summary")).toHaveCount(0);
  await input.fill("zzzzz");
  await expect(page.locator(".global-search-summary")).toHaveText("No encontramos coincidencias.");
});
