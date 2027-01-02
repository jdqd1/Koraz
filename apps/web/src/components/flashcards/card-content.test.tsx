import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { CardContent, prefix } from "./card-content";

it("renders editor marks while keeping plain text and unsupported markup literal", () => {
  const render = (value: string) => renderToStaticMarkup(<CardContent value={value} />);
  expect(render(prefix + "<p><mark>Clave</mark></p>")).toContain("<mark>Clave</mark>");
  expect(render("<strong>Texto</strong>")).toContain("&lt;strong&gt;");
  for (const value of ['<img src="x">', '<p onclick="x()">Texto</p>', '<ol start="2" onclick="x()">']) {
    expect(render(prefix + value)).toContain("&lt;");
  }
});
