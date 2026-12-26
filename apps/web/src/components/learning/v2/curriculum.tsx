import { ConceptSummary } from "./concept-summary";
import { ArrowRight, ArrowSquareOut, ArrowsClockwise, BookOpen, CaretRight, ChatText, Check, CheckCircle, Circle, ClipboardText, FileText, ImageSquare, LinkSimple, ListChecks, LockSimple, PencilSimple, SortAscending, Target } from "@phosphor-icons/react/dist/ssr";
import { objectiveLabels, type V2Path, type V2State } from "./model";
import { activityFormats, activityTitle, type CurriculumActivity, type V2Unit } from "./curriculum-model";
import { authorizedMaintenanceTarget, RouteAction } from "./route-action";
import { MaintenanceDate } from "./maintenance";
import { ObjectivePlacement } from "./diagnostic";
import styles from "./curriculum.module.css";
import Link from "next/link";
import { learningRouteHref } from "@/lib/learning-navigation";

const activityIcons = { study: BookOpen, single_choice: ListChecks, short_answer: ChatText, constructed_response: PencilSimple, match: LinkSimple, image_target: ImageSquare, sequence: SortAscending, case: ClipboardText };

export function UnitActivities({ path, unit, state, returnTo }: { path: V2Path; unit: V2Unit; state: V2State | null; returnTo?: string | null }) {
  const recommendedKey = state?.nextAction.key;
  const progress = new Map(state?.activityProgress?.map(item => [item.key, item.status]));
  const paused = path.availability === "maintenance" || state?.availability === "maintenance";
  const gate = state?.maintenance?.gates.find(item => item.unitKey === unit.key);
  return <div className={styles.objectiveGroups}>{unit.objectives.map(objective => {
    const status = state?.objectives.find(item => item.objectiveKey === objective.key);
    const blocker = state?.maintenance?.blockers.find(item => item.objectiveKey === objective.key);
    const activities = unit.activities?.filter(activity => activity.objectiveKey === objective.key);
    const review = state?.maintenance?.reviewBatch.find(item => item.objectiveKey === objective.key);
    const exhausted = state?.maintenance?.exhaustedBanks.find(item => item.objectiveKey === objective.key);
    const upcoming = state?.maintenance?.agenda.find(item => item.objectiveKey === objective.key);
    const entries = activities?.map((activity, index) => ({ activity, index }));
    const completedCount = entries?.filter(entry => progress.get(entry.activity.key) === "completed").length ?? 0;
    const coveredCount = entries?.filter(entry => progress.get(entry.activity.key) === "dispensed").length ?? 0;
    function activityRow({ activity, index }: { activity: CurriculumActivity; index: number }) {
      const target = { kind: "activity" as const, key: activity.key };
      const available = !!state && !paused && path.access === "enrolled" && authorizedMaintenanceTarget(state, target);
      const next = available && recommendedKey === activity.key && (state.nextAction.kind === "activity" || state.nextAction.kind === "remediate");
      const consumed = progress.get(activity.key);
      const done = consumed === "completed" || consumed === "dispensed";
      const blocked = !done && !available && !!blocker?.blockedBy.length;
      const label = next ? "Siguiente" : consumed === "completed" ? "Completada" : consumed === "dispensed" ? "Ya cubierta"
        : paused ? "Pausada" : available ? "Disponible" : blocked ? "Bloqueada"
        : (!state && path.enrollmentId) || (state && !consumed) ? "Estado por cargar" : "Pendiente";
      const Icon = activityIcons[activity.kind];
      return <li className={styles.activity} id={`actividad-${activity.key}`} tabIndex={-1} key={activity.key} data-current={next} data-done={done} data-blocked={blocked} data-available={available} aria-current={next ? "step" : undefined}>
        <span className={styles.stepMarker} aria-hidden>{next ? <ArrowRight size={16} /> : done ? <Check size={15} /> : blocked ? <LockSimple size={14} /> : index + 1}</span>
        <div className={styles.activityBody}><div className={styles.activityHeading}><span className={styles.activityTypeIcon} role="img" aria-label={activityFormats[activity.kind]} title={activityFormats[activity.kind]}><Icon size={19} aria-hidden /></span><strong>{activityTitle(activity, unit, false)}</strong>{!activity.required ? <span className={styles.optionalBadge}>Opcional</span> : null}{label ? <span className={styles.activityState} data-pending={label === "Pendiente"} data-completed={!next && consumed === "completed"}>{label}</span> : null}</div>
          {available ? <RouteAction path={path} state={state} target={target} returnTo={returnTo} label={done ? "Practicar de nuevo" : "Abrir actividad"} showReason={false} appearance="secondary" /> : null}
        </div>
      </li>;
    }
    return <section className={styles.objective} id={`objetivo-${objective.key}`} tabIndex={-1} key={objective.key} aria-label={`Objetivo: ${objective.title}`}>
      <div className={styles.objectiveHeading} data-objective-heading><h3><Target size={18} aria-hidden /> {objective.title}</h3>{unit.objectives.length > 1 ? <span className={styles.objectiveBadge} data-label={status?.label}>{status ? objectiveLabels[status.label] : state ? "Por comprobar" : path.enrollmentId ? "Estado por cargar" : "Por aprender"}</span> : null}</div>
      {state && !state.completedAt && (path.units.length > 1 || unit.objectives.length > 1) && activities?.length &&
        activities.some(a => a.required && a.phase !== "remediate") &&
        activities.filter(a => a.required && a.phase !== "remediate").every(a => ["completed", "dispensed"].includes(progress.get(a.key) ?? "")) ?
          <ConceptSummary compact path={path} state={state} objectiveKey={objective.key} /> : null}
      {status?.criticalErrorOpen ? <p className={styles.notice}>Hay un concepto esencial por reforzar antes de continuar con las actividades que dependen de él.</p> : null}
      {status?.firstMasteredAt && status.label !== "mastered" ? <p className={styles.note}>Tu aprendizaje anterior se conserva. Ahora toca reforzarlo.</p> : null}
      {blocker?.blockedBy.length ? <div className={styles.help}><strong><LockSimple size={14} aria-hidden />Qué necesitas antes</strong><ul>{blocker.blockedBy.map(key => <li key={key}>{path.units.flatMap(item => item.objectives).find(item => item.key === key)?.title ?? "Completar el objetivo previo"}</li>)}</ul></div> : null}
      {state ? <ObjectivePlacement path={path} state={state} objectiveKey={objective.key} returnTo={returnTo} /> : null}
      {activities?.length ? <>
        {(unit.objectives.length > 1) && (completedCount || coveredCount) ? <p className={styles.completed}><CheckCircle size={16} aria-hidden /><span>{completedCount ? `${completedCount} ${completedCount === 1 ? "actividad completada" : "actividades completadas"}` : ""}{completedCount && coveredCount ? " · " : ""}{coveredCount ? `${coveredCount} ${coveredCount === 1 ? "ya cubierta" : "ya cubiertas"}` : ""}</span></p> : null}
        {state?.nextAction.kind === "resume" ? <p className={styles.note}>Finaliza la sesión abierta para cambiar de actividad.</p> : null}
        <ol className={styles.activityList} aria-label={`Actividades de ${objective.title}`}>{entries?.map(activityRow)}</ol>
      </> : <p className={styles.empty}>{activities ? "No hay actividades de práctica en este objetivo." : "Actualiza la ruta para consultar las actividades de este objetivo."}</p>}
      {review && state ? <div className={styles.review} data-current={!paused && recommendedKey === review.key}><ArrowsClockwise size={18} aria-hidden /><div><strong>Repaso pendiente</strong></div>{!paused && recommendedKey !== review.key ? <RouteAction path={path} state={state} target={{ kind: "review", key: review.key }} returnTo={returnTo} label="Repasar" showReason={false} appearance="secondary" /> : null}</div> : status?.reviewDue ? <span className={styles.reviewNote}><ArrowsClockwise size={15} aria-hidden />Tienes un repaso pendiente</span> : null}
      {upcoming && !review ? <p className={styles.note}><ArrowsClockwise size={16} aria-hidden />Vuelve a repasar <MaintenanceDate value={upcoming.dueAt} timeZone={state?.maintenance?.timeZone} relativeTo={state?.maintenance?.generatedAt} friendly /> para recordar lo aprendido.</p> : exhausted ? <p className={styles.note}>Podrás volver a comprobar lo que recuerdas <MaintenanceDate value={exhausted.availableAfter} timeZone={state?.maintenance?.timeZone} relativeTo={state?.maintenance?.generatedAt} friendly /> Mientras tanto, puedes seguir practicando.</p> : null}
      {status?.firstConsolidatedAt ? <p className={styles.reviewNote}><CheckCircle size={15} aria-hidden />Recordado en los repasos</p> : null}
    </section>;
  })}
  {gate ? <div className={styles.unitCheck} data-passed={gate.passed} data-current={!gate.passed && state?.nextAction.kind === "gate" && state.nextActionContext?.unitKey === unit.key}>{gate.passed ? <CheckCircle size={21} weight="fill" aria-hidden /> : <Circle size={21} aria-hidden />}<span><strong>{gate.passed ? "Evaluación aprobada" : "Pon a prueba lo que aprendiste"}</strong>{!gate.passed ? <span>Responde las preguntas al terminar las actividades.</span> : null}</span></div> : null}
  </div>;
}

export function CurriculumResources({ path, unit, returnTo }: { path: V2Path; unit: V2Unit; returnTo?: string | null }) {
  return <div className={styles.resources}><section aria-label={`Recursos de ${unit.title}`}>
    {unit.resources?.length ? <ul>{unit.resources.map(resource => {
      const guide = resource.kind === "guide" && path.enrollmentId;
      const location = resource.locator;
      const sections = [...new Set([...location.sectionPath, ...location.heading.split("/").map(part => part.trim())].filter(Boolean))];
      const back = learningRouteHref(path.slug, { unit: unit.key, tab: "resources", origin: returnTo });
      return <li key={resource.key}><span className={styles.resourceIcon}>{resource.url ? <LinkSimple size={20} aria-hidden /> : <BookOpen size={20} aria-hidden />}</span><div>
      <span className={styles.resourceType}>{guide ? "Guía de estudio" : resource.url ? "Enlace externo" : resource.kind === "guide" ? "Comienza la ruta para leer" : "Referencia bibliográfica"}</span>
      {guide ? <Link href={`/aprendizaje/rutas/${encodeURIComponent(path.slug)}/recursos/${encodeURIComponent(resource.key)}?${new URLSearchParams({ returnTo: back })}`}>{resource.title}<ArrowRight size={14} aria-hidden /></Link> : resource.url ? <a href={resource.url} target="_blank" rel="noreferrer">{resource.title}<ArrowSquareOut size={17} aria-hidden /><span className={styles.srOnly}> (se abre en otra pestaña)</span></a> : <strong>{resource.title}</strong>}
      {sections.length || location.page ? <div className={styles.locator}>
        <FileText size={15} aria-hidden />
        <div>
          <ol className={styles.locatorPath} aria-label="Secciones de lectura">{sections.map((heading, index) =>
            <li key={heading}>{index ? <CaretRight size={11} aria-hidden /> : null}<span>{heading}</span></li>)}</ol>
          {location.page ? <span className={styles.pageLabel}>Página {location.page}</span> : null}
        </div>
      </div> : null}
      {resource.citation ? <p>{resource.citation}</p> : null}
    </div></li>;
    })}</ul> : <p className={styles.empty}>{unit.resources ? "Esta unidad no tiene recursos de referencia asociados." : "Actualiza la ruta para consultar sus recursos."}</p>}
  </section></div>;
}
