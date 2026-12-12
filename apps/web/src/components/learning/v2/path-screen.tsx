import Image from "next/image";
import { ArrowsClockwise, CaretRight, Clock, ClockCounterClockwise, Compass, Info, Play, Sparkle } from "@phosphor-icons/react/dist/ssr";
import { covers, routeSignals, stateMatches, type V2Path, type V2State } from "./model";
import { safeLearningOrigin, type LearningRouteContext } from "@/lib/learning-navigation";
import { RouteBack } from "../route-detail-layout";
import { ProgressDetails } from "./signals";
import { RouteAction } from "./route-action";
import { RouteMaintenance } from "./review";
import { V2Upgrade } from "./upgrade";
import styles from "./path-screen.module.css";
import { RouteContent } from "./route-content";
import { RouteDialog } from "./route-dialog";
import { activityTitle, recommendationTitle } from "./curriculum-model";
import { RouteReason } from "./route-reason";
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
    : path.access === "available" ? "Comienza tu ruta"
    : review ? recommendation?.unit?.title ?? "Repaso pendiente"
    : kind === "none" ? "Tu siguiente paso"
    : kind === "activity" && recommendation?.activity && recommendation.unit
      ? activityTitle(recommendation.activity, recommendation.unit, false)
      : recommendation?.title ?? "Continúa aprendiendo";
  const Icon = review ? ArrowsClockwise : kind === "resume" || paused ? Clock : Play;
  return <section className={styles.nextStep} aria-label="Acción recomendada">
    <div className={styles.nextStepHeading}>
      <span className={styles.actionIcon}><Icon size={22} aria-hidden /></span>
      <div>
        <h2>{title}</h2>
        {!paused && !review && recommendation?.unit ? <p>{recommendation.unit.title}</p> : null}
      </div>
    </div>
    <RouteAction path={path} state={state} returnTo={returnTo} showReason={false} />
    {paused ? <p>La práctica está pausada. Tu historial se conserva.</p>
      : state?.nextAction.kind === "none" ? <p><RouteReason reason={state.nextAction.reason} timeZone={state.maintenance?.timeZone} /></p> : null}
  </section>;
}

function Progress({ state }: { state: V2State }) {
  const { completedActivities: done, plannedRequiredActivities: total, dispensedActivities: covered } = state;
  return <section className={styles.completion} aria-label="Tu progreso">
    <RouteDialog title="Detalles del progreso" trigger={<>
      <span>{done} de {total} actividades</span>
      {total > 0 ? <strong>{Math.round(done * 100 / total)}%</strong> : null}
      <CaretRight size={16} aria-hidden /><span className={styles.srOnly}>Detalles del progreso</span>
    </>}>
      <ProgressDetails state={state} />
      {state.nextAction.kind !== "none" && state.availability !== "maintenance" ? <>
        <h3>Por qué te lo recomendamos</h3>
        <p>{state.nextAction.reason === "Ofrecer hasta diez repasos; puedes continuar en otra rama"
          ? "Puedes hacer hasta 10 repasos o continuar con otra unidad disponible."
          : <RouteReason reason={state.nextAction.reason} timeZone={state.maintenance?.timeZone} />}</p>
      </> : null}
    </RouteDialog>
    {total > 0 ? <progress aria-label="Actividades completadas" value={done} max={total} /> : null}
    {covered > 0 ? <span>{covered} ya cubiertas por diagnóstico</span> : null}
  </section>;
}

function StudyTools({ path, state }: { path: V2Path; state: V2State }) {
  const { review, reinforcement } = routeSignals(state);
  const diagnostic = state.maintenance?.diagnostic;
  return <div className={styles.tools}>
    <RouteDialog title="Repaso y comprobaciones" trigger={<>
      <ArrowsClockwise size={18} aria-hidden />
      {review ? `${review} ${review === 1 ? "repaso pendiente" : "repasos pendientes"}` : "Repaso"}
      {reinforcement ? <span>{reinforcement} por reforzar</span> : null}
    </>}>
      <RouteMaintenance path={path} state={state} />
    </RouteDialog>
    {diagnostic?.status !== "unavailable" ? <RouteDialog title="Diagnóstico inicial" trigger={<>
      <Compass size={18} aria-hidden />{diagnostic?.status === "completed" ? "Diagnóstico realizado" : "Diagnóstico"}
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
    <div className={styles.nav}>
      <RouteBack origin={safe} />
      {confirmed ? <RouteDialog title="Versiones e historial" trigger={<><ClockCounterClockwise size={18} aria-hidden />Historial</>}>
        <div className={styles.versionBody}>
          <V2Upgrade key={confirmed.enrollmentId} enrollmentId={confirmed.enrollmentId} expectedVersion={confirmed.rowVersion} disabled={paused} />
          {confirmed.versionHistory?.length ? <section className={styles.history} aria-label="Historial de versiones">
            <h3>Tu historial</h3>
            <ul>{confirmed.versionHistory.map(item => <li key={item.versionNumber}>
              Versión {item.versionNumber}{item.completedAt ? " · Finalización conservada" : ""}
              {item.consumedActivities.length ? <>
                <h4>Lecturas previas</h4>
                <ul>{item.consumedActivities.map((title, index) => <li key={index}>{title}</li>)}</ul>
              </> : null}
            </li>)}</ul>
          </section> : null}
        </div>
      </RouteDialog> : null}
    </div>
    <header className={styles.summary}>
      <div className={styles.overall}>
        <div className={styles.identity}>
          <Image className={styles.cover} alt="" width={56} height={56} src={covers[path.coverKey]} />
          <h1>{path.title}</h1>
          <RouteDialog title="Acerca de esta ruta" trigger={<><Info size={20} aria-hidden /><span className={styles.srOnly}>Acerca de esta ruta</span></>}>
            <strong>{path.topicLabel} · {path.units.length} {path.units.length === 1 ? "unidad" : "unidades"}</strong>
            <p>{path.summary}</p>
          </RouteDialog>
          {confirmed && points ? <section className={styles.xp} aria-label="Puntos de aprendizaje">
            <RouteDialog title="Puntos de aprendizaje" trigger={<>
              <Sparkle size={19} weight="fill" aria-hidden /><strong>{points.totalXp} XP</strong>
              <span>{points.routeXp} en esta ruta</span>
            </>}>
              <LearningPoints path={path} state={confirmed} returnTo={safe} />
            </RouteDialog>
          </section> : null}
        </div>
        {confirmed ? <Progress state={confirmed} /> : null}
      </div>
      <div className={styles.continue}>
        <RouteNextStep path={path} state={confirmed} returnTo={safe} />
        {confirmed && !paused && path.access === "enrolled" ? <StudyTools path={path} state={confirmed} /> : null}
      </div>
    </header>
    {notice ? <p role="status">{notice}</p> : null}
    <RouteContent path={path} state={confirmed} focusUnit={focusUnit} returnTo={safe} context={context} />
    {!confirmed && paused ? <p role="status">Ruta en mantenimiento. Tu historial se conserva.</p> : null}
  </article>;
}
