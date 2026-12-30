import { FlashcardCollectionSchema, FlashcardResultSchema, type FlashcardChange } from "@cediah/contracts";

export async function readFlashcards(signal: AbortSignal, sourceId?: string, enrollmentId?: string) {
  const filter = enrollmentId ? "?enrollmentId=" + encodeURIComponent(enrollmentId) : sourceId ? "?sourceId=" + encodeURIComponent(sourceId) : "";
  const response = await fetch("/api/flashcards" + filter, { cache: "no-store", signal });
  if (!response.ok) throw new Error("No pudimos cargar tus tarjetas.");
  return FlashcardCollectionSchema.parse(await response.json());
}

export async function changeFlashcard(change: FlashcardChange) {
  const response = await fetch("/api/flashcards", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
  });
  if (!response.ok) throw new Error(
    response.status === 409 ? "La tarjeta cambió. Actualiza la colección para continuar." :
    response.status === 404 ? "Estas tarjetas ya no están disponibles para tu cuenta." :
    response.status === 401 ? "Vuelve a iniciar sesión para guardar tus cambios." :
    "No pudimos guardar el cambio. Vuelve a intentarlo."
  );
  const result = FlashcardResultSchema.parse(await response.json());
  window.dispatchEvent(new Event("flashcards:changed"));
  return result;
}
