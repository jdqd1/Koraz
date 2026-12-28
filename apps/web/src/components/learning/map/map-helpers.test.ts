import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { LearningCatalog } from "../learning-home-screen";
import { studentFixture } from "../v2/fixtures";

it("opens a published route directly even if its title matches the topic and the student is new", () => {
  const { card } = studentFixture("available");
  const path = { ...card, title: "Abdomen", slug: "abdomen", topicLabel: "Abdomen" };
  const html = renderToStaticMarkup(createElement(LearningCatalog, { paths: [path], unavailable: false }));
  expect(html).toContain('href="/aprendizaje/rutas/abdomen"');
  expect(html).toContain("Comenzar");
  expect(html).not.toContain("Aún no hay rutas");
  expect(html.match(/<a /g)).toHaveLength(1);
});
