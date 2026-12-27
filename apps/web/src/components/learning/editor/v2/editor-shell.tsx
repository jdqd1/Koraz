"use client";

import Link from "next/link";
import { formatPlatformDateTime } from "@/lib/date-time";
import { AlertDialog, Tabs } from "radix-ui";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { analyzeRouteGraph, type V2BoundRouteDefinition } from "@cediah/contracts";
import { editorStatusLabels } from "../editor-workflow";
import { editorV2Sections, type EditorV2Draft, type EditorV2Section } from "./editor-model";
import type { EditorV2Api } from "./editor-api";
import { serializeEditorV2 } from "./editor-serialization";
import { useRouteEditorV2 } from "./use-route-editor";
import { Studio } from "./studio";
import { planRemoval, type RemovalTarget } from "./studio-model";
import { PreviewV2 } from "./preview";
import ui from "./studio.module.css";
import { RouteBasicsV2, RouteTitleV2 } from "./route-basics";
import { ActivityEditorV2 } from "./activity-editor";
import { AssessmentEditorV2 } from "./assessment-editor";
import { ReviewWorkflowV2 } from "./review-workflow";
import { ImportWizardV2 } from "./import-wizard";
import { activitySaveIssuesV2, type ActivityPresetV2 } from "./activity-model";
import { sourceBindingIssuesV2 } from "./sources";
import { ArrowCounterClockwise, ArrowLeft, FloppyDisk, DownloadSimple } from "@phosphor-icons/react";
import { focusFieldIssueV2, normalizeFieldPathV2 } from "./sources-fields";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";

function fieldIssueLabel(path: string, draft: EditorV2Draft) {
  const activity = /package\.activities\.(\d+)/.exec(path);
  if (activity) return `Actividad ${draft.package.activities[Number(activity[1])]?.prompt || Number(activity[1]) + 1}: revisa el campo marcado.`;
  const owner = /package\.(sources|objectives)\.(\d+)\.(.+)/.exec(path);
  if (owner) {
    const labels: Record<string, string> = { title: "el nombre", verb: "el verbo", criticality: "la criticidad", required: "si es requerido", unitKey: "la unidad", prerequisiteKeys: "los prerrequisitos", sourceKeys: "las fuentes", citation: "la cita bibliográfica", "locator.heading": "la sección", "locator.page": "la página", "locator.sectionPath": "la ruta de secciones", documentSha256: "la guía y revisión o el documento de referencia", binding: "la guía y revisión", excerpt: "el fragmento", url: "el enlace HTTPS", verification: "el estado bibliográfico", checkedAt: "la fecha de comprobación" };
    const index = Number(owner[2]);
    const object = owner[1] === "sources" ? draft.package.sources[index] : draft.package.objectives[index];
    const field = owner[3]!.replace(/\.\d+$/, "");
    return `${owner[1] === "sources" ? "Fuente" : "Objetivo"} ${object?.title || index + 1}: revisa ${labels[field] ?? "este campo"}.`;
  }
  if (path === "package.route.title") return "Completa el título de la ruta.";
  if (path === "package.route.summary") return "Completa la descripción de la ruta.";
  if (path.startsWith("package.objectives")) return "Revisa los objetivos de la ruta.";
  if (path.startsWith("package.units") || path.startsWith("package.activities")) return "Revisa las unidades y actividades del recorrido.";
  if (path.startsWith("package.assessments") || path.startsWith("package.reviewPlan")) return "Revisa la evaluación y el repaso.";
  return "Revisa los datos y las fuentes antes de guardar.";
}

export function EditorShellV2(props: {
  view?: string; actorUserId: string; route?: V2BoundRouteDefinition; draft?: EditorV2Draft;
  transport?: EditorV2Api; replaceUrl?: (href: string) => void;
  canReview?: boolean; canPublish?: boolean;
}) {
  const editor = useRouteEditorV2(props);
  const [preview, setPreview] = useState(props.view === "preview");
  const { state, controller } = editor;
  const version = state.confirmed?.pathVersionId;
  const [undoStack, setUndoStack] = useState({ version, drafts: [] as EditorV2Draft[] });
  // Never undo into the previous published version after opening a new draft.
  const history = undoStack.version === version ? undoStack.drafts : [];
  const lastAuto = useRef(-1);
  const busy = state.operation !== "idle";
  const [showImport, setShowImport] = useState(false);
  const disabled = (busy && state.operation !== "autosaving") || showImport || !controller.canEdit() || Boolean(editor.recoveryCandidate);
  const [showErrors, setShowErrors] = useState(false);
  const [copyDownloaded, setCopyDownloaded] = useState(false);
  const surfaceRef = useRef<HTMLElement>(null);
  const importTrigger = useRef<HTMLButtonElement>(null);
  const pendingFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (pendingFocus.current) {
      const path = pendingFocus.current;
      pendingFocus.current = null;
      requestAnimationFrame(() => focusFieldIssueV2(surfaceRef.current, path));
    }
  });
  const pkg = state.draft.package;
  const [unitKey, setUnitKey] = useState("");
  const [expandedUnits, setExpandedUnits] = useState<Record<string, boolean>>({});
  function selectUnit(key: string, expanded = true) {
    if (expanded) setUnitKey(key);
    setExpandedUnits(prev => prev[key] === expanded ? prev : { ...prev, [key]: expanded });
  }
  const [folded, fold] = useState<string[]>([]);
  const [lastPreset, setLastPreset] = useState<ActivityPresetV2>("single_choice");
  const [assessmentKey, setAssessmentKey] = useState<string | null>("");
  const [showActivities, setShowActivities] = useState(false);
  const [activityKey, selectActivity] = useState("");
  const [removal, setRemoval] = useState<RemovalTarget | null>(null);
  const plan = removal && planRemoval(pkg, removal);
  const onRemove = disabled ? undefined : setRemoval;
  const removedObjectives = plan ? pkg.objectives.length - plan.next.objectives.length : 0;
  const removedActivities = plan ? pkg.activities.length - plan.next.activities.length : 0;
  const unit = pkg.units.find(item => item.activityKeys.includes(activityKey))
    ?? pkg.units.find(item => item.key === unitKey) ?? pkg.units.at(0);
  function switchView() {
    setShowActivities(!showActivities);
    requestAnimationFrame(() => {
      const surface = surfaceRef.current;
      surface?.querySelector<HTMLButtonElement>('[data-unit-view] [aria-pressed="true"]')?.focus();
      if (showActivities && window.matchMedia("(min-width: 1001px)").matches) {
        surface?.querySelector("button[data-selected=true]")?.scrollIntoView({ block: "nearest" });
      }
    });
  }
  function openActivity(key: string) {
    selectActivity(key);
    if (!key) return;
    if (unit) selectUnit(unit.key);
    setShowActivities(true);
    requestAnimationFrame(() => surfaceRef.current?.querySelector<HTMLTextAreaElement>("[data-activity-form] textarea")?.focus());
  }
  const mobileStepLabels = ["Detalles", "Unidades", "Evaluación y repaso", "Publicar"];
  const saveNotice = ["", "Cambios sin guardar. La revisión anterior ya no acredita esta copia.", "Borrador confirmado por el servidor."].includes(state.notice) ? "" : state.notice;
  const published = state.confirmed?.status === "published";
  const saveStatus = busy ? state.operation === "loading" ? "Procesando…" : "Guardando…" : disabled ? "Solo lectura" : state.dirty ? "Sin guardar" : "Borrador al día";
  const serialized = showErrors ? serializeEditorV2(state) : null;
  const graphIssues = showErrors ? analyzeRouteGraph(pkg).issues : [];
  const bindingIssues = showErrors ? sourceBindingIssuesV2(state.draft) : [];
  const activityIssues = showErrors ? activitySaveIssuesV2(pkg) : [];
  const errors = showErrors ? [...(serialized && !serialized.ok ? serialized.issues : []), ...graphIssues, ...bindingIssues, ...activityIssues].filter((issue, index, all) => all.findIndex((item) => normalizeFieldPathV2(item.path) === normalizeFieldPathV2(issue.path)) === index) : [];
  function editDraft(draft: EditorV2Draft) {
    setCopyDownloaded(false);
    setUndoStack({ version, drafts: [...history.slice(-15), state.draft] });
    controller.edit(draft);
  }
  function undo() {
    const previous = history.at(-1);
    setUndoStack({ version, drafts: history.slice(0, -1) });
    if (previous) controller.edit(previous);
  }
  useEffect(() => {
    if (busy || disabled || !controller.canSave() || !state.dirty || !state.localRevision || lastAuto.current === state.localRevision ||
        editor.pendingNavigation || (!state.confirmed && !pkg.activities.length)) return;
    const timer = setTimeout(() => {
      if (controller.getSnapshot() !== state || !serializeEditorV2(state).ok || analyzeRouteGraph(pkg).issues.length ||
          sourceBindingIssuesV2(state.draft).length || activitySaveIssuesV2(pkg).length) return;
      lastAuto.current = state.localRevision;
      void controller.save(true);
    }, 1800);
    return () => clearTimeout(timer);
  }, [busy, controller, disabled, editor.pendingNavigation, pkg, state]);
  function locate(path: string) {
    const normalized = normalizeFieldPathV2(path);
    if (!path) { pendingFocus.current = "review.note"; controller.dispatch({ type: "section", section: "review" }); return; }
    if (normalized.startsWith("package.activities") || normalized.startsWith("activity.")) setShowActivities(true);
    if (normalized.startsWith("package.units") || normalized.startsWith("package.objectives")) setShowActivities(false);
    const target = /^package\.(objectives|units)\.(\d+)/.exec(normalized);
    if (target) {
      const index = Number(target[2]);
      const key = target[1] === "units" ? pkg.units[index]?.key : pkg.objectives[index]?.unitKey;
      if (key) { selectUnit(key); selectActivity(""); }
    }
    if (target?.[1] === "objectives" && normalized !== target[0] && !normalized.endsWith(".title")) {
      const objective = pkg.objectives[Number(target[2])];
      if (objective) fold(prev => prev.filter(key => key !== objective.key));
    }
    const assessment = /^package\.assessments\.(\d+)/.exec(normalized);
    if (assessment) setAssessmentKey(pkg.assessments[Number(assessment[1])]?.key ?? "");
    if (normalized.startsWith("package.reviewPlan")) setAssessmentKey(null);
    const activityTarget = /^package\.activities\.(\d+)/.exec(normalized);
    if (activityTarget) {
      const id = pkg.activities[Number(activityTarget[1])]?.key;
      const owner = id && pkg.units.find(item => item.activityKeys.includes(id));
      if (owner) { selectUnit(owner.key); selectActivity(id); }
    }
    pendingFocus.current = target && target[0] === normalized ? `${normalized}.title` : path;
    controller.dispatch({ type: "section", section: normalized.startsWith("package.assessments") || normalized.startsWith("package.reviewPlan") || normalized.startsWith("assessment.") ? "assessment" : normalized.startsWith("package.editorial") || normalized.startsWith("package.assets") || normalized.startsWith("review.") ? "review"
      : /^(bindings\.|package\.(sources|route|concepts))/.test(normalized) && normalized !== "package.route.title" ? "details" : "sources" });
  }
  async function save() { setShowErrors(true); const blocking = [...analyzeRouteGraph(pkg).issues, ...sourceBindingIssuesV2(state.draft), ...activitySaveIssuesV2(pkg)]; if (blocking.length) { locate(blocking[0]!.path); return; } if (await controller.save()) setShowErrors(false); }
  function download() { editor.downloadDraft(); setCopyDownloaded(true); }
  return <section aria-label="Editor de ruta" ref={surfaceRef} onKeyDown={event => {
      if (!(event.ctrlKey || event.metaKey) || disabled) return;
      if (event.key.toLowerCase() === "s") { event.preventDefault(); void save(); }
      if (event.key.toLowerCase() === "z" && !(event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)) { event.preventDefault(); undo(); }
    }} className={`${styles.editor} ${local.editor} ${ui.shell}`} data-editor-surface data-engine-version="guided-v2" data-current-section={state.section}>
    <Tabs.Root activationMode="manual" className={local.workspace} value={state.section} onValueChange={(section) => {
      controller.dispatch({ type: "section", section: section as EditorV2Section });
      window.scrollTo({ top: 0, behavior: "instant" });
    }}>
      <header className={local.header}>
        <div className={local.headerTitle}>
          <Link className={local.iconButton} title="Volver a rutas de aprendizaje" aria-label="Volver a rutas de aprendizaje" href="/panel/rutas"><ArrowLeft size={18} aria-hidden /></Link>
          <RouteTitleV2 draft={state.draft} disabled={disabled || preview} onChange={editDraft} issues={errors} preserveSlug={Boolean(state.confirmed)} />
          {state.confirmed && (state.confirmed.trashedAt || state.confirmed.archivedAt || state.confirmed.status !== "draft") &&
            <span className={local.statusBadge}>{state.confirmed.trashedAt ? "Papelera" : state.confirmed.archivedAt ? "Archivada" : editorStatusLabels[state.confirmed.status]}</span>}
        </div>
        {!preview && <Tabs.List aria-label="Secciones del editor de rutas" className={ui.tabs}>
          {editorV2Sections.map((section, index) => <Tabs.Trigger className={local.step} aria-label={section.label} key={section.key} value={section.key}><strong><span className={local.desktopLabel}>{section.label}</span><span className={local.mobileLabel}>{mobileStepLabels[index]}</span></strong></Tabs.Trigger>)}
        </Tabs.List>}
        <div className={local.headerTools}>
          <div className={local.saveStatus} aria-live="polite" data-dirty={state.dirty} title={state.confirmedAt ? `Último guardado: ${formatPlatformDateTime(state.confirmedAt)} (hora de Venezuela)` : saveStatus}><strong>{saveStatus}</strong></div>
          <button ref={importTrigger} aria-label="Importar archivo de ruta" title="Importar archivo de ruta" className={local.iconButton} disabled={busy || Boolean(editor.recoveryCandidate)} type="button" onClick={() => setShowImport(true)}><DownloadSimple size={18} aria-hidden /></button>
          <button className={local.iconButton} type="button" aria-label="Deshacer" title="Deshacer" disabled={disabled || !history.length} onClick={undo}><ArrowCounterClockwise size={18} aria-hidden /></button>
          <button className={styles.primaryAction} aria-label={state.operation === "saving" ? "Guardando…" : "Guardar borrador"} title="Guardar borrador" disabled={busy || showImport || !controller.canSave() || Boolean(editor.recoveryCandidate) || Boolean(state.confirmed && !state.dirty)} onClick={() => void save()} type="button">
            <FloppyDisk size={18} className={local.mobileIcon} aria-hidden /><span className={local.desktopLabel}>Guardar</span>
          </button>
        </div>
      </header>
    {errors.length ? <section className={styles.recoveryBanner} aria-live="polite"><div><strong>Revisa estos campos</strong><ul>{errors.map((issue, index) => <li key={`${issue.path}:${index}`}>{fieldIssueLabel(normalizeFieldPathV2(issue.path), state.draft)} <button className={styles.textButton} type="button" onClick={() => locate(issue.path)}>Ir al campo</button></li>)}</ul></div></section> : null}
    {editor.recoveryCandidate ? <section aria-live="polite" className={styles.recoveryBanner}><div><strong>{editor.recoveryConflict ? "Hay una copia local de otra revisión" : "Hay cambios de esta pestaña sin guardar"}</strong><p>{editor.recoveryConflict ? "Descarga la copia para conservarla; no se aplicará sobre la nueva revisión." : "Puedes recuperar esta copia o descartarla."}</p></div><div className={styles.inlineActions}>{editor.recoveryConflict ? <button className={styles.secondaryButton} onClick={() => editor.downloadDraft(editor.recoveryCandidate!)} type="button">Descargar copia local</button> : <button className={styles.primaryAction} disabled={busy} onClick={editor.recover} type="button">Recuperar</button>}<button className={styles.textButton} disabled={busy} onClick={editor.discardRecovery} type="button">Descartar</button></div></section> : null}
    {state.conflict ? <section aria-live="polite" className={styles.conflictBanner}><div><strong>La ruta cambió en otra sesión</strong><p>Conserva tus cambios antes de abrir la versión guardada.</p></div><div className={styles.inlineActions}><button className={styles.secondaryButton} onClick={download} type="button">Descargar mis cambios</button><button className={styles.textButton} disabled={busy || !copyDownloaded} onClick={() => { setUndoStack({ version, drafts: [] }); void controller.openSavedVersion(); }} type="button">Abrir versión guardada</button></div></section> : null}
    {!editor.recoveryAvailable ? <p role="status" className={styles.recoveryWarning}>La recuperación local no está disponible; descarga una copia antes de salir.</p> : null}
    {saveNotice ? <p role="status" className={local.saveNotice}>{saveNotice}</p> : null}
    {!preview && !showImport && !editor.recoveryCandidate && (state.confirmed?.trashedAt ?
      <p role="status">Recupera la ruta desde la papelera para editarla.</p> :
      published && state.section !== "review" ? <div className={styles.editPublished}>
        <span>{state.confirmed?.archivedAt ? "El borrador mantendrá la ruta archivada." : "Editar crea un borrador y conserva la versión publicada."}</span>
        <button type="button" className={styles.primaryAction} disabled={busy || state.conflict} onClick={() => void controller.startDraft()}>
          {busy ? "Creando borrador…" : "Editar ruta"}
        </button>
      </div> : state.confirmed?.archivedAt ?
        <p role="status">La ruta sigue archivada. Desarchívala desde el panel antes de enviarla a revisión.</p> : null)}
    {showImport ? <ImportWizardV2 api={controller.api} state={state} onClose={() => { setShowImport(false); importTrigger.current?.focus(); }} /> : null}
    {preview && state.confirmed ? <div className={local.stepContent}><button className={styles.textButton} type="button" onClick={() => setPreview(false)}>Volver al editor</button><PreviewV2 state={state} /></div> :
      <div className={local.stepContent}>
      <Tabs.Content className={styles.panel} value="details">
        <RouteBasicsV2 draft={state.draft} disabled={disabled} onChange={editDraft} issues={errors} />
      </Tabs.Content>
      <Tabs.Content className={styles.panel} value="sources">
        {showActivities
          ? <ActivityEditorV2 unit={unit} selectUnit={selectUnit} expandedUnits={expandedUnits} onSwitch={switchView} onRemove={onRemove}
              selectedKey={activityKey} setSelectedKey={selectActivity} setLastPreset={setLastPreset}
              draft={state.draft} disabled={disabled} onChange={editDraft} issues={errors} />
          : <Studio unit={unit} selectUnit={selectUnit} expandedUnits={expandedUnits} onSwitch={switchView} onRemove={onRemove}
              active={activityKey} select={openActivity} folded={folded} fold={fold} lastPreset={lastPreset} setLastPreset={setLastPreset}
              draft={state.draft} disabled={disabled} onChange={editDraft} issues={errors} onLocate={locate} />}
        {plan && removal && <AlertDialog.Root open onOpenChange={open => { if (!open) setRemoval(null); }}>
          <AlertDialog.Portal>
            <AlertDialog.Overlay className={`${styles.dialogOverlay} ${local.dialogOverlay}`} />
            <AlertDialog.Content className={`${styles.dialog} ${local.dialog}`} data-editor-surface>
              <AlertDialog.Title className={styles.dialogTitle}>Eliminar {removal.kind}</AlertDialog.Title>
              <AlertDialog.Description className={styles.dialogDescription}>
                <strong className={local.removalName}>{plan.title}</strong>
                {plan.block ?? <>
                  Se eliminará del borrador.
                  {removal.kind === "unidad" && removedObjectives > 0 && ` Incluye ${removedObjectives} ${removedObjectives === 1 ? "objetivo" : "objetivos"}.`}
                  {removal.kind !== "actividad" && removedActivities > 0 && ` También se ${removedActivities === 1 ? "eliminará 1 actividad" : `eliminarán ${removedActivities} actividades`}.`}
                </>}
              </AlertDialog.Description>
              <div className={styles.dialogActions}>
                <AlertDialog.Cancel className={styles.secondaryButton}>{plan.block ? "Entendido" : "Cancelar"}</AlertDialog.Cancel>
                {!plan.block && <AlertDialog.Action className={styles.dangerButton} disabled={disabled} onClick={() => {
                  editDraft({ ...state.draft, package: plan.next });
                  if (unit && !plan.next.units.some(u => u.key === unit.key)) {
                    selectUnit(plan.next.units[Math.min(pkg.units.indexOf(unit), plan.next.units.length - 1)]?.key ?? "");
                  }
                  if (!plan.next.activities.some(a => a.key === activityKey)) selectActivity("");
                  requestAnimationFrame(() => surfaceRef.current?.querySelector<HTMLButtonElement>('[data-unit-view] [aria-pressed="true"]')?.focus());
                }}>Confirmar eliminación</AlertDialog.Action>}
              </div>
            </AlertDialog.Content>
          </AlertDialog.Portal>
        </AlertDialog.Root>}
      </Tabs.Content>
      <Tabs.Content className={styles.panel} value="assessment"><AssessmentEditorV2 selectedKey={assessmentKey} onSelect={setAssessmentKey} draft={state.draft} disabled={disabled} onChange={editDraft} issues={errors} /></Tabs.Content>
      <Tabs.Content className={styles.panel} value="review">{showImport || editor.recoveryCandidate ? <p>Cierra la importación o resuelve la copia local para continuar la revisión.</p> : <ReviewWorkflowV2 state={state} controller={controller} canReview={props.canReview} canPublish={props.canPublish} onLocate={locate} />}</Tabs.Content>
      </div>}
    </Tabs.Root>
    <AlertDialog.Root open={Boolean(editor.pendingNavigation)} onOpenChange={(open) => { if (!open) editor.setPendingNavigation(null); }}><AlertDialog.Portal><AlertDialog.Overlay className={`${styles.dialogOverlay} ${local.dialogOverlay}`} /><AlertDialog.Content className={`${styles.dialog} ${local.dialog}`} data-editor-surface onCloseAutoFocus={(event) => { event.preventDefault(); editor.restoreNavigationFocus(); }}><AlertDialog.Title className={styles.dialogTitle}>¿Salir con cambios sin guardar?</AlertDialog.Title><AlertDialog.Description className={styles.dialogDescription}>Puedes guardar, conservar la copia local o seguir editando.</AlertDialog.Description><div className={styles.dialogActions}><AlertDialog.Cancel asChild><button className={styles.secondaryButton} type="button">Seguir editando</button></AlertDialog.Cancel><button className={styles.textButton} disabled={busy} onClick={editor.leave} type="button">Salir sin guardar</button><button className={styles.primaryAction} disabled={busy || state.conflict} onClick={() => void editor.saveAndLeave()} type="button">Guardar y salir</button></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root>
  </section>;
}
