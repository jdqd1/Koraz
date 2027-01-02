"use client";

import { useRef, useState } from "react";
import { learningRouteHref } from "@/lib/learning-navigation";
import { AlertDialog } from "radix-ui";
import { validateRoutePackage, type V2IssueSchema } from "@cediah/contracts";
import type { z } from "zod";
import type { EditorV2Controller } from "./editor-controller";
import type { EditorV2State } from "./editor-model";
import { reviewIsCurrentV2 } from "./editor-model";
import { ExportPackageV2 } from "./export-package";
import { FieldV2 } from "./sources-fields";
import { ReviewAssetsV2 } from "./review-assets";
import { RouteCards } from "./studio";
import { PreviewV2 } from "./preview";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";
import { EditorDisclosureV2 } from "./editor-disclosure";
import { ReviewTasksV2 } from "./review-tasks";
import { CheckCircle, CircleDashed } from "@phosphor-icons/react";

type Transition = "in_review" | "changes_requested" | "approved" | "published";
export function reviewActionsV2(state: EditorV2State, capabilities: { canReview: boolean; canPublish: boolean }): Transition[] {
  if (state.confirmed?.archivedAt || state.confirmed?.trashedAt) return [];
  switch (state.confirmed?.status) {
    case "draft": case "changes_requested": return ["in_review"];
    case "in_review": return capabilities.canReview ? ["changes_requested", "approved"] : [];
    case "approved": return capabilities.canPublish ? ["published"] : [];
    default: return [];
  }
}
const labels: Record<Transition, string> = { in_review: "Enviar a revisión", changes_requested: "Solicitar cambios", approved: "Aprobar revisión", published: "Publicar ruta" };
export function reviewFailureNoticeV2(code: string, status: number) {
  if (code === "SOURCE_CHANGED" || code === "source_changed") return "Una fuente se actualizó. Tus cambios están conservados: revisa el material vinculado y vuelve a comprobar la ruta.";
  if (status === 409) return "La revisión guardada cambió. Conserva una copia local y abre la versión guardada antes de continuar.";
  if (status === 422) return "Hay datos por completar. Revisa los puntos indicados antes de continuar.";
  if (status === 401 || status === 403) return "No se pudo autorizar esta acción. Conserva tus cambios y comprueba la sesión y los permisos.";
  return "No se pudo confirmar la acción. Reintentar conserva la misma solicitud y tus cambios.";
}
export function ReviewWorkflowV2({ state, controller, canReview = false, canPublish = false, onLocate }: {
  state: EditorV2State; controller: EditorV2Controller; canReview?: boolean; canPublish?: boolean; onLocate: (path: string) => void;
}) {
  const [note, setNote] = useState("");
  const [serverReport, setReport] = useState<{ revision: number; hash: string; issues: z.infer<typeof V2IssueSchema>[]; ready: boolean } | null>(null);
  const [notice, setNotice] = useState("");
  const [publishing, setPublishing] = useState(false);
  const pending = useRef<{ fingerprint: string; key: string } | null>(null);
  const blocked = state.operation !== "idle" || state.dirty || state.conflict || !state.confirmed;
  const currentReport = !state.dirty && serverReport?.revision === state.confirmed?.editVersion && serverReport?.hash === state.confirmed?.contentHash ? serverReport : null;
  const issues = currentReport?.issues ?? validateRoutePackage(state.draft.package).issues;
  function requestKey(fingerprint: string) { if (pending.current?.fingerprint !== fingerprint) pending.current = { fingerprint, key: crypto.randomUUID() }; return pending.current.key; }
  function fail(code: string, status: number, serverIssues?: z.infer<typeof V2IssueSchema>[]) {
    const base = controller.getSnapshot().confirmed;
    if (base && serverIssues) setReport({ revision: base.editVersion, hash: base.contentHash, issues: serverIssues, ready: false });
    const message = reviewFailureNoticeV2(code, status); setNotice(message);
    controller.dispatch({ type: "failure", conflict: status === 409, notice: message });
  }
  async function run(action: "validate" | Transition) {
    const snapshot = controller.getSnapshot(); const base = snapshot.confirmed;
    if (!base || snapshot.dirty || snapshot.conflict || snapshot.operation !== "idle") return;
    if (action !== "validate" && !reviewActionsV2(snapshot, { canReview, canPublish }).includes(action)) return;
    if (action === "published" && !reviewIsCurrentV2(snapshot)) return;
    const key = requestKey(JSON.stringify({ pathId: base.pathId, revision: base.editVersion, action, note }));
    controller.dispatch({ type: "operation", operation: "loading" }); setNotice("");
    try {
      if (action === "validate") {
        const result = await controller.api.validate(base.pathId, base.editVersion, key);
        if (!result.ok) { fail(result.code, result.status, result.issues); return; }
        if (result.value.validatedEditVersion !== null && result.value.validatedEditVersion !== base.editVersion) { fail("VERSION_CONFLICT", 409); return; }
        setReport({ revision: base.editVersion, hash: base.contentHash, issues: result.value.issues, ready: result.value.ready });
        setNotice(result.value.ready ? "La comprobación está al día." : "La comprobación encontró puntos por completar."); pending.current = null;
      } else {
        const result = await controller.api.transition(base.pathId, { expectedVersion: base.editVersion, status: action, reviewNote: note }, key);
        if (!result.ok) { fail(result.code, result.status, result.issues); return; }
        const confirmed = result.value.route;
        if (confirmed.pathVersionId !== base.pathVersionId || confirmed.editVersion !== base.editVersion + 1 || confirmed.status !== action || confirmed.contentHash !== base.contentHash) { fail("invalid_confirmation", 503); return; }
        if (!controller.confirmWorkflow(confirmed)) { fail("invalid_confirmation", 503); return; }
        setReport(null); setNotice("El estado de la ruta se actualizó."); pending.current = null;
      }
    } catch { fail("network_error", 503); }
    finally { if (controller.getSnapshot().operation !== "idle") controller.dispatch({ type: "operation", operation: "idle" }); }
  }
  const pkg = state.draft.package;
  const children=new Set(pkg.activities.flatMap(item=>item.kind==="case"?item.payload.stages.map(stage=>stage.childActivityKey):[]));
  const status = state.dirty ? "draft" : state.confirmed?.status ?? "draft";
  const approved = status==="published" || status==="approved" && reviewIsCurrentV2(state);
  return <div className={`${local.stack} ${local.reviewLayout}`}><section className={`${styles.card} ${local.reviewOverview}`}><div className={local.reviewOverviewHeading}><h2>{pkg.route.title || "Ruta sin título"}</h2><span className={local.reviewState} data-ready={approved}>{approved ? <CheckCircle size={17} aria-hidden /> : <CircleDashed size={17} aria-hidden />}{status==="published" ? "Publicada" : approved ? "Aprobada" : status === "in_review" ? "En revisión" : status==="changes_requested" ? "Cambios solicitados" : "Borrador"}</span></div>
    <dl className={local.reviewStats}><div><dt>Unidades</dt><dd>{pkg.units.length}</dd></div><div><dt>Actividades</dt><dd>{pkg.activities.filter(item=>(item.use==="learning" || item.use==="gate") && !children.has(item.key)).length}</dd></div><div><dt>Preguntas de diagnóstico</dt><dd>{pkg.activities.filter(item=>item.use==="diagnostic").length}</dd></div></dl>
    {state.dirty && <p role="status" className={local.contextNote}>Guarda los cambios para continuar.</p>}
    <div className={`${styles.inlineActions} ${local.reviewActions}`}><button className={styles.secondaryButton} disabled={blocked} type="button" onClick={() => void run("validate")}>Comprobar ruta</button>{reviewActionsV2(state, { canReview, canPublish }).map((action) => <button className={action === "changes_requested" ? styles.secondaryButton : styles.primaryAction} disabled={blocked || (action === "published" && !reviewIsCurrentV2(state))} key={action} type="button" onClick={() => action === "published" ? setPublishing(true) : void run(action)}>{labels[action]}</button>)}{state.confirmed?.status === "published" && !state.confirmed.trashedAt ? <button className={styles.secondaryButton} disabled={blocked} type="button" onClick={() => void controller.startDraft(note)}>Crear nueva versión</button> : null}</div>
    {state.operation !== "idle" || notice ? <p role="status" className={local.reviewCheckStatus}>{state.operation !== "idle" ? "Procesando…" : notice}</p> : null}
    {state.confirmed?.status === "published" && !state.confirmed.archivedAt && !state.confirmed.trashedAt && currentReport?.ready
      ? <a className={styles.textButton} target="_blank" rel="noopener noreferrer" href={learningRouteHref(pkg.route.slug)}>Ver en Aprendizaje guiado</a> : null}

    {currentReport || issues.length ? <ReviewTasksV2 issues={issues} pkg={pkg} bindings={state.confirmed?.bindings} onLocate={onLocate} /> : null}
  </section>
  <aside className={local.reviewSide}>
    <RouteCards draft={state.draft} disabled={state.operation!=="idle" || !controller.canEdit()} onChange={draft=>controller.edit(draft)} />
    <PreviewV2 key={state.confirmed?.editVersion+":"+state.dirty} state={state} disabled={blocked} />
    <EditorDisclosureV2 title={state.confirmed?.status === "published" ? "Cambios de la nueva versión" : "Mensaje para el revisor"}><FieldV2 label={state.confirmed?.status === "published" ? "Describe los cambios" : "Mensaje para el revisor"} path="review.note">{(input) => <textarea {...input} rows={2} placeholder="Añade una observación que ayude a revisar el contenido…" maxLength={4000} disabled={state.operation !== "idle"} value={note} onChange={(event) => setNote(event.target.value)} />}</FieldV2></EditorDisclosureV2>
    <EditorDisclosureV2 title="Notas editoriales"><FieldV2 label="Notas editoriales de la ruta" path="package.editorial.notes">{(input) => <textarea {...input} maxLength={4000} disabled={state.operation !== "idle" || !controller.canEdit()} value={state.draft.package.editorial.notes} onChange={(event) => controller.edit({ ...state.draft, package: { ...state.draft.package, editorial: { ...state.draft.package.editorial, notes: event.target.value } } })} />}</FieldV2>
  </EditorDisclosureV2>
    {!!pkg.assets.length && <EditorDisclosureV2 title="Archivos y derechos" description={`${state.draft.package.assets.length} archivos vinculados`}><ReviewAssetsV2 draft={state.draft} disabled={state.operation !== "idle" || !controller.canEdit()} onChange={(draft) => controller.edit(draft)} /></EditorDisclosureV2>}
    {state.confirmed ? <EditorDisclosureV2 title="Descargas"><ExportPackageV2 pathId={state.confirmed.pathId} api={controller.api} disabled={blocked} /></EditorDisclosureV2> : null}
  </aside>
    <AlertDialog.Root open={publishing} onOpenChange={setPublishing}><AlertDialog.Portal><AlertDialog.Overlay className={styles.dialogOverlay} /><AlertDialog.Content className={styles.dialog} data-editor-surface><AlertDialog.Title className={styles.dialogTitle}>Publicar la ruta revisada</AlertDialog.Title><AlertDialog.Description className={styles.dialogDescription}>Los estudiantes podrán acceder a «{pkg.route.title}». Para hacer cambios tendrás que crear otra versión.</AlertDialog.Description><div className={styles.dialogActions}><AlertDialog.Cancel asChild><button className={styles.secondaryButton} type="button">Cancelar</button></AlertDialog.Cancel><AlertDialog.Action asChild><button className={styles.primaryAction} disabled={blocked || !canPublish || !reviewIsCurrentV2(state)} onClick={() => void run("published")} type="button">Confirmar publicación</button></AlertDialog.Action></div></AlertDialog.Content></AlertDialog.Portal></AlertDialog.Root>
  </div>;
}
