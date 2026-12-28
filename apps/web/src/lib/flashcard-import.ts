import { z } from "zod";
import { ensureFlashcardIdentity, FlashcardSchema } from "@cediah/contracts";

const fileSchema = z.strictObject({
  version: z.literal(1),
  flashcards: z.array(z.strictObject({
    frente: FlashcardSchema.shape.front,
    reverso: FlashcardSchema.shape.back,
  })).min(1).max(500),
});

export function parseFlashcards(text: string, existing: { front: string }[]) {
  let raw: unknown;
  try { raw = JSON.parse(text.replace(/^\uFEFF/, "")); }
  catch { throw new Error("El archivo no contiene JSON válido."); }
  const result = fileSchema.safeParse(raw);
  if (!result.success) {
    const index = result.error.issues[0]?.path[1];
    throw new Error(typeof index === "number"
      ? `Revisa la tarjeta ${index + 1}. Debe tener solo frente y reverso, con texto en ambos.`
      : "Usa version 1 y un arreglo flashcards de 1 a 500 tarjetas.");
  }
  const fronts = new Set(existing.map(card => card.front.trim().toLocaleLowerCase("es")));
  const cards = result.data.flashcards.map(({ frente: front, reverso: back }, index) => {
    const key = front.toLocaleLowerCase("es");
    if (fronts.has(key)) throw new Error(`El frente de la tarjeta ${index + 1} está repetido. No se importó el archivo.`);
    fronts.add(key);
    return ensureFlashcardIdentity({ front, back }, () => crypto.randomUUID()).value;
  });
  if (existing.length + cards.length > 500) throw new Error(`Solo quedan ${500 - existing.length} espacios. No se importó el archivo.`);
  return cards;
}
