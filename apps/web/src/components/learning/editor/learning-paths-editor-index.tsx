"use client";

import { conceptName, type LearningPathDetail, type LearningPathStatus, type V2EditorPathSummary } from "@cediah/contracts";
import { CaretDown, DotsThree, MagnifyingGlass, Path, Plus, SpinnerGap } from "@phosphor-icons/react";
import Link, { useLinkStatus } from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";
import { Directory } from "./directory";
import { editorApi } from "./editor-api";
import { editorDraftFromDetail, makeSlug } from "./editor-model";
import { EditorAlertDialog } from "./editor-dialog";
import { RoutePreview } from "./route-preview";
import { createEditorV2Api } from "./v2/editor-api";
import styles from "./route-editor.module.css";
import ui from "./v2/studio.module.css";

const labels: Record<LearningPathStatus, string> = {
  approved: "Aprobada", archived: "Archivada", changes_requested: "Cambios solicitados",
  draft: "Borrador", in_review: "En revisión", published: "Publicada",
};
const dateFormat = new Intl.DateTimeFormat("es-VE", { day: "numeric", month: "short", year: "numeric", timeZone: "America/Caracas" });
const actions = { archive: "Archivar", restore: "Desarchivar", trash: "Eliminar", recover: "Recuperar" };
type Action = keyof typeof actions;
type Row = V2EditorPathSummary & { legacy?: LearningPathDetail };

function OpeningRoute({ label }: { label?: string }) {
  const { pending } = useLinkStatus();
  if (!pending) return label ?? null;
  return <span className={ui.opening} role="status"><SpinnerGap size={18} aria-hidden />Abriendo ruta…</span>;
}

function legacyRow(path: LearningPathDetail): Row {
  return { pathId: path.id, versionId: path.version.id, editVersion: path.version.editVersion,
    title: path.title, topicTitle: path.topic.title, unitCount: path.version.units.length,
    activityCount: path.version.units.reduce((n, u) => n + u.steps.length, 0),
    objectiveCount: path.version.units.reduce((n, u) => n + u.objectives.length, 0),
    status: path.version.status, versionNumber: path.version.number, updatedAt: path.updatedAt,
    archivedAt: path.archivedAt, trashedAt: path.trashedAt, legacy: path };
}

export function duplicateLegacy(path: LearningPathDetail) {
  const draft = editorDraftFromDetail(path);
  draft.title = ("Copia de " + path.title).slice(0, 200);
  draft.slug = makeSlug(draft.title, crypto.randomUUID());
  const ids = new Map(draft.definition.units.flatMap(u => u.objectives.map(o => [o.id, crypto.randomUUID()] as const)));
  const remap = (key: string) => ids.get(key) ?? key;
  for (const unit of draft.definition.units) {
    unit.id = crypto.randomUUID();
    for (const objective of unit.objectives) objective.id = remap(objective.id);
    for (const step of unit.steps) {
      step.id = crypto.randomUUID();
      step.objectiveIds = step.objectiveIds.map(remap);
      for (const option of step.options) {
        option.id = crypto.randomUUID();
        option.rewardIdentity = crypto.randomUUID();
        for (const mapping of option.config.objectiveMappings) mapping.objectiveIds = mapping.objectiveIds.map(remap);
      }
    }
  }
  return draft;
}

export function LearningPathsEditorIndex({ canArchive = false, paths, v2Paths = [], v2Unavailable = false, modern = false, organizeRoute }: {
  canArchive?: boolean; paths: LearningPathDetail[]; v2Paths?: V2EditorPathSummary[]; v2Unavailable?: boolean; modern?: boolean; organizeRoute?: ReturnType<typeof createEditorV2Api>["organize"];
}) {
  const router = useRouter();
  const [organizing, setOrganizing] = useState(false);
  const [query, search] = useState(""), [status, filter] = useState("all"), [sort, order] = useState("updated");
  const [message, notify] = useState(""), [busy, lock] = useState(false);
  const [target, confirm] = useState<{ row: Row; action: Action } | null>(null);
  const trigger = useRef<HTMLElement>(null);
  const [changes, change] = useState<Record<string, Pick<Row, "archivedAt" | "trashedAt">>>({});
  const rows: Row[] = [...v2Paths, ...paths.map(legacyRow)].map(row => ({ ...row, ...changes[row.pathId] }));
  const visible = rows.filter(row => {
    const state = row.trashedAt ? "trash" : row.archivedAt ? "archived" : row.status;
    return (status === "all" ? state !== "trash" : state === status) && conceptName(row.title + " " + row.topicTitle).includes(conceptName(query));
  }).sort((a, b) => (sort === "updated" ? (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") :
    sort === "topic" ? a.topicTitle.localeCompare(b.topicTitle, "es") : 0) || a.title.localeCompare(b.title, "es"));
  async function organize() {
    if (!target || busy) return;
    const { row, action } = target;
    if (!row.versionId || !row.editVersion) return;
    lock(true);
    const result = await (organizeRoute ?? createEditorV2Api().organize)(row.pathId, { action, versionId: row.versionId,
      expectedVersion: row.editVersion, archivedAt: row.archivedAt, trashedAt: row.trashedAt ?? null });
    if (result.ok) {
      change(prev => ({ ...prev, [row.pathId]: result.value }));
      notify(action === "trash" ? "Ruta en la papelera." : action === "recover" ? "Ruta recuperada en Archivadas." : "Estado actualizado.");
      router.refresh();
    } else notify(result.status === 403 ? "No tienes permiso para cambiar esta ruta." : "No se pudo cambiar la ruta. Actualiza y vuelve a intentarlo.");
    lock(false); confirm(null);
  }
  async function editPublished(row: Row) {
    if (busy || !row.editVersion) return;
    lock(true); notify("Abriendo borrador…");
    try {
      const result = row.legacy
        ? await editorApi.createVersion(row.pathId, "")
        : await createEditorV2Api().version(row.pathId, { expectedVersion: row.editVersion, releaseNotes: "" }, crypto.randomUUID());
      if (result.ok || result.status === 409) {
        router.push("/panel/rutas/" + row.pathId);
        return;
      }
      notify(result.status === 403 ? "No tienes permiso para editar esta ruta." : "No se pudo abrir el borrador. Vuelve a intentarlo.");
    } finally { lock(false); }
  }
  async function duplicate(row: Row) {
    lock(true); notify("Creando copia…");
    try {
      if (row.legacy) {
        const copy = await editorApi.create(duplicateLegacy(row.legacy));
        if (copy.ok) return router.push("/panel/rutas/" + copy.value.id);
      } else {
        const api = createEditorV2Api(), source = await api.get(row.pathId);
        if (source.ok) {
          const { definition, bindings } = source.value.route;
          const id = crypto.randomUUID();
          const title = ("Copia de " + definition.route.title).slice(0, 200);
          const copy = await api.create({ bindings, package: { ...definition, packageKey: "route-" + id,
            revision: 1, route: { ...definition.route, title, slug: makeSlug(title, id) } } }, id);
          if (copy.ok) return router.push("/panel/rutas/" + copy.value.pathId);
        }
      }
      notify("No se pudo duplicar la ruta. Revisa sus recursos y permisos.");
    } finally { lock(false); }
  }
  return <section className={styles.editor} data-editor-surface onKeyDown={event => {
    if (event.key !== "Escape") return;
    const menu = (event.target as HTMLElement).closest("details[open]");
    menu?.removeAttribute("open");
    menu?.querySelector("summary")?.focus();
  }}>
    <header className={ui.top}><h1>Rutas de aprendizaje</h1>
      <button type="button" className={styles.textButton} aria-pressed={organizing} onClick={() => { if (organizing) router.refresh(); setOrganizing(!organizing); }}>
        {organizing ? "Volver a las rutas" : "Organizar catálogo"}
      </button>
      <div className={ui.create}>
      <Link className={styles.primaryAction} href={modern ? "/panel/rutas/nueva?mode=v2" : "/panel/rutas/nueva"}><Plus size={18} /> Crear ruta</Link>
      <details className={ui.menu} onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}>
        <summary aria-label="Más opciones de creación"><CaretDown size={16} weight="bold" aria-hidden /></summary>
        <div><Link href="/panel/rutas/nueva?mode=import">Importar ruta</Link>
          {modern && <Link href="/panel/rutas/nueva">Crear con materiales</Link>}</div>
      </details>
      </div>
    </header>
    <div className={ui.catalog}>
    {organizing ? <Directory paths={rows.map(row => ({ id: row.pathId, title: row.title }))} /> : <>
    <div className={ui.filters}>
      <label className={ui.search}><MagnifyingGlass size={18} /><input type="search" aria-label="Buscar rutas" placeholder="Buscar por ruta o tema" value={query} onChange={event => search(event.target.value)} /></label>
      <select aria-label="Filtrar por estado" value={status} onChange={event => filter(event.target.value)}><option value="all">Estado</option>
        {Object.entries(labels).map(([key, title]) => <option key={key} value={key}>{title}</option>)}<option value="trash">Papelera</option></select>
      <select aria-label="Ordenar por" value={sort} onChange={event => order(event.target.value)}><option value="updated">Recientes</option><option value="title">Nombre</option><option value="topic">Tema</option></select>
    </div>
    {message && <p className={ui.feedback} role="status">{message}</p>}
    {v2Unavailable && <p className={ui.feedback} role="status">No pudimos cargar todas tus rutas. Actualiza la página para volver a intentarlo.</p>}
    {!visible.length ? <p className={styles.emptyState}>{rows.length ? "No hay rutas con estos filtros." : "Aún no hay rutas"}</p> :
    <ul className={ui.list}>{visible.map(row => {
      const href = "/panel/rutas/" + row.pathId;
      const available: Action[] = !row.versionId ? [] : row.trashedAt ? ["recover"] : [
        ...canArchive ? [row.archivedAt ? "restore" as const : "archive" as const] : [], "trash"];
      const editable = canArchive || (row.versionNumber === 1 && row.status !== "published");
      return <li className={ui.row} key={row.pathId}>
        <Link href={href} prefetch={false} className={ui.name}>
          <span className={ui.icon}><Path size={23} aria-hidden /></span>
          <span className={ui.details}><strong>{row.title}</strong>
          <OpeningRoute />
          <small>{row.topicTitle} · {row.objectiveCount == null ? row.unitCount + " unidades" :
            row.objectiveCount + (row.objectiveCount === 1 ? " objetivo" : " objetivos") + " · " + row.activityCount + (row.activityCount === 1 ? " actividad" : " actividades")}</small></span></Link>
        {row.updatedAt && <time className={ui.date} dateTime={row.updatedAt}>{dateFormat.format(new Date(row.updatedAt))}</time>}
        <span className={ui.status} data-state={row.trashedAt || row.archivedAt ? undefined : row.status}>{row.trashedAt ? "Papelera" : row.archivedAt ? "Archivada" : row.status === "draft" && row.versionNumber > 1 ? "Borrador de ruta publicada" : labels[row.status]}</span>
        <details className={ui.menu}
          onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false; }}>
          <summary aria-label={"Acciones de " + row.title}><DotsThree size={24} weight="bold" /></summary>
          <div>
            {!row.trashedAt && <>{row.status === "published" && row.editVersion ?
                <button type="button" disabled={busy} onClick={() => void editPublished(row)}>Editar ruta</button> :
                <Link href={href}><OpeningRoute label="Editar ruta" /></Link>}
              {row.legacy ? <RoutePreview draft={editorDraftFromDetail(row.legacy)} /> : <Link href={href + "?view=preview"}><OpeningRoute label="Vista previa" /></Link>}
              <button type="button" disabled={busy} onClick={() => void duplicate(row)}>Duplicar</button>
              {!row.legacy && <Link href={href + "?view=review"}><OpeningRoute label="Revisar y publicar" /></Link>}</>}
            {available.map(action => <button key={action} type="button" aria-label={actions[action] + " ruta " + row.title}
              disabled={!editable || busy || !row.versionId} onClick={event => { trigger.current = event.currentTarget.closest("details")?.querySelector("summary") ?? event.currentTarget; confirm({ row, action }); }}>{actions[action]}</button>)}
          </div>
        </details>
      </li>;
    })}</ul>}</>}
    </div>
    <EditorAlertDialog open={!!target} returnFocusRef={trigger} onOpenChange={open => { if (!open && !busy) confirm(null); }}
      title={target ? actions[target.action] + " «" + target.row.title + "»" : "Cambiar estado"}
      description={target?.action === "trash" ? "Podrás recuperar la ruta desde la papelera. Las versiones y el progreso se conservan." :
        target?.action === "restore" ? "Si tiene una versión publicada, volverá a estar disponible." : "La ruta quedará archivada. Se conservan las inscripciones y el progreso."}
      confirmLabel={busy ? "Guardando…" : target ? actions[target.action] : "Continuar"} onConfirm={() => void organize()} />
  </section>;
}
