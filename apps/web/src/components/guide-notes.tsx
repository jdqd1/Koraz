import { CaretDown, NotePencil } from "@phosphor-icons/react";
import { useState } from "react";
import { authClient } from "@/lib/auth/client";

export function GuideNotes({ sourceId }: { sourceId?: string }) {
  const { data } = authClient.useSession();
  const storageKey = sourceId && data?.user.id ? `koraz:notes:${data.user.id}:${sourceId}` : undefined;
  return <Notes key={storageKey} storageKey={storageKey} />;
}

function Notes({ storageKey }: { storageKey?: string }) {
  const [open, setOpen] = useState(false);
  const [notes, setNotes] = useState<string[] | null>(() => {
    if (!storageKey || typeof window === "undefined") return [];
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey) ?? "[]");
      return Array.isArray(saved) && saved.every(note => typeof note === "string") ? saved : null;
    } catch {
      return null;
    }
  });
  const [draft, setDraft] = useState("");
  const [error, setError] = useState(false);

  function save(next: string[]) {
    try {
      if (storageKey) localStorage.setItem(storageKey, JSON.stringify(next));
      setNotes(next);
      setError(false);
      return true;
    } catch {
      setError(true);
      return false;
    }
  }

  return <section className="published-rich-guide-resource">
    <button className="published-rich-guide-resource-trigger" type="button" aria-expanded={open}
      aria-controls="guide-notes" onClick={() => setOpen(!open)}>
      <span className="published-rich-guide-resource-icon"><NotePencil size={20} /></span>
      <strong>Notas <small>{notes ? notes.length === 1 ? "1 guardada" : notes.length + " guardadas" : "Sin acceso"}</small></strong>
      <CaretDown className="published-rich-guide-resource-caret" size={17} />
    </button>
    <div id="guide-notes" hidden={!open}>
      {notes ? <>
        <small>{storageKey ? "Solo en este navegador" : "Solo durante esta lectura"}</small>
        <form onSubmit={event => {
          event.preventDefault();
          if (draft.trim() && save([draft.trim(), ...notes])) setDraft("");
        }}>
          <textarea aria-label="Nueva nota" placeholder="Escribe una nota" value={draft} onChange={event => setDraft(event.target.value)} />
          <button disabled={!draft.trim()}>Guardar nota</button>
        </form>
        {error && <p role="alert">No se pudieron guardar los cambios.</p>}
        {notes.map((note, index) => <div key={index}>
          <p>{note}</p>
          <button type="button" onClick={() => {
            if (window.confirm("¿Eliminar esta nota?")) save(notes.filter((_, i) => i !== index));
          }}>Eliminar</button>
        </div>)}
      </> : <p>No se pudieron leer las notas de este navegador.</p>}
    </div>
  </section>;
}
