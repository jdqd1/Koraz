import { z } from "zod";
import { FlashcardSchema } from "./learning-content.js";

export const LeitnerDays = [1, 2, 4, 8, 16] as const;
const RecallSchema = z.enum(["again", "partial", "hard", "remembered"]);
export type Recall = z.infer<typeof RecallSchema>;

export function nextReview(box: number, recall: Recall) {
  if (recall === "again") return { box: 1, minutes: 10 };
  const next = Math.min(box + 1, LeitnerDays.length);
  const minutes = LeitnerDays[next - 1]! * 1440;
  if (recall === "partial") return { box: Math.max(1, box - 1), minutes: minutes / 4 };
  if (recall === "hard") return { box: Math.max(1, box), minutes: minutes / 2 };
  return { box: next, minutes };
}

const identity = { id: z.uuid(), version: z.int().positive() };
const personal = {
  front: FlashcardSchema.shape.front,
  back: FlashcardSchema.shape.back,
  deck: z.string().trim().min(1).max(100),
};
export const FlashcardSelectionSchema = z.object({
  version: z.int().nonnegative(),
  excluded: z.array(z.string().min(1).max(512).refine(key => !key.includes("\0"))).max(5000),
});

export const FlashcardCatalogSchema = z.array(z.object({
  id: z.uuid(), title: z.string(), topic: z.string().nullish(), count: z.int().positive(),
}));
export type FlashcardCatalog = z.infer<typeof FlashcardCatalogSchema>;

export const FlashcardChangeSchema = z.discriminatedUnion("action", [
  z.strictObject({ action: z.literal("selectDecks"), ...FlashcardSelectionSchema.shape }),
  z.strictObject({ action: z.literal("createDeck"), deck: personal.deck }),
  z.strictObject({ action: z.literal("renameDeck"), deck: personal.deck, name: personal.deck }),
  z.strictObject({ action: z.literal("transferDeck"), deck: personal.deck, name: personal.deck,
    count: z.int().positive(), merge: z.boolean() }).refine(input => input.deck !== input.name),
  z.strictObject({ action: z.literal("deleteDeck"), deck: personal.deck, count: z.int().nonnegative() }),
  z.strictObject({ action: z.literal("create"), id: z.uuid(), ...personal }),
  z.strictObject({ action: z.literal("edit"), ...identity, ...personal }),
  z.strictObject({ action: z.literal("importGuide"), sourceId: z.uuid(), deck: personal.deck, create: z.boolean(),
    cardIds: z.array(z.uuid()).min(1).max(500) }),
  z.strictObject({ action: z.literal("add"), sourceId: z.uuid(), cardId: z.uuid().optional() }),
  z.strictObject({ action: z.literal("remove"), ...identity }),
  z.strictObject({ action: z.literal("review"), ...identity, revision: z.int().positive(), recall: RecallSchema }),
]);
export const FlashcardCollectionSchema = z.object({
  now: z.iso.datetime(),
  decks: z.array(personal.deck).optional(),
  selection: FlashcardSelectionSchema.optional(),
  cards: z.array(z.object({
    catalog: z.boolean().optional(), ...identity, ...personal, deck: z.string().min(1),
    enrollmentId: z.uuid().nullish(), unitKey: z.string().nullish(), routeCardId: z.uuid().nullish(),
    sourceId: z.uuid().nullable(), sourceCardId: z.uuid().nullable(),
    revision: z.int().positive(), box: z.int().min(0).max(LeitnerDays.length),
    addedAt: z.iso.datetime().nullish(),
    dueAt: z.iso.datetime(),
  })),
});
export const FlashcardResultSchema = z.object({
  affected: z.int().nonnegative(),
  selection: FlashcardSelectionSchema.optional(),
  review: z.object({ box: z.int().positive(), dueAt: z.iso.datetime(), version: z.int().positive() }).optional(),
});
export type FlashcardChange = z.infer<typeof FlashcardChangeSchema>;
export type FlashcardCollection = z.infer<typeof FlashcardCollectionSchema>;
export type StudyCard = FlashcardCollection["cards"][number];
