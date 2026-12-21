"use client";

import { useEffect, useRef, useState } from "react";
import type { Editor } from "@tiptap/react";
import { z } from "zod";

const uploaded = z.object({
  src: z.string().regex(/^\/api\/guide-images\/[a-f0-9-]{36}$/),
  width: z.number().int().positive(),
  height: z.number().int().positive(),
});

const errors: Record<number, string> = {
  401: "Inicia sesión de nuevo para subir imágenes.",
  403: "No tienes permiso para subir imágenes.",
  413: "El archivo supera los 8 MB.",
  422: "Prueba con una imagen estática de hasta 16 megapíxeles.",
  429: "Hay otra imagen en proceso. Vuelve a intentarlo en unos segundos.",
  507: "No hay espacio suficiente en el servidor.",
};

export function GuideImageDialog({ initial, close, insert, subjects, editor }: {
  subjects: string[];
  editor: Editor;
  initial: File | null;
  close: () => void;
  insert: (attrs: { src: string; alt: string; title: string; caption: string; source: string; width?: number; height?: number }) => boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [file, setFile] = useState(initial);
  const preview = useRef<HTMLImageElement>(null);
  const [title, setTitle] = useState("");
  const [caption, setCaption] = useState("");
  const [source, setSource] = useState("");
  const [localSources] = useState(() => {
    const options = new Set<string>();
    editor.state.doc.descendants(node => {
      if (node.type.name === "image" && node.attrs.source) options.add(node.attrs.source);
    });
    return [...options];
  });
  const subjectKey = subjects.join(",");
  const [remote, setRemote] = useState<{ subjectKey: string; values: string[] }>();
  const sources = remote?.subjectKey === subjectKey ? remote.values : localSources;
  useEffect(() => {
    const controller = new AbortController();
    const options = new Set(localSources);
    for (const id of subjectKey.split(",").filter(Boolean)) {
      void fetch("/api/editor/figure-sources?subjectId=" + encodeURIComponent(id), { signal: controller.signal })
        .then(async response => {
          if (!response.ok || controller.signal.aborted) return;
          const data = z.object({ sources: z.array(z.string()) }).parse(await response.json());
          if (controller.signal.aborted) return;
          data.sources.forEach(value => options.add(value));
          setRemote({ subjectKey, values: [...options].sort((a, b) => a.localeCompare(b, "es")) });
        }).catch(() => { /* Local sources and manual entry remain available offline. */ });
    }
    return () => controller.abort();
  }, [localSources, subjectKey]);
  const [alt, setAlt] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const invalid = file && (!["image/jpeg", "image/png", "image/webp"].includes(file.type)
    ? "Elige un archivo JPG, PNG o WebP." : file.size > 8 * 1024 ** 2 ? errors[413] : "");
  useEffect(() => {
    const element = dialog.current!;
    element.showModal();
    return () => element.close();
  }, []);
  useEffect(() => {
    if (!file || invalid || !preview.current) return;
    const src = URL.createObjectURL(file);
    preview.current.src = src;
    return () => URL.revokeObjectURL(src);
  }, [file, invalid]);

  async function submit() {
    if (!file || invalid || busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch("/api/guide-images", {
        method: "POST", body: file, headers: { "Content-Type": file.type }, signal: AbortSignal.timeout(35000),
      });
      if (!response.ok) {
        setError(errors[response.status] ?? "No se pudo subir la imagen. Vuelve a intentarlo.");
        return;
      }
      const attrs = uploaded.parse(await response.json());
      if (!insert({ ...attrs, title: title.trim(), caption: caption.trim(), source: source.trim(), alt: alt.trim() })) return setError("No se puede insertar aquí. Prueba en otro párrafo.");
      close();
    } catch {
      setError("No se pudo insertar la imagen. Revisa la conexión e inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <dialog ref={dialog} className="guide-image-dialog" aria-label="Insertar imagen"
      onCancel={(event) => { event.preventDefault(); if (!busy) close(); }}>
      <form onSubmit={(event) => { event.preventDefault(); void submit(); }}>
        <h2>Insertar imagen</h2>
        {file && !invalid && (
          // eslint-disable-next-line @next/next/no-img-element
          <img ref={preview} alt="Vista previa" />
        )}
        <label>{file ? "Cambiar archivo" : "JPG, PNG o WebP · hasta 8 MB"}
          <input type="file" disabled={busy} accept="image/jpeg,image/png,image/webp"
            onChange={(event) => { setFile(event.target.files?.[0] ?? null); setError(""); }} />
        </label>
        <label>Título
          <input value={title} placeholder="Cara endocraneal del hueso frontal" maxLength={500} disabled={busy} onChange={(e) => setTitle(e.target.value)} />
        </label>
        <label>Pie de foto
          <input value={caption} placeholder="Opcional" maxLength={1000} disabled={busy} onChange={(e) => setCaption(e.target.value)} />
        </label>
        <label>Fuente
          <input list="guide-image-sources" value={source} placeholder="Escribe o elige una fuente" maxLength={1000}
            disabled={busy} onChange={e => setSource(e.target.value)} />
        </label>
        <datalist id="guide-image-sources">{sources.map(value => <option key={value} value={value} />)}</datalist>
        <label>Descripción alternativa
          <input value={alt} maxLength={500} disabled={busy} onChange={(event) => setAlt(event.target.value)} />
        </label>
        {(invalid || error) && <span role="alert">{invalid || error}</span>}
        <footer>
          <button type="button" disabled={busy} onClick={close}>Cancelar</button>
          <button disabled={busy || !!invalid || !file}>{busy ? "Subiendo…" : "Insertar"}</button>
        </footer>
      </form>
    </dialog>
  );
}
