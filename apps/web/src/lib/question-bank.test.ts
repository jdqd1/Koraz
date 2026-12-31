import { expect, it } from "vitest";
import { countEntries, groupBank } from "./question-bank";

it("draws without replacement across overlapping subjects and topics", () => {
  const questions = ["a", "b", "c"].map((key) => ({
    key,
    count: 2,
    marked: false,
    hasImage: false,
    last: key === "a" ? false : null,
    correct: false,
    incorrect: key === "a",
  }));
  const guides = [{ title: "Guía", subjects: ["Anatomía", "Fisiología"], topics: ["Tórax", "Corazón"], questions }];
  const assigned = [{ ...guides[0]!, units: [{ subject: "Anatomía", topic: "Tórax", unit: "Tronco" }] }];
  const filtered = groupBank(assigned, "tronco");
  expect(filtered.subjects.map(s => s.name)).toEqual(["Anatomía"]);
  expect(filtered.subjects[0]?.units[0]?.topics.map(t => t.name)).toEqual(["Tórax"]);
  expect(countEntries(groupBank(assigned, "").subjects[0]!.entries)).toBe(6);
  const { matches } = groupBank(guides, "");
  expect(matches.size).toBe(3);
  expect(groupBank(guides, "torax").subjects[0]?.units[0]?.topics).toHaveLength(1);
  expect(countEntries(matches)).toBe(6);
});
