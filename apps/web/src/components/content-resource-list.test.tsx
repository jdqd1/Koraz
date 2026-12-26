import { renderToStaticMarkup } from "react-dom/server";
import { expect, it } from "vitest";
import { ContentResourceList } from "./content-resource-list";

function renderList(canReadPaid: boolean | undefined) {
  const items = ["Neurocráneo", "Glándulas salivales", "Base del cráneo, forámenes, suturas y craneometría"]
    .map((title, index) => ({ title, id: String(index), kind: "guide" as const, requiresSubscription: index > 0 }));
  return renderToStaticMarkup(
    <ContentResourceList items={items} className="subject-resource-list" canReadPaid={canReadPaid}
      hrefForItem={item => "/guias/" + item.id} />
  );
}

it("marks only paid guides when access is denied and keeps their links", () => {
  const rows = renderList(false).split("</li>");
  expect(rows[0]).not.toContain("content-resource-lock");
  expect(rows[1]).toContain("Solo con suscripción");
  expect(rows[1]).toContain('href="/guias/1"');
  expect(rows[2]).toContain("content-resource-lock");
});

it("does not mark guides for readers with access or an unknown status", () => {
  expect(renderList(true)).not.toContain("content-resource-lock");
  expect(renderList(undefined)).not.toContain("content-resource-lock");
});
