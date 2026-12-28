import { z } from "zod";
import { QuizQuestionSchema } from "./learning-content.js";

export const BankStatsSchema = z.object({
  exams: z.int().nonnegative(),
  answered: z.int().nonnegative(),
  correct: z.int().nonnegative(),
});

export const QuestionBankSchema = z.object({
  stats: BankStatsSchema,
  guides: z.array(z.object({
    title: z.string(),
    subjects: z.array(z.string()),
    topics: z.array(z.string()),
    questions: z.array(z.object({ key: z.string(), question: QuizQuestionSchema })),
  })),
});
export type QuestionBank = z.infer<typeof QuestionBankSchema>;

export const ExamSubmissionSchema = z.strictObject({
  id: z.uuid(),
  answers: z.record(z.string().regex(/^[a-f0-9]{64}$/), z.int().min(0).max(7))
    .refine(answers => Object.keys(answers).length > 0),
});
