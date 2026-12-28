import { expect, it, vi } from "vitest";
import { drawExam, groupBank } from "./question-bank";

it("draws without replacement across overlapping subjects and topics", () => {
  const questions = ["a", "b", "c"].map(key => ({
    key, question: { prompt: key, correctOptionIndex: 0, options: ["A", "B"], explanation: "" },
  }));
  const guides = [{ title: "Guía", subjects: ["Anatomía", "Fisiología"], topics: ["Tórax", "Corazón"], questions }];
  const { matches } = groupBank(guides, "");
  expect(matches.size).toBe(3);
  expect(groupBank(guides, "torax").subjects[0]?.topics).toHaveLength(1);
  const random = vi.spyOn(Math, "random").mockReturnValue(0);
  try {
    expect(drawExam(matches, 2).map(q => q.key)).toEqual(["b", "c"]);
    expect([...matches.keys()]).toEqual(["a", "b", "c"]);
  } finally {
    random.mockRestore();
  }
});
