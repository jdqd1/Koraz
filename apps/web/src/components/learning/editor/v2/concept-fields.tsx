"use client";

import { conceptName, V2EditorSourceCatalogSchema, type RoutePackage, type AcademicResourceSchema } from "@cediah/contracts";
import { useEffect, useState } from "react";
import type { z } from "zod";
import ui from "./studio.module.css";

type Resource = z.infer<typeof AcademicResourceSchema>;
type Concept = NonNullable<RoutePackage["concepts"]>[number];
const resourceName = (r: Resource) => (r.kind === "quiz" ? "Cuestionario" : r.kind === "flashcards" ? "Flashcards" : "Guía") + " · " + r.title + (r.heading ? " / " + r.heading : "");
const identity = (r: Concept["resources"][number]) => r.contentId + "/" + r.sectionId;

function ResourcePicker({ concept, concepts, update }: { concept: Concept; concepts: Concept[]; update: (value: Concept) => void }) {
  const [title, rename] = useState(concept.title);
  const [q, setQuery] = useState(""), [items, results] = useState<Resource[]>([]);
  const [titles, remember] = useState<Record<string, string>>({});
  const [status, notify] = useState("");
  const term = (q || concept.title).trim();
  const endpoint = "/api/v2/editor/learning-paths/source-catalog?scope=resources&q=";
  useEffect(() => {
    const abort = new AbortController();
    const missing = [...new Set(concept.resources.filter(ref => !titles[identity(ref)]).map(ref => ref.contentId))];
    for (const id of missing) {
      void fetch(endpoint + id, { signal: abort.signal, cache: "no-store" }).then(response => response.json()).then(data => {
        const rows = V2EditorSourceCatalogSchema.parse(data).resources ?? [];
        if (!abort.signal.aborted) remember(previous => ({ ...previous, ...Object.fromEntries(concept.resources
          .filter(r => r.contentId === id).map(r => {
            const resource = rows.find(row => identity(row) === identity(r));
            return [identity(r), resource ? resourceName(resource) : "Recurso no disponible"];
          })) }));
      }).catch(() => {});
    }
    return () => abort.abort();
  }, [concept.resources, titles]);
  useEffect(() => {
    const abort = new AbortController();
    const timer = setTimeout(async () => {
      notify("Buscando…");
      try {
        const response = await fetch(endpoint + encodeURIComponent(term),
          { signal: abort.signal, cache: "no-store" });
        const rows = V2EditorSourceCatalogSchema.parse(await response.json()).resources ?? [];
        if (!abort.signal.aborted) {
          results(rows);
          remember(previous => ({ ...previous, ...Object.fromEntries(rows.map(r => [identity(r), resourceName(r)])) }));
          notify(rows.length ? "" : "Sin resultados. Prueba con otro término.");
        }
      } catch { if (!abort.signal.aborted) { results([]); notify("No se pudo consultar el catálogo."); } }
    }, 300);
    return () => { clearTimeout(timer); abort.abort(); };
  }, [term]);
  return <div className={ui.links}>
    <div className={ui.wrap}><input value={title} aria-label="Nombre del concepto" maxLength={120} onChange={event => rename(event.target.value)} />
      <button type="button" disabled={!conceptName(title) || concepts.some(c => conceptName(c.title) === conceptName(title))}
        onClick={() => update({ ...concept, title: title.trim() })}>Renombrar en la ruta</button></div>
    <input type="search" aria-label={"Buscar recursos para " + concept.title} maxLength={120} value={q} placeholder={concept.title} onChange={event => setQuery(event.target.value)} />
    {concept.resources.map((ref, index) => <button key={identity(ref)} type="button" onClick={() => update({ ...concept, resources: concept.resources.filter(r => r !== ref) })}>
      {titles[identity(ref)] ?? (ref.sectionId ? "Sección vinculada " : "Material vinculado ") + (index + 1)} ×</button>)}
    <span role="status">{status}</span>
    <div>{items.filter(r => !concept.resources.some(link => identity(r) === identity(link))).map(r =>
      <button type="button" disabled={concept.resources.length >= 8} key={identity(r)} onClick={() =>
        update({ ...concept, resources: [...concept.resources, { contentId: r.contentId, sectionId: r.sectionId }] })}>+ {resourceName(r)}</button>)}</div>
  </div>;
}

export function ConceptFields({ pkg, owner, activity, update }: {
  pkg: RoutePackage; owner: string; activity?: string; update: (pkg: RoutePackage) => void;
}) {
  const [q, setQuery] = useState(""), [editing, edit] = useState("");
  const objective = pkg.objectives.find(item => item.key === owner);
  const item = activity ? pkg.activities.find(a => a.key === activity) : objective;
  const ids = item?.conceptIds ?? [];
  const concepts = pkg.concepts ?? [];
  const current = concepts.find(c => c.id === editing);
  const inherited = activity && !ids.length ? objective?.conceptIds ?? [] : [];
  function assign(next: string[], list = concepts) {
    update({ ...pkg, concepts: list, ...(activity
      ? { activities: pkg.activities.map(a => a.key === activity ? { ...a, conceptIds: next } : a) }
      : { objectives: pkg.objectives.map(o => o.key === owner ? { ...o, conceptIds: next } : o) }) });
    setQuery("");
  }
  function add(title: string) {
    const name = conceptName(title);
    if (!name || ids.length >= 12) return;
    const existing = concepts.find(c => conceptName(c.title) === name);
    if (existing) { if (!ids.includes(existing.id)) assign([...ids, existing.id]); return; }
    if (concepts.length >= 500) return;
    const entry = { id: crypto.randomUUID(), title: title.trim(), resources: [] };
    assign([...ids, entry.id], [...concepts, entry]);
  }
  const full = !activity && !!ids.length && pkg.activities.some(a => a.objectiveKey === owner && new Set([...(a.conceptIds ?? []), ...ids]).size > 12);
  const selected = concepts.filter(c => ids.includes(c.id) || inherited.includes(c.id));
  const matches = concepts.filter(c => !ids.includes(c.id) && conceptName(c.title).includes(conceptName(q)));
  return <details className={ui.concepts}>
    <summary>Conceptos y recursos{selected.length ? " · " + selected.map(c => c.title).join(", ") : ""}</summary>
    {inherited.length > 0 && <small>Se heredan del objetivo hasta que asignes conceptos propios.</small>}
    <div className={ui.wrap}>{selected.map(c => <span key={c.id}><button type="button" aria-expanded={editing === c.id} onClick={() => edit(editing === c.id ? "" : c.id)}>
      {c.title} · {c.resources.length || "Vincular"}</button>
      {ids.includes(c.id) && <button type="button" aria-label={"Quitar " + c.title} onClick={() => { edit(""); assign(ids.filter(id => id !== c.id)); }}>×</button>}</span>)}</div>
    {current && <ResourcePicker concepts={concepts} key={current.id} concept={current} update={next => update({ ...pkg, concepts: concepts.map(c => c.id === next.id ? next : c) })} />}
    <div className={ui.wrap}><input aria-label="Buscar o añadir concepto" maxLength={120} value={q} placeholder="Buscar o añadir concepto" onChange={e => setQuery(e.target.value)}
      onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); add(q); } }} />
      <button type="button" onClick={() => add(q)} disabled={!q.trim() || ids.length >= 12}>Añadir</button></div>
    <div className={ui.wrap}>{matches.slice(0, 6).map(c => <button type="button" key={c.id} onClick={() => add(c.title)}>+ {c.title}</button>)}</div>
    {!activity && ids.length > 0 && <button type="button" disabled={full} title={full ? "Máximo de 12 conceptos por pregunta" : undefined} onClick={() => update({ ...pkg, activities: pkg.activities.map(a => a.objectiveKey === owner
      ? { ...a, conceptIds: [...new Set([...(a.conceptIds ?? []), ...ids])] } : a) })}>Aplicar también a preguntas con conceptos propios</button>}
  </details>;
}
