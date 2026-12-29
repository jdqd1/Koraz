import { AutoUpgrade } from "./upgrade";
import Image from "next/image";
import { ArrowsClockwise, CheckCircle, Exam, Sparkle } from "@phosphor-icons/react/dist/ssr";
import { covers, routeSignals, stateMatches, type V2Path, type V2State } from "./model";
import { safeLearningOrigin, type LearningRouteContext } from "@/lib/learning-navigation";
import { RouteBack } from "../route-detail-layout";
import { RouteAction } from "./route-action";
import { RouteMaintenance } from "./review";
import styles from "./path-screen.module.css";
import { RouteContent } from "./route-content";
import { RouteDialog } from "./route-dialog";
import { activityTitle, recommendationTitle } from "./curriculum-model";
import { DiagnosticPanel } from "./diagnostic";
import { LearningPoints } from "./motivation";

function RouteNextStep({ path, state, returnTo }: { path: V2Path; state: V2State | null; returnTo?: string | null }) {
  const kind = state?.nextAction.kind;
  const recommendation = state ? recommendationTitle(path, state) : null;
  const paused = path.availability === "maintenance" || state?.availability === "maintenance";
  const review = kind === "review" || kind === "retention";
  const title = paused ? "Ruta en mantenimiento"
    : path.access === "revoked" ? "Acceso no disponible"
    : path.enrollmentId && !state ? "Estado por confirmar"
    : path.access === "available" ? path.units[0]?.title ?? null
    : review ? recommendation?.unit?.title ?? "Repaso pendiente"
    : kind === "none" ? state?.completedAt ? "Actividades completadas" : "Elige una actividad"
    : kind === "activity" && recommendation?.activity && recommendation.unit
      ? activityTitle(recommendation.activity, recommendation.unit, false)
      : recommendation?.title ?? "Continúa aprendiendo";
  return <section className={styles.nextStep} aria-label="Acción recomendada">
    {title ? <div className={styles.nextStepHeading}>
      <h2>{title}</h2>
      {!paused && recommendation?.objective && recommendation.objective.title !== title ? <p>{recommendation.objective.title}</p> :
        !paused && !review && recommendation?.unit && recommendation.unit.title !== title ? <p>{recommendation.unit.title}</p> : null}
    </div> : null}
    <RouteAction path={path} state={state} returnTo={returnTo} showReason={false}
      label={kind === "resume" ? "Continuar estudiando" : kind === "activity" ? state?.completedActivities ? "Siguiente actividad" : "Continuar estudiando" : undefined} />
    {paused && <p role="status">Tu progreso está guardado.</p>}
  </section>;
}

function Progress({ state }: { state: V2State }) {
  const { completedActivities: done, plannedRequiredActivities: total, dispensedActivities: covered } = state;
  const signals = routeSignals(state);
  return <section className={styles.completion} aria-label="Tu progreso">
    <div>
      <span>{done + covered} de {total} actividades</span>
      {total > 0 ? <strong>{Math.round((done + covered) * 100 / total)}%</strong> : null}
    </div>
    {total > 0 ? <progress aria-label="Actividades completadas" value={done + covered} max={total} /> : null}
    {covered > 0 ? <span>{covered} ya cubiertas por conocimientos previos</span> : null}
    <span className={styles.srOnly}>{signals.completion}. {signals.mastery}. {signals.consolidation}.</span>
  </section>;
}

function StudyTools({ path, state }: { path: V2Path; state: V2State }) {
  const { review } = routeSignals(state);
  const diagnostic = state.maintenance?.diagnostic;
  return <div className={styles.tools}>
    <RouteDialog className={state.nextAction.kind === "none" ? "learning-primary-button" : undefined} title="Repaso y comprobaciones" trigger={<>
      <ArrowsClockwise size={18} aria-hidden />
      {review ? `${review} ${review === 1 ? "repaso pendiente" : "repasos pendientes"}` : state.nextAction.kind === "none" ? "Ver repasos" : "Repaso"}
    </>}>
      <RouteMaintenance path={path} state={state} />
    </RouteDialog>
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
  const points = confirmed?.motivation;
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
          {confirmed && points ? <section className={styles.xp} aria-label="Puntos de aprendizaje">
            <RouteDialog title="Puntos de aprendizaje" trigger={<>
              <Sparkle size={19} weight="fill" aria-hidden /><strong>{points.totalXp} XP</strong>
            </>}>
              <LearningPoints path={path} state={confirmed} returnTo={safe} />
            </RouteDialog>
          </section> : null}
        </div>
        {confirmed ? <Progress state={confirmed} /> : null}
      </div>
      <div className={styles.continue}>
        <RouteNextStep path={path} state={confirmed} returnTo={safe} />
        {!paused && path.access === "available" && path.hasDiagnostic &&
          <RouteAction path={path} state={null} diagnostic label="Hacer diagnóstico" appearance="secondary" returnTo={safe} />}
        {confirmed && !paused && path.access === "enrolled" ? <StudyTools path={path} state={confirmed} /> : null}
      </div>
    </header>
    {notice ? <p role="status">{notice}</p> : null}
    <RouteContent path={path} state={confirmed} focusUnit={focusUnit} returnTo={safe} context={context} />
  </article>;
}
