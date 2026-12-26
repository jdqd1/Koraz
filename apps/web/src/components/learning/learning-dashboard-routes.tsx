import Link from "next/link";
import { ArrowRight, ArrowsClockwise, CheckCircle, Circle, Path, Target } from "@phosphor-icons/react/dist/ssr";
import type { LearningHome } from "@cediah/contracts";
import type { LearningOverview } from "@/lib/server/learning-overview";
import { LearningDashboardSummary } from "./learning-dashboard-summary";
import { v1RouteSummary, v2RouteSummary } from "./route-summary";
import { isV2Card, routeHref, routeSignals } from "./v2/model";
import styles from "./learning-dashboard-routes.module.css";

function GuidedRoute({ card, state }: LearningOverview["v2Routes"][number]) {
  const progress = state && v2RouteSummary(state);
  const signals = state && routeSignals(state);
  return <LearningDashboardSummary
    title={card.title}
    cover={card.coverKey}
    href={routeHref(card.slug, state?.nextActionContext?.unitKey ?? undefined)}
    progress={progress}
    signals={signals && (signals.review > 0 || signals.reinforcement > 0) ? <span className={styles.signals}>
      {signals.review > 0 ? <span><ArrowsClockwise size={16} aria-hidden />
        {signals.review} {signals.review === 1 ? "repaso pendiente" : "repasos pendientes"}</span> : null}
      {signals.reinforcement > 0 ? <span className={styles.reinforce}><Target size={16} aria-hidden />
        {signals.reinforcement} {signals.reinforcement === 1 ? "objetivo" : "objetivos"} por reforzar</span> : null}
    </span> : null}
  >
    {state && progress && signals ? <>
      <ul>
        {[
          { label: signals.completion, reached: state.completedAt },
          { label: signals.mastery, reached: state.masteredAt },
          { label: signals.consolidation, reached: state.consolidatedAt },
        ].map(({ label, reached }) => <li key={label}>
          {reached ? <CheckCircle className={styles.reached} size={18} weight="fill" aria-hidden /> : <Circle size={18} aria-hidden />}
          {label}
        </li>)}
      </ul>
      {progress.covered ? <p>{progress.covered} {progress.covered === 1 ? "actividad cubierta" : "actividades cubiertas"} por aprendizaje previo.</p> : null}
    </> : null}
  </LearningDashboardSummary>;
}

export function LearningDashboardRoutes({ home, overview }: {
  home: LearningHome | null;
  overview: LearningOverview | null;
}) {
  const active = home?.activePath;
  const routes = overview?.v2Routes ?? [];
  const card = active && overview?.paths.find(item => !isV2Card(item) && item.enrollment?.id === active.enrollmentId);
  const href = active?.pathHref ?? active?.continueHref.match(/^\/aprendizaje\/rutas\/[^/?#]+/)?.[0]
    ?? (card ? routeHref(card.slug) : "/aprendizaje");
  // A migrated route can still appear in the older home snapshot. Keep the adopted route's destination.
  const showActive = active && !routes.some(({ card }) =>
    card.enrollmentId === active.enrollmentId || routeHref(card.slug) === href.split(/[?#]/)[0]);
  const task = active && home?.tasks.find(item => item.kind !== "review" && item.enrollmentId === active.enrollmentId);
  const unavailable = !home || overview?.v2Unavailable;
  const empty = !showActive && routes.length === 0;
  return <section className={styles.routes} aria-labelledby="dashboard-routes-title">
    <div className="section-heading-row">
      <h2 id="dashboard-routes-title">Mis rutas</h2>
      {!empty ? <Link href="/aprendizaje">Ver todas <ArrowRight size={16} aria-hidden /></Link> : null}
    </div>
    <div className={styles.list}>
      {unavailable ? <p className={styles.notice} role="alert">
        No pudimos cargar todas tus rutas. <Link href="/dashboard">Reintentar</Link>
      </p> : null}
      {empty ? <Link className={styles.explore} href="/aprendizaje"><Path aria-hidden size={24} />Explorar rutas <ArrowRight size={18} aria-hidden /></Link> : null}
      {showActive ? <LearningDashboardSummary title={active.title} href={href} cover={card?.coverKey}
        progress={v1RouteSummary(active)} percent={active.progressPercent} task={task ?? undefined}>
        {active.steps?.length ? <ol aria-label="Progreso por actividades">
          {active.steps.map(step => {
            const done = step.state === "completed";
            const current = !done && task?.href.includes(`/actividades/${step.id}`);
            return <li key={step.id} aria-current={current ? "step" : undefined}>
              {done ? <CheckCircle className={styles.reached} size={18} weight="fill" aria-hidden /> : <Circle size={18} aria-hidden />}
              <span>{step.title}: {done ? "completada" : current ? "actividad actual" : "pendiente"}</span>
            </li>;
          })}
        </ol> : null}
      </LearningDashboardSummary> : null}
      {routes.map(route => <GuidedRoute key={route.card.enrollmentId} {...route} />)}
    </div>
  </section>;
}
