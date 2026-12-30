"use client";

import { useEffect, useState } from "react";
import { V2EditorSourceCatalogSchema, type RoutePackage } from "@cediah/contracts";
import type { z } from "zod";
import { nextLocalKeyV2, type EditorV2Draft } from "./editor-model";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";

export type SourceCatalogV2 = z.infer<typeof V2EditorSourceCatalogSchema>;
export function useSourceCatalogV2() {
  const [catalog, setCatalog] = useState<SourceCatalogV2>({ items: [], topics: [], nextCursor: null });
  const [query, setQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [request, setRequest] = useState({ q: "", cursor: "", sequence: 0 });
  useEffect(() => {
    const abort = new AbortController();
    const search = new URLSearchParams({ limit: "24", q: request.q });
    if (request.cursor) search.set("cursor", request.cursor);
    // Reads stay separate from the saved draft; failures never clear existing bindings.
    void fetch(`/api/v2/editor/learning-paths/source-catalog?${search}`, { cache: "no-store", credentials: "same-origin", signal: abort.signal }).then(async (response) => {
      if (!response.ok) throw new Error("catalog");
      const parsed = V2EditorSourceCatalogSchema.parse(await response.json());
      if (!abort.signal.aborted) { setCatalog((current) => ({ ...parsed, items: request.cursor ? [...current.items, ...parsed.items.filter((item) => !current.items.some((entry) => entry.sourceContentId === item.sourceContentId))] : parsed.items })); setError(""); }
    }).catch(() => { if (!abort.signal.aborted) setError("No se pudo cargar el catálogo. Los vínculos guardados se conservan."); }).finally(() => { if (!abort.signal.aborted) setLoading(false); });
    return () => abort.abort();
  }, [request]);
  function load(cursor = "") { setLoading(true); setError(""); setRequest((current) => ({ q: cursor ? current.q : query.trim(), cursor, sequence: current.sequence + 1 })); }
  return { catalog, query, setQuery, loading, error, search: () => load(), more: () => load(catalog.nextCursor ?? ""), retry: () => load() };
}
export function bindCatalogSourceV2(draft: EditorV2Draft, sourceKey: string, item: SourceCatalogV2["items"][number]): EditorV2Draft | null {
  if (!item.revision || !draft.package.sources.some((source) => source.key === sourceKey)) return null;
  const previous = draft.bindings.sources.find((binding) => binding.key === sourceKey);
  const changedDocument = previous?.resourceRevisionId !== item.revision.resourceRevisionId;
  return { ...draft, package: { ...draft.package, sources: draft.package.sources.map((source) => source.key !== sourceKey ? source : { ...source, title: source.title || item.title, citation: changedDocument ? item.title : source.citation || item.title, documentSha256: item.revision!.documentSha256, ...(changedDocument ? { locator: { heading: "", sectionPath: [], page: null }, excerpt: "", verification: "provided" as const, checkedAt: null } : {}) }) }, bindings: { ...draft.bindings, sources: [...draft.bindings.sources.filter((binding) => binding.key !== sourceKey), { key: sourceKey, sourceContentId: item.sourceContentId, resourceRevisionId: item.revision.resourceRevisionId }] } };
}
export function sourceDeletionBlockV2(pkg: RoutePackage, key: string) {
  return pkg.objectives.some((item) => item.sourceKeys.includes(key)) || pkg.assets.some((item) => item.sourceKeys.includes(key)) || pkg.activities.some((item) => item.sourceKeys.includes(key) || item.feedback.sourceKeys.includes(key)) ? "Esta fuente está vinculada a objetivos, actividades o recursos visuales. Retira esos vínculos antes de eliminarla." : null;
}
export function sourceBindingIssuesV2(draft: EditorV2Draft) {
  return draft.package.sources.flatMap((source, index) => {
    const binding = draft.bindings.sources.find((item) => item.key === source.key);
    if (source.kind === "reference" && !binding) {
      if (!source.url) return [{ path: `package.sources.${index}.url`, message: "Aporta un enlace HTTPS de la referencia." }];
      if (source.verification !== "verified") return [{ path: `package.sources.${index}.verification`, message: "La referencia externa necesita verificación editorial." }];
      return [];
    }
    return source.kind === "guide" && (!binding?.sourceContentId || !binding.resourceRevisionId) ? [{ path: `package.sources.${index}.binding`, message: "Selecciona una guía con revisión vigente." }] : [];
  });
}
import type { FormPropsV2 } from "./sources-fields";

export function SourcesV2({ draft, disabled, onChange, catalog, loading, error, search, more, query, setQuery }: FormPropsV2 & ReturnType<typeof useSourceCatalogV2>) {
  const pkg = draft.package;
  function add(item: SourceCatalogV2["items"][number]) {
    if (!item.revision) return;
    const key = nextLocalKeyV2("guia", pkg.sources.map(source => source.key));
    const next = bindCatalogSourceV2({ ...draft, package: { ...pkg, sources: [...pkg.sources, {
      key, kind: "guide", title: item.title, citation: "", locator: { heading: "", sectionPath: [], page: null },
      documentSha256: item.revision.documentSha256, excerpt: "", url: null, verification: "provided", checkedAt: null,
    }] } }, key, item);
    if (next) onChange(next);
  }
  function remove(key: string) {
    const omit = (keys: string[]) => keys.filter(id => id !== key);
    onChange({ ...draft, bindings: { ...draft.bindings, sources: draft.bindings.sources.filter(item => item.key !== key) },
      package: { ...pkg, sources: pkg.sources.filter(item => item.key !== key),
        objectives: pkg.objectives.map(item => ({ ...item, sourceKeys: omit(item.sourceKeys) })),
        assets: pkg.assets.map(item => ({ ...item, sourceKeys: omit(item.sourceKeys) })),
        activities: pkg.activities.map(item => ({ ...item, sourceKeys: omit(item.sourceKeys),
          feedback: { ...item.feedback, sourceKeys: omit(item.feedback.sourceKeys) } })) } });
  }
  return <fieldset disabled={disabled} className={styles.fieldset}>
    <legend>Guías relacionadas</legend>
    <div className={local.stack}>
      {pkg.sources.filter(source => source.kind === "guide").map(source => <div key={source.key}>{source.title}
        <button type="button" className={styles.textButton} onClick={() => remove(source.key)}>Quitar</button></div>)}
      <input aria-label="Buscar guías" placeholder="Buscar guías de Koraz" type="search" value={query} maxLength={120}
        onChange={event => setQuery(event.target.value)} onKeyDown={event => { if (event.key === "Enter") { event.preventDefault(); search(); } }} />
      <button type="button" className={styles.secondaryButton} disabled={loading} onClick={search}>{loading ? "Buscando…" : "Buscar"}</button>
      {!loading && !error && !catalog.items.length && <p>Sin resultados.</p>}
      {catalog.items.filter(item => !draft.bindings.sources.some(binding => binding.sourceContentId === item.sourceContentId)).map(item =>
        <button type="button" className={styles.textButton} key={item.sourceContentId} onClick={() => add(item)} disabled={!item.revision || pkg.sources.length >= 200}>
          {item.title} · {item.revision ? "Añadir" : "Sin revisión disponible"}
        </button>)}
      {catalog.nextCursor && <button type="button" disabled={loading} onClick={more}>Más guías</button>}
    </div>
  </fieldset>;
}
