import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { LearningCatalog } from "../learning-home-screen";
import { studentFixture } from "../v2/fixtures";

it("shows a selectable published route even if its title matches the topic and the student is new", () => {
  const { card } = studentFixture("available");
  const path = { ...card, title: "Abdomen", slug: "abdomen", topicLabel: "Abdomen" };
  const html = renderToStaticMarkup(createElement(LearningCatalog, { paths: [path], unavailable: false }));
  expect(html).toContain('aria-pressed="true" data-status="pendientes"');
  expect(html).toContain("Abdomen");
  expect(html).not.toContain("Aún no hay rutas");
  expect(html).toContain("0%");
});
