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
  omitted: z.int().nonnegative().default(0),
  reviewable: z.boolean().default(false),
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
          count: z.int().positive().default(1),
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
    count: z.int().min(1).max(500).optional(),
    adaptive: z.boolean().optional(),
    repeat: z.boolean().optional(),
    keys: z
      .array(key)
      .min(1)
      .refine((keys) => new Set(keys).size === keys.length),
  }),
  z.strictObject({ action: z.literal("review"), id: z.uuid() }),
  z.strictObject({ action: z.literal("mark"), id: z.uuid(), key, marked: z.boolean() }),
  z.strictObject({ action: z.literal("check"), id: z.uuid(), key, answer }),
  z.strictObject({ action: z.literal("finish"), id: z.uuid(), answers: z.array(answer.nullable()).min(1).max(500) }),
]);
export const BankReviewSchema = z.object({
  average: z.number().nullable(),
  items: z.array(
    z.object({
      prompt: z.string(),
      options: z.array(z.string()),
      image,
      correctOptionIndex: answer,
      explanation: z.string(),
      choice: answer.nullable(),
      subjects: z.array(z.string()),
      topics: z.array(z.string()),
      peers: z.number().nullable(),
    }),
  ),
});
export type BankReview = z.infer<typeof BankReviewSchema>;
export const BankExamSchema = z.object({
  id: z.uuid(),
  questions: z
    .array(
      z.object({ key, marked: z.boolean().default(false), prompt: z.string(), options: z.array(z.string()), image }),
    )
    .min(1),
});
export type BankExam = z.infer<typeof BankExamSchema>;
export const BankFeedbackSchema = z.object({ correctOptionIndex: answer, explanation: z.string() });
export const BankResponseSchema = z.union([
  BankExamSchema,
  BankFeedbackSchema,
  BankReviewSchema,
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
export const BankQuerySchema = z.object({
  q: z.string().trim().max(160).default(""),
  subject: z.string().max(160).default(""),
  topic: z.string().max(300).default(""),
  status: z.enum(["all", "active", "archive", "hidden"]).default("all"),
  origin: z.enum(["all", "guide", "own"]).default("all"),
  sort: z.enum(["recent", "az", "old"]).default("recent"),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});
export const BankBulkSchema = z.strictObject({
  archived: z.boolean(),
  items: z
    .array(z.strictObject({ id: z.uuid(), version: z.int().positive() }))
    .min(1)
    .max(25),
});
export const BankSavedSchema = z.object({ saved: z.boolean() });
export const BankAdminSchema = z.object({
  total: z.int(),
  page: z.int(),
  topics: z.array(z.string()),
  subjects: z.array(z.string()),
  items: z.array(
    z.object({
      ...fields,
      topic: z.string(),
      hidden: z.boolean(),
      question: z.object({
        prompt: z.string(),
        options: z.array(z.string()),
        correctOptionIndex: z.int(),
        explanation: z.string().default(""),
      }),
      id: z.uuid(),
      version: z.int(),
      guide: z.string().nullable(),
      subjects: z.array(z.string()),
    }),
  ),
});
export type BankAdmin = z.infer<typeof BankAdminSchema>;
