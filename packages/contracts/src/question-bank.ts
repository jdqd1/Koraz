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
const text = (max: number) => z.string().trim().min(1).max(max);
const moreImages = z.array(image.unwrap()).max(7).optional();
const extras = {
  explanationImages: z.array(image.unwrap()).max(8).optional(),
  moreImages,
  difficulty: z.int().min(1).max(5).optional(),
  rationales: z.array(z.string().trim().max(4000)).max(8).optional(),
  links: z
    .array(z.object({ title: text(160), href: text(400).regex(/^\/(guias|aprendizaje\/rutas)\/[\w-]+$/) }))
    .max(20)
    .optional(),
};
const card = z.object({ front: text(2000), back: text(4000) });
const bankQuestion = QuizQuestionSchema.safeExtend({ ...extras, card: card.optional() }).refine(
  (q) => !q.rationales || q.rationales.length === q.options.length,
);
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
      units: z.array(z.object({ subject: z.string(), topic: z.string(), unit: z.string() })).optional(),
      questions: z.array(
        z.object({
          key,
          count: z.int().positive().default(1),
          marked: z.boolean(),
          difficulty: z.int().min(1).max(5).nullish(),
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
  z.strictObject({ action: z.literal("cards"), id: z.uuid(), deck: text(100) }),
  z.strictObject({ action: z.literal("review"), id: z.uuid() }),
  z.strictObject({ action: z.literal("mark"), id: z.uuid(), key, marked: z.boolean() }),
  z.strictObject({ action: z.literal("check"), id: z.uuid(), key, answer: answer.nullable() }),
  z.strictObject({ action: z.literal("report"), id: z.uuid(), key }),
  z.strictObject({ action: z.literal("finish"), id: z.uuid(), answers: z.array(answer.nullable()).min(1).max(500) }),
]);
export const BankReviewSchema = z.object({
  cards: z.int().nonnegative().optional(),
  decks: z.array(z.string()).optional(),
  average: z.number().nullable(),
  items: z.array(
    z.object({
      ...extras,
      prompt: z.string(),
      options: z.array(z.string()),
      image,
      correctOptionIndex: answer.optional(),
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
      z.object({
        key,
        marked: z.boolean().default(false),
        topics: z.array(z.string()).optional(),
        prompt: z.string(),
        options: z.array(z.string()),
        image,
        moreImages,
        difficulty: extras.difficulty,
      }),
    )
    .min(1),
});
export type BankExam = z.infer<typeof BankExamSchema>;
export const BankFeedbackSchema = z.object({
  explanationImages: extras.explanationImages,
  correctOptionIndex: answer,
  explanation: z.string(),
  rationales: z.array(z.string()).optional(),
});
export type BankFeedback = z.infer<typeof BankFeedbackSchema>;
export const BankResponseSchema = z.union([
  z.object({ added: z.int().nonnegative() }),
  BankExamSchema,
  BankFeedbackSchema,
  BankReviewSchema,
  result,
  z.object({ reported: z.boolean() }),
  z.object({ marked: z.boolean() }),
]);
export const BankResultSchema = result;

const fields = {
  topic: z.string().trim().max(120),
  subject: z.string().trim().min(1).max(160).nullable(),
  question: bankQuestion,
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
  .refine((row) => !row.question.moreImages?.length || !!row.image)
  .refine((row) => !!row.id === !!row.version);
export type BankEdit = z.infer<typeof BankEditSchema>;
export const BankQuerySchema = z.object({
  view: z.enum(["list", "catalog", "selection"]).default("list"),
  q: z.string().trim().max(160).default(""),
  subject: z.string().max(160).default(""),
  topic: z.string().max(300).default(""),
  status: z.enum(["all", "active", "archive", "hidden", "reported"]).default("all"),
  origin: z.enum(["all", "guide", "own"]).default("all"),
  sort: z.enum(["recent", "az", "old"]).default("recent"),
  page: z.coerce.number().int().min(1).max(100000).default(1),
});
export const BankBulkSchema = z.strictObject({
  archived: z.boolean(),
  items: z
    .array(z.strictObject({ id: z.uuid(), version: z.int().positive() }))
    .min(1)
    .max(100000),
});
export const BankSavedSchema = z.object({ saved: z.boolean() });
export const BankAdminSchema = z.object({
  selection: z.array(z.object({ id: z.uuid(), version: z.int().positive(), archived: z.boolean() })).optional(),
  units: z.array(z.object({ subject: z.string(), name: z.string() })).optional(),
  folders: z.array(z.object({ unit: z.string().optional(), subject: z.string(), topic: z.string(), count: z.int() })).optional(),
  total: z.int(),
  page: z.int(),
  topics: z.array(z.string()),
  subjects: z.array(z.string()),
  items: z.array(
    z.object({
      ...fields,
      topic: z.string(),
      hidden: z.boolean(),
      reported: z.boolean().optional(),
      question: z.object({
        ...extras,
        card: card.optional(),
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

const location = { subject: text(160), topic: z.string().trim().max(120) };
export const BankRemoveBranchSchema = z.strictObject({
  action: z.literal("removeBranch"),
  subject: location.subject,
  unit: text(120).nullable(),
  topic: text(120).nullable(),
  confirmed: z.array(z.strictObject({ topic: text(120), count: z.int().nonnegative() })),
}).refine(({ topic, unit }) => topic !== null || unit !== null);
export const BankUnitSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("createUnit"), subject: location.subject, name: text(120) }),
  z.strictObject({ action: z.literal("renameUnit"), subject: location.subject, unit: text(120), name: text(120) }),
  z.strictObject({ action: z.literal("removeUnit"), subject: location.subject, unit: text(120) }),
  z.strictObject({ action: z.literal("assignUnit"), subject: location.subject, topic: text(120), unit: text(120).nullable() }),
]);
export const BankFolderSchema = z
  .strictObject({
    action: z.enum(["create", "rename", "remove"]),
    ...location,
    unit: text(120).nullable().optional(),
    name: text(120).optional(),
  })
  .refine((x) => (x.action === "rename" ? !!x.name : !x.name));
export const BankDeleteSchema = z.union([
  z.strictObject({ action: z.literal("delete"), id: z.uuid(), version: z.int().positive() }),
  z.strictObject({ action: z.literal("delete"), items: BankBulkSchema.shape.items }),
]);
const batch = text(120);
const editorial = z.object({
  formato: z.literal("koraz-editorial-1"),
  lote: batch.optional(),
  materia: text(160),
  preguntas: z
    .array(
      z
        .object({
          id: text(120),
          enunciado: text(2000),
          flashcard: z.object({ anverso: text(2000), reverso: text(4000) }).optional(),
          dificultad: z.int().min(1).max(5),
          punto_clave: text(4000),
          opciones: z
            .array(z.object({ id: z.string(), texto: text(500), explicacion: text(4000) }))
            .min(4)
            .max(5),
          clave: z.string(),
        })
        .refine((q) => q.opciones.every((o, i) => o.id === "ABCDE"[i]) && q.opciones.some((o) => o.id === q.clave)),
    )
    .min(1),
});
const flashcards = z.object({
  formato: z.literal("koraz-flashcards-1"),
  lote: batch,
  flashcards: z.array(z.object({ pregunta_id: text(120), anverso: text(2000), reverso: text(4000) })).min(1),
});
export const BankImportSchema = z
  .strictObject({
    action: z.literal("import"),
    subject: text(160),
    topic: text(120),
    bank: editorial,
    cards: flashcards.optional(),
  })
  .transform<unknown>(({ bank, cards, subject, topic }, ctx) => {
    const inline = bank.preguntas.some(q => q.flashcard);
    const byId = new Map(cards?.flashcards.map((c) => [c.pregunta_id, c]));
    const ids = new Set(bank.preguntas.map((q) => q.id));
    const prompts = new Set(bank.preguntas.map((q) => q.enunciado.toLowerCase().replace(/\s+/g, " ")));
    if (
      ids.size !== bank.preguntas.length ||
      prompts.size !== ids.size ||
      (inline && (!!cards || bank.preguntas.some(q => !q.flashcard))) ||
      (!inline && (bank.lote || cards) &&
        (bank.lote !== cards?.lote ||
          byId.size !== ids.size ||
          cards?.flashcards.length !== ids.size ||
          [...ids].some((id) => !byId.has(id))))
    ) {
      ctx.addIssue({ code: "custom", message: "Revisa el lote, los duplicados y la correspondencia de las tarjetas." });
      return z.NEVER;
    }
    return {
      subject,
      topic,
      questions: bank.preguntas.map((q) => {
        const c = q.flashcard ?? byId.get(q.id);
        return {
          prompt: q.enunciado,
          options: q.opciones.map((o) => o.texto),
          rationales: q.opciones.map((o) => o.explicacion),
          correctOptionIndex: q.opciones.findIndex((o) => o.id === q.clave),
          explanation: q.punto_clave,
          difficulty: q.dificultad,
          card: c ? { front: c.anverso, back: c.reverso } : undefined,
        };
      }),
    };
  })
  .pipe(z.object({ subject: text(160), topic: text(120), questions: z.array(bankQuestion) }));

export const BankReviewImportSchema = z.strictObject({
  action: z.literal("importReviewed"),
  items: z.array(BankEditSchema.refine(row => !row.id && !!row.subject && !!row.topic && !!row.question.card)).min(1),
}).superRefine(({ items }, ctx) => {
  const seen = new Set<string>();
  items.forEach(({ subject, topic, question }, i) => {
    const key = JSON.stringify([subject, topic, question.prompt.toLowerCase().replace(/\s+/g, " ")]);
    if (seen.has(key)) ctx.addIssue({ code: "custom", path: ["items", i], message: "Enunciado repetido" });
    seen.add(key);
  });
});
