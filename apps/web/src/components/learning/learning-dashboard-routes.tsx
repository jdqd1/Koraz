import Image from "next/image";
import Link from "next/link";
import { ArrowRight, ArrowsClockwise, CaretDown, CheckCircle, Circle, Target } from "@phosphor-icons/react/dist/ssr";
import type { LearningOverview } from "@/lib/server/learning-overview";
import { requiredActivityLabel, v2RouteSummary } from "./route-summary";
import { covers, routeHref, routeSignals } from "./v2/model";
import styles from "./learning-dashboard-routes.module.css";

type DashboardRoute = LearningOverview["v2Routes"][number];

function RouteCard({ card, state }: DashboardRoute) {
  const progress = state && v2RouteSummary(state);
  const signals = state && routeSignals(state);

  return (
    <article className={styles.card}>
      <div className={styles.header}>
        <Image className={styles.cover} src={covers[card.coverKey]} alt="" width={64} height={64} />
        <div>
          <h3><Link href={routeHref(card.slug)}>{card.title}</Link></h3>
          {signals && signals.review > 0 && (
            <p className={styles.review}>
              <ArrowsClockwise size={17} weight="bold" aria-hidden />
              {signals.review} {signals.review === 1 ? "repaso pendiente" : "repasos pendientes"}
            </p>
          )}
          {signals && signals.reinforcement > 0 && (
            <p className={styles.reinforce}>
              <Target size={17} aria-hidden />
              {signals.reinforcement} {signals.reinforcement === 1 ? "objetivo" : "objetivos"} por reforzar
            </p>
          )}
        </div>
      </div>

      {state && progress && signals ? (
        <>
          {progress.required > 0 && (
            <div className={styles.progress}>
              <div aria-hidden="true">
                <span>Actividades completadas</span>
                <strong>{progress.completed} de {progress.required}</strong>
              </div>
              <progress aria-label={requiredActivityLabel(progress)} value={progress.completed} max={progress.required} />
            </div>
          )}
          <details className={styles.details}>
            <summary>Detalles <CaretDown size={16} aria-hidden /></summary>
            <ul>
              {[
                { label: signals.completion, reached: state.completedAt },
                { label: signals.mastery, reached: state.masteredAt },
                { label: signals.consolidation, reached: state.consolidatedAt },
              ].map(({ label, reached }) => (
                <li key={label}>
                  {reached ? <CheckCircle className={styles.reached} size={18} weight="fill" aria-hidden /> : <Circle size={18} aria-hidden />}
                  {label}
                </li>
              ))}
            </ul>
            {progress.covered ? (
              <p>{progress.covered} {progress.covered === 1 ? "actividad cubierta" : "actividades cubiertas"} por aprendizaje previo.</p>
            ) : null}
          </details>
        </>
      ) : <p className={styles.notice} role="status">No pudimos cargar tu progreso.</p>}

      <Link
        className={styles.action}
        href={routeHref(card.slug, state?.nextActionContext?.unitKey ?? undefined)}
        aria-label={`Abrir ruta ${card.title}`}
      >
        Abrir ruta <ArrowRight size={18} weight="bold" aria-hidden />
      </Link>
    </article>
  );
}

export function LearningDashboardRoutes({ routes, unavailable }: {
  routes: LearningOverview["v2Routes"]; unavailable: boolean;
}) {
  if (!routes.length && !unavailable) return null;
  return (
    <section className={styles.routes} aria-labelledby="dashboard-routes-title">
      <div className="section-heading-row"><h2 id="dashboard-routes-title">Mis rutas</h2></div>
      {unavailable && <p className={styles.notice} role="alert">No pudimos cargar todas tus rutas. <Link href="/dashboard">Reintentar</Link></p>}
      {routes.map(route => <RouteCard key={route.card.enrollmentId} {...route} />)}
    </section>
  );
}
