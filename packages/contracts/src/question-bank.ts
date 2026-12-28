import { z } from "zod";
import { QuizQuestionSchema } from "./learning-content.js";

const key = z.string().regex(/^[a-f0-9]{64}$/);
const mode = z.enum(["study", "exam"]);
const title = z.string().trim().min(1).max(100);
const image = z
  .string()
  .startsWith("/api/guide-images/")
  .refine((src) => z.uuid().safeParse(src.slice("/api/guide-images/".length)).success)
  .optional();
const answer = z.int().min(0).max(7);
const result = z.object({
  id: z.uuid(),
  title: z.string(),
  mode,
  date: z.string().nullable(),
  seconds: z.int().nullable(),
  answered: z.int().positive(),
  correct: z.int().nonnegative(),
});
export type BankResult = z.infer<typeof result>;
export const QuestionBankSchema = z.object({
  history: z.array(result),
  guides: z.array(
    z.object({
      title: z.string(),
      subjects: z.array(z.string()),
      topics: z.array(z.string()),
      questions: z.array(
        z.object({
          key,
          marked: z.boolean(),
          hasImage: z.boolean(),
          last: z.boolean().nullable(),
          correct: z.boolean(),
          incorrect: z.boolean(),
        }),
      ),
    }),
  ),
});
export type QuestionBank = z.infer<typeof QuestionBankSchema>;

export const BankActionSchema = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.literal("start"),
    title,
    mode,
    keys: z
      .array(key)
      .min(1)
      .refine((keys) => new Set(keys).size === keys.length),
  }),
  z.strictObject({ action: z.literal("mark"), id: z.uuid(), key, marked: z.boolean() }),
  z.strictObject({ action: z.literal("check"), id: z.uuid(), key, answer }),
  z.strictObject({ action: z.literal("finish"), id: z.uuid(), answers: z.array(answer).min(1) }),
]);
export const BankExamSchema = z.object({
  id: z.uuid(),
  questions: z.array(z.object({ key, prompt: z.string(), options: z.array(z.string()), image })).min(1),
});
export type BankExam = z.infer<typeof BankExamSchema>;
export const BankFeedbackSchema = z.object({ correctOptionIndex: answer, explanation: z.string() });
export const BankResponseSchema = z.union([
  BankExamSchema,
  BankFeedbackSchema,
  result,
  z.object({ marked: z.boolean() }),
]);
export const BankResultSchema = result;

const fields = {
  topic: z.string().trim().max(120),
  subject: z.string().trim().min(1).max(160).nullable(),
  question: QuizQuestionSchema,
  archived: z.boolean(),
  image,
};
export const BankEditSchema = z
  .strictObject({
    ...fields,
    id: z.uuid().optional(),
    version: z.int().positive().optional(),
  })
  .refine((row) => row.subject || row.topic)
  .refine((row) => !!row.id === !!row.version);
export type BankEdit = z.infer<typeof BankEditSchema>;
export const BankAdminSchema = z.object({
  subjects: z.array(z.string()),
  items: z.array(
    z.object({
      ...fields,
      id: z.uuid(),
      version: z.int(),
      guide: z.string().nullable(),
      subjects: z.array(z.string()),
    }),
  ),
});
export type BankAdmin = z.infer<typeof BankAdminSchema>;
