import { expect, it } from "vitest";
import { parseFlashcards } from "./flashcard-import";

const card = { frente: " ¿Qué? ", reverso: "Respuesta " };
const input = (flashcards: unknown[]) => JSON.stringify({ version: 1, flashcards });

it("assigns independent identities and accepts a UTF-8 BOM", () => {
  expect(parseFlashcards("\uFEFF" + input([card]), [])).toMatchObject([
    { front: "¿Qué?", back: "Respuesta", id: expect.any(String), memoryVersion: 1 },
  ]);
});
it("rejects a whole invalid batch and keeps prior content", () => {
  const existing = [{ front: "¿Qué?" }];
  for (const text of ["{", "{}", input([]), input([card, card]), input([{ ...card, id: "x" }]), input([card, { ...card, reverso: " " }])]) {
    expect(() => parseFlashcards(text, [])).toThrow();
  }
  expect(() => parseFlashcards(input([card]), existing)).toThrow("repetido");
  expect(existing).toEqual([{ front: "¿Qué?" }]);
});
