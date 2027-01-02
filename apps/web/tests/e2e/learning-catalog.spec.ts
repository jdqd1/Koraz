import { expect, test } from "@playwright/test";
import { catalogId as id, catalogUnits } from "../../src/components/learning/v2/catalog-fixture";

test("Mis rutas permite elegir actividades y volver a la selección", async ({ page }, info) => {
  const path = {
    engineVersion: "guided-v2", policyVersion: "guided-v2.0", pathId: id(10), pathVersionId: id(2), enrollmentId: id(30),
    access: "enrolled", slug: "ejemplo-0", title: "Neurocráneo", summary: "", topicLabel: "Cabeza", coverKey: "heart",
    units: catalogUnits,
  };
  let fail = true;
  await page.route("**/api/v2/guided-learning/paths/ejemplo-0", route => {
    if (fail) return route.fulfill({ status: 503 });
    return route.fulfill({ json: { path } });
  });
  await page.goto("/visual-fixtures/aprendizaje-v2?estado=catalog&surface=list");
  await page.addStyleTag({content:"nextjs-portal{display:none}"});
  const catalog = page.locator("#learning-main");
  const select = catalog.getByRole("button", { name: /^Neurocráneo/ });
  const mobile = info.project.name === "mobile";
  await expect(select).toBeHidden();
  await catalog.getByRole("button", { name: "Expandir todo" }).click();
  await expect(select).toBeVisible();
  await expect(catalog.getByRole("button", {name:"Todo", exact:true})).toContainText("7");
  await expect(catalog.getByRole("button", {name:/^Anatomía/})).toContainText("45%");
  await expect(catalog.getByRole("button", {name:/^Cabeza/})).toContainText("35%");
  if (mobile) await select.click();
  const retry = catalog.getByRole("button", { name: "Reintentar" });
  await expect(retry).toBeVisible();
  fail = false;
  await retry.click();
  await page.mouse.move(0, 0);
  const repeat = catalog.getByRole("button", { name: "Repetir completadas" });
  await expect(repeat).toBeVisible();
  await expect(catalog.locator(":scope > header")).toHaveCSS("display", mobile ? "none" : "flex");
  if (!mobile) await page.setViewportSize({width:1800, height:940});
  await page.screenshot({ scale:"css", path: info.outputPath("catalog.png") });
  await repeat.click();
  await expect(catalog.getByRole("button", {name:/Repetir/})).toHaveCount(7);
  await catalog.getByRole("button", { name:"Ver todas" }).click();
  const currentUnit = catalog.locator('details:has([aria-current="step"])');
  if (!(await currentUnit.evaluate(el => el.hasAttribute("open")))) await currentUnit.locator("summary").click();
  await expect(catalog.locator('[aria-current="step"]')).toBeVisible();
  for (const width of mobile ? [320,360,390,768,1024] : [1440,1800]) {
    await page.setViewportSize({width, height:900});
    await expect(catalog.locator('[aria-current="step"]')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    await expect(catalog.getByText(/%\s*Progreso$/)).toHaveCSS("white-space", "nowrap");
    await page.screenshot({ scale:"css", path: info.outputPath("activities"+width+".png") });
  }
  if (mobile) {
    await page.keyboard.press("Escape");
    await expect(select).toBeFocused();
  }
  await page.keyboard.press("/");
  const search = catalog.getByRole("searchbox");
  await expect(search).toBeFocused();
  await search.fill("inexistente");
  await expect(catalog.getByText(/Sin resultados/)).toBeVisible();
  await search.fill("neurocraneo");
  await expect(select).toBeVisible();
  await catalog.getByRole("button", {name:"Contraer todo"}).click();
  await expect(select).toBeHidden();
  await catalog.getByRole("button", {name:"Expandir todo"}).click();
  await expect(select).toBeVisible();
  await search.clear();
  await catalog.getByRole("button", { name:"Pendientes" }).click();
  await expect(select).toBeHidden();
  await catalog.getByRole("button", { name:"En curso" }).click();
  await catalog.getByRole("button", {name:"Expandir todo"}).click();
  await expect(select).toBeVisible();
  await catalog.getByRole("button", { name:"Todo", exact:true }).click();
  await catalog.getByRole("button", {name:"Expandir todo"}).click();
  await catalog.getByRole("button", {name:/^Viscerocráneo/}).click();
  await expect(catalog.getByRole("heading", {name:/Viscerocráneo/})).toBeVisible();
});
