import { expect, it, vi } from "vitest";
import LegacyLearningPage from "@/app/aprendizaje/mapa/page";
import { safeLearningReturnHref } from "./learning-navigation";

vi.mock("next/navigation", () => ({ redirect: (url: string) => { throw new Error(url); } }));

it("redirects old bookmarks to the canonical list without forwarding arbitrary locations", () => {
  expect(() => LegacyLearningPage()).toThrow(/^\/aprendizaje$/);
  expect(safeLearningReturnHref("/aprendizaje/mapa?returnTo=https://example.com")).toBeNull();
});
