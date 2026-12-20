"use client";

import { useRef, useState } from "react";
import { HardDrives, X } from "@phosphor-icons/react";

type Inventory = {
  images: { src: string; full: number; small: number; bytes: number; derivatives: number; guides: string[]; duplicateOf: string | null }[];
  incomplete: number; missing: number;
};

function size(bytes: number) {
  const power = Math.min(3, Math.floor(Math.log(Math.max(bytes, 1)) / Math.log(1024)));
  return (bytes / 1024 ** power).toLocaleString("es", { maximumFractionDigits: 1 }) + " " + ["B", "KiB", "MiB", "GiB"][power];
}

export function GuideStorage() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Inventory>();
  const [error, setError] = useState(false);
  const [filter, setFilter] = useState("");
  const [limit, setLimit] = useState(30);
  async function open() {
    setData(undefined);
    setError(false);
    dialog.current?.showModal();
    try {
      const response = await fetch("/api/guide-images/storage", { cache: "no-store" });
      if (!response.ok) throw new Error();
      setData(await response.json());
    } catch { setError(true); }
  }
  const rows = data?.images ?? [];
  const sum = (key: "full" | "small" | "bytes") => rows.reduce((n, row) => n + row[key], 0);
  const unused = rows.filter(row => !row.guides.length && !row.derivatives);
  const duplicates = rows.filter(row => row.duplicateOf);
  const list = filter === "unused" ? unused : filter === "copies" ? duplicates : rows;
  return <>
    <button type="button" className="storage-open" aria-label="Almacenamiento de imágenes"
      title="Almacenamiento de imágenes" onClick={open}><HardDrives size={20} /></button>
    <dialog ref={dialog} className="guide-image-dialog storage-panel" aria-label="Imágenes de guías">
      <header><h2>Imágenes de guías</h2><button type="button" aria-label="Cerrar" onClick={() => dialog.current?.close()}><X /></button></header>
      {error ? <p role="alert">No se pudo consultar el volumen.</p> : !data ? <p role="status">Calculando tamaños…</p> : <>
        <strong>{size(sum("bytes"))}</strong>
        <p>{rows.length} imágenes WebP · {size(sum("bytes") / (rows.length || 1))} de media</p>
        <details><summary>Desglose</summary>
          <p>Completas · {size(sum("full"))}</p>
          <p>Reducidas · {size(sum("small"))}</p>
          <p>Metadatos y ediciones · {size(sum("bytes") - sum("full") - sum("small"))}</p>
        </details>
        {!!(data.incomplete || data.missing) && <p role="alert">Carpetas incompletas o ilegibles ({data.incomplete}) · Referencias sin archivo ({data.missing})</p>}
        <select aria-label="Filtrar imágenes" value={filter} onChange={e => { setFilter(e.target.value); setLimit(30); }}>
          <option value="">Todas ({rows.length})</option>
          <option value="copies">Copias idénticas ({duplicates.length})</option>
          <option value="unused">Sin referencia actual ({unused.length})</option>
        </select>
        {list.slice(0, limit).map(row => <details key={row.src}>
          <summary>{size(row.bytes)} · {row.guides[0] || (row.derivatives ? "Imagen base" : "Sin referencia actual")}</summary>
          <a href={row.src} target="_blank" rel="noreferrer">Ver imagen</a>
          {row.duplicateOf && <> · <a href={row.duplicateOf} target="_blank" rel="noreferrer">Ver coincidencia</a></>}
          <p>{row.guides.join(" · ")}</p>
          {!!row.derivatives && <p>Base de {row.derivatives} composiciones</p>}
          <small>Completa {size(row.full)} · Reducida {size(row.small)}</small>
        </details>)}
        {list.length > limit && <button type="button" onClick={() => setLimit(limit + 30)}>Ver más</button>}
      </>}
    </dialog>
  </>;
}
