import { AutoUpgrade } from "./upgrade";
import Image from "next/image";
import { CheckCircle, Exam, Books } from "@phosphor-icons/react/dist/ssr";
import { covers, stateMatches, type V2Path, type V2State } from "./model";
import { learningRouteHref, safeLearningOrigin, type LearningRouteContext } from "@/lib/learning-navigation";
import { LearningLocation, RouteBack } from "../route-detail-layout";
import { RouteAction } from "./route-action";
import Link from "next/link";
import { RouteResources } from "./resources";
import styles from "./path-screen.module.css";
import { RouteContent } from "./route-content";
import { RouteDialog } from "./route-dialog";
import { activityTitle, recommendationTitle } from "./curriculum-model";
import { DiagnosticPanel } from "./diagnostic";


function RouteNextStep({ path, state, returnTo }: { path: V2Path; state: V2State | null; returnTo?: string | null }) {
  const kind = state?.nextAction.kind;
  const recommendation = state ? recommendationTitle(path, state) : null;
  const paused = path.availability === "maintenance" || state?.availability === "maintenance";
  const title = paused ? "Ruta en mantenimiento"
    : path.access === "revoked" ? "Acceso no disponible"
    : path.enrollmentId && !state ? "Estado por confirmar"
    : path.access === "available" ? path.units[0]?.title ?? null
    : kind === "none" ? state?.completedAt ? "Actividades completadas" : "Elige una actividad"
    : kind === "activity" && recommendation?.activity && recommendation.unit
      ? activityTitle(recommendation.activity, recommendation.unit, false)
      : recommendation?.title ?? "Continúa aprendiendo";
  return <section className={styles.nextStep} aria-label="Acción recomendada">
    {title ? <div className={styles.nextStepHeading}>
      <h2>{title}</h2>
      {!paused && recommendation?.objective && recommendation.objective.title !== title ? <p>{recommendation.objective.title}</p> :
        !paused && recommendation?.unit && recommendation.unit.title !== title ? <p>{recommendation.unit.title}</p> : null}
    </div> : null}
    <RouteAction path={path} state={state} returnTo={returnTo} showReason={false}
      label={kind === "resume" ? "Continuar estudiando" : kind === "activity" ? state?.completedActivities ? "Siguiente actividad" : "Continuar estudiando" : undefined} />
    {paused && <p role="status">Tu progreso está guardado.</p>}
  </section>;
}

function Progress({ state }: { state: V2State }) {
  const { completedActivities: done, plannedRequiredActivities: total, dispensedActivities: covered } = state;
  return <section className={styles.completion} aria-label="Tu progreso">
    <div>
      <span>{done + covered} de {total} actividades</span>
      {total > 0 ? <strong>{Math.round((done + covered) * 100 / total)}%</strong> : null}
    </div>
    {total > 0 ? <progress aria-label="Actividades completadas" value={done + covered} max={total} /> : null}
    {covered > 0 ? <span>{covered} ya cubiertas por conocimientos previos</span> : null}
  </section>;
}

function StudyTools({ path, state }: { path: V2Path; state: V2State }) {
  const diagnostic = state.maintenance?.diagnostic;
  return <div className={styles.tools}>
    {diagnostic && diagnostic.status !== "unavailable" ? <RouteDialog title="Diagnóstico" trigger={<>
      {diagnostic?.status === "completed" ? <CheckCircle size={18} weight="fill" aria-hidden /> : <Exam size={18} aria-hidden />}
      Diagnóstico
      {diagnostic?.status === "completed" ? <span className={styles.srOnly}> realizada</span> : null}
    </>}>
      <DiagnosticPanel path={path} state={state} inline />
    </RouteDialog> : null}
  </div>;
}

export function V2PathScreen({ path, state, focusUnit, returnTo, context, notice }: { path: V2Path; state: V2State | null; focusUnit?: string; returnTo?: string | null; context?: LearningRouteContext; notice?: string | null }) {
  const confirmed = stateMatches(path, state) ? state : null;
  const safe = safeLearningOrigin(returnTo);
  const paused = path.availability === "maintenance" || confirmed?.availability === "maintenance";
  if (context?.tab === "resources") return <article className={`learning-main learning-path-detail ${styles.screen}`}>
    <LearningLocation label="Volver a las actividades" href={learningRouteHref(path.slug, { ...context, tab: "activities" })} title="Recursos" />
    <RouteResources path={path} returnTo={safe} />
  </article>;
  return <article className={`learning-main learning-path-detail ${styles.screen}`} data-engine-version="guided-v2">
    {confirmed && !paused && path.access === "enrolled" && path.updateVersionId && !confirmed.openReviewId && confirmed.nextAction.kind !== "resume" &&
      <AutoUpgrade key={confirmed.enrollmentId} enrollmentId={confirmed.enrollmentId} expectedVersion={confirmed.rowVersion} targetVersionId={path.updateVersionId} />}
    <RouteBack origin={safe} title={path.title} />
    <header className={styles.summary}>
      <div className={styles.overall}>
        <div className={styles.identity}>
          <Image className={styles.cover} alt="" width={56} height={56} src={covers[path.coverKey]} />
          <span>{path.topicLabel !== path.title ? path.topicLabel
            : path.units.length === 1 ? "1 unidad" : path.units.length + " unidades"}</span>
        </div>
        {confirmed ? <Progress state={confirmed} /> : null}
      </div>
      <div className={styles.continue}>
        <RouteNextStep path={path} state={confirmed} returnTo={safe} />
        {!paused && path.access === "available" && path.hasDiagnostic &&
          <RouteAction path={path} state={null} diagnostic label="Hacer diagnóstico" appearance="secondary" returnTo={safe} />}
        <div className={styles.tools}>
        <Link className="learning-secondary-button" href={learningRouteHref(path.slug, { ...context, origin: safe, tab: "resources" })}><Books size={18} aria-hidden /> Recursos</Link>
        {confirmed && !paused && path.access === "enrolled" ? <StudyTools path={path} state={confirmed} /> : null}
        </div>
      </div>
    </header>
    {notice ? <p role="status">{notice}</p> : null}
    <RouteContent path={path} state={confirmed} focusUnit={focusUnit} returnTo={safe} context={context} />
  </article>;
}
