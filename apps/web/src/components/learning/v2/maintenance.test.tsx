import { expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { Suggestions } from "./diagnostic";
import { studentFixture } from "./fixtures";
import { authorizedMaintenanceTarget } from "./route-action";

it("allows switching activities and never offers old review or placement gates", () => {
  const { state } = studentFixture();
  state.nextAction = { kind: "resume", key: "open", reason: "Continuar" };
  state.maintenance!.activities = [{ key: "other", objectiveKey: "a", reason: "Abrir" }];
  expect(authorizedMaintenanceTarget(state, { kind: "activity", key: "other" })).toBe(true);
  expect(authorizedMaintenanceTarget(state, { kind: "review", key: "other" })).toBe(false);
  state.maintenance!.diagnostic.suggestions = [
    { objectiveKey: "a", title: "Tema conocido", known: true }, { objectiveKey: "b", title: "Tema pendiente", known: false },
  ];
  const html = renderToStaticMarkup(<Suggestions state={state} />);
  expect(html).toContain("Puedes omitir");
  expect(html).toContain("Te conviene priorizar");
  expect(html).not.toContain("XP");
});
