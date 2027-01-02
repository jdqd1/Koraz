import { FlashcardSelectionSchema, FlashcardCollectionSchema, FlashcardResultSchema, type FlashcardChange, type FlashcardCollection } from "@cediah/contracts";

export async function readFlashcards(signal: AbortSignal, sourceId?: string, enrollmentId?: string) {
  const filter = enrollmentId ? "?enrollmentId=" + encodeURIComponent(enrollmentId) : sourceId ? "?sourceId=" + encodeURIComponent(sourceId) : "";
  const response = await fetch("/api/flashcards" + filter, { cache: "no-store", signal });
  if (!response.ok) throw new Error("No pudimos cargar tus tarjetas.");
  return FlashcardCollectionSchema.parse(await response.json());
}

export async function readSelection(signal?: AbortSignal) {
  const response = await fetch("/api/flashcards?view=selection", { cache: "no-store", signal });
  if (!response.ok) throw new Error("No se pudo sincronizar el repaso.");
  return FlashcardSelectionSchema.parse(await response.json());
}

export async function changeFlashcard(change: FlashcardChange) {
  const response = await fetch("/api/flashcards", {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(change),
  });
  if (response.status === 409 && change.action === "selectDecks") return null;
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

export async function importSelection(userId: string, data: FlashcardCollection, signal: AbortSignal) {
  if (!data.selection) return;
  const key = "flashcards:excluded:" + userId;
  let local: string | null;
  try { local = localStorage.getItem(key); } catch { return; }
  if (local === null) return;
  if (!data.selection.version) {
    let excluded: unknown;
    try { excluded = JSON.parse(local); } catch { return; }
    const parsed = FlashcardSelectionSchema.safeParse({ version: 0, excluded });
    if (!parsed.success || !parsed.data.excluded.length || signal.aborted) return;
    const saved = await changeFlashcard({ action: "selectDecks", ...parsed.data });
    data.selection = saved?.selection ?? await readSelection(signal);
  }
  if (data.selection.version) {
    try { localStorage.removeItem(key); } catch { /* The server selection takes precedence. */ }
  }
}
