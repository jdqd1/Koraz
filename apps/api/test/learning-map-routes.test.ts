import { expect, it } from "vitest";
import { buildApp } from "../src/app.js";
import { readEnvironment } from "../src/config.js";

it("does not expose the old layout API with guided learning enabled", async () => {
  const app = await buildApp(readEnvironment({ NODE_ENV: "test", GUIDED_LEARNING_ENABLED: "true" }));
  try {
    await app.ready();
    expect(app.hasRoute({ method: "GET", url: "/v1/guided-learning/map" })).toBe(false);
    expect(app.printRoutes()).not.toContain("/map/");
  } finally { await app.close(); }
});
