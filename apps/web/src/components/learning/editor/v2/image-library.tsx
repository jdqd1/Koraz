"use client";

import { useEffect, useState } from "react";
import { Dialog } from "radix-ui";
import { ImageSquare, UploadSimple, X } from "@phosphor-icons/react";
import { RouteFigureSchema } from "@cediah/contracts";
import local from "./styles.module.css";
import styles from "../route-editor.module.css";

type Picture = { src: string; title: string; subject: string; unit: string; topic: string };
export function ImageLibrary({ onSelect, label = "Añadir imagen" }: {
  onSelect: (figure: {src: string; alt: string}) => void; label?: string;
}) {
  const [open, setOpen] = useState(false);
  const [rows, setRows] = useState<Picture[]>([]);
  const [filter, setFilter] = useState({ subject: "", unit: "", topic: "", search: "" });
  const [selected, choose] = useState("");
  const [file, setFile] = useState<File>();
  useEffect(() => () => { if (selected.startsWith("blob:")) URL.revokeObjectURL(selected); }, [selected]);
  const [alt, describe] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function load() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/guide-images/library", { cache: "no-store" });
      if (!response.ok) throw new Error();
      const list: Picture[] = await response.json();
      setRows(list.filter(item => RouteFigureSchema.safeParse({src:item.src, alt:"Imagen"}).success));
    } catch { setError("No se pudo abrir la biblioteca. Intenta de nuevo."); }
    finally { setBusy(false); }
  }
  function preview(file: File) {
    if (!["image/png","image/jpeg","image/webp"].includes(file.type) || file.size > 8 * 1024 ** 2) {
      setError("Elige una imagen PNG, JPG o WebP de hasta 8 MB."); return;
    }
    setError(""); setFile(file); choose(URL.createObjectURL(file));
  }
  async function insert() {
    if (!file) { onSelect({src:selected,alt:alt.trim()}); setOpen(false); return; }
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/guide-images", { method:"POST", headers:{"Content-Type":file.type}, body:file, signal:AbortSignal.timeout(35000) });
      if (!response.ok) throw new Error();
      onSelect(RouteFigureSchema.parse({src:(await response.json()).src,alt:alt.trim()}));
      setOpen(false); choose(""); setFile(undefined);
    } catch { setError("No se pudo subir la imagen. Vuelve a intentarlo."); }
    finally { setBusy(false); }
  }
  const subjects = rows.filter(row => !filter.subject || row.subject === filter.subject);
  const units = subjects.filter(row => !filter.unit || row.unit === filter.unit);
  const matches = units.filter(row => (!filter.topic || row.topic === filter.topic) &&
    [row.subject,row.unit,row.topic,row.title].join(" ").toLowerCase().includes(filter.search.trim().toLowerCase()));
  const results = [...new Map(matches.map(row => [row.src,row])).values()];
  return <Dialog.Root open={open} onOpenChange={next => {
    if (file && busy) return;
    setOpen(next); setFile(undefined); choose("");
    if (next) { describe(""); void load(); }
  }}>
    <Dialog.Trigger type="button" className={styles.secondaryButton} title={label}><ImageSquare size={18}/>{label}</Dialog.Trigger>
    <Dialog.Portal><Dialog.Overlay className={styles.dialogOverlay}/>
      <Dialog.Content className={local.library} aria-describedby={undefined} data-editor-surface>
        <header><Dialog.Title>Imágenes</Dialog.Title><Dialog.Close aria-label="Cerrar"><X size={20}/></Dialog.Close></header>
        {selected ? <>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={selected} alt={alt}/>
          <label>Descripción de la imagen<span aria-hidden="true" className={local.required}>*</span><input required maxLength={500} value={alt} placeholder="Describe lo que se ve sin revelar la respuesta" onChange={e => describe(e.target.value)}/></label>
          {error && <p role="alert">{error}</p>}
          <footer><button type="button" className={styles.textButton} disabled={busy} onClick={() => { choose(""); setFile(undefined); describe(""); setError(""); }}>Volver</button>
            <button type="button" className={styles.primaryAction} disabled={busy || !alt.trim()} onClick={insert}>{busy ? "Subiendo…" : "Insertar imagen"}</button></footer>
        </> : <>
          <input type="search" aria-label="Buscar imágenes" placeholder="Buscar por título o tema" value={filter.search} onChange={e => setFilter({...filter,search:e.target.value})}/>
          <div className={local.filters}>{(["subject","unit","topic"] as const).map((key,i) => {
            const name = ["Materia","Unidad","Tema"][i];
            return <select key={key} aria-label={name} value={filter[key]} onChange={event => setFilter({...filter,...(i===0 && {unit:""}),topic:"",[key]:event.target.value})}>
              <option value="">{name}</option>
              {[...new Set([rows,subjects,units][i]!.map(row => row[key]))].map(value => <option key={value}>{value}</option>)}
            </select>;
          })}</div>
          {error && <p role="alert">{error} <button type="button" onClick={load}>Reintentar</button></p>}
          <div className={local.thumbnails}>{busy ? <p role="status">Cargando…</p> : !results.length && !error ? <p>Sin imágenes para mostrar.</p> : results.map(row =>
            <button type="button" key={row.src} onClick={() => choose(row.src)}>
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img loading="lazy" src={row.src+"?size=small"} alt=""/><strong>{row.title}</strong><small>{row.topic}</small>
            </button>)}</div>
          <footer><label className={styles.secondaryButton}><UploadSimple size={18}/>Subir del equipo<input type="file" disabled={busy} accept="image/png,image/webp,image/jpeg" onChange={e => {
            const file=e.target.files?.[0]; e.target.value=""; if(file) preview(file);
          }}/></label></footer>
        </>}
      </Dialog.Content>
    </Dialog.Portal>
  </Dialog.Root>;
}
