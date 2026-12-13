import { MaintenanceSection } from "./maintenance-section";
import Link from "next/link";
import { routeHref, stateMatches, type V2Path, type V2State } from "./model";
import { RouteReason } from "./route-reason";
import { RouteAction } from "./route-action";
import { RouteSignals } from "./signals";
import { DiagnosticPanel } from "./diagnostic";
import { GatePanel } from "./gate";
import { RemediationPanel } from "./remediation";
import { MaintenancePanel, MaintenanceDate } from "./maintenance";
import styles from "./maintenance.module.css";
import routeStyles from "./path-screen.module.css";
import { ArrowLeft, ArrowsClockwise, CheckCircle, SquaresFour } from "@phosphor-icons/react/dist/ssr";

export function V2ReviewScreen({ path, state }: { path: V2Path; state: V2State | null }) {
  const confirmed = stateMatches(path, state) && path.access === "enrolled" ? state : null;
  return <main className={`learning-main ${routeStyles.screen} ${styles.screen}`} data-engine-version="guided-v2">
    <Link className={routeStyles.back} href="/aprendizaje/repaso"><ArrowLeft size={18} aria-hidden />Todos mis repasos</Link>
    <header className={styles.reviewHeader}><h1>Repaso y práctica</h1><span>{path.title}</span></header>
    {confirmed ? <>
      <section className={routeStyles.nextStep} aria-label="Práctica recomendada">
        <h2>{confirmed.dueReviews ? `${confirmed.dueReviews} ${confirmed.dueReviews === 1 ? "objetivo pendiente" : "objetivos pendientes"} de repaso` : "Sin repasos pendientes"}</h2>
        <RouteAction path={path} state={confirmed} showReason={false} />
        {confirmed.nextAction.kind === "none" ? <p><RouteReason reason={confirmed.nextAction.reason} timeZone={confirmed.maintenance?.timeZone} relativeTo={confirmed.maintenance?.generatedAt} /></p> :
          <details className={styles.help}>
            <summary>Ver recomendación</summary>
            <p><RouteReason reason={confirmed.nextAction.reason} timeZone={confirmed.maintenance?.timeZone} relativeTo={confirmed.maintenance?.generatedAt} /></p>
            {confirmed.dueReviews ? <p>Puedes continuar aprendiendo sin vaciar todos los repasos.</p> : null}
          </details>}
        <div className={styles.actions}><Link href={routeHref(path.slug)}>Consultar esta ruta</Link><Link href="/aprendizaje">Consultar otras rutas</Link></div>
      </section>
      <section className={routeStyles.progress} aria-label="Tu progreso"><h2>Tu progreso</h2><RouteSignals state={confirmed} appearance="review" /></section>
      <ReviewQueuePanel path={path} state={confirmed} />
      <RemediationPanel path={path} state={confirmed} />
      <GatePanel path={path} state={confirmed} />
      <MaintenancePanel path={path} state={confirmed} />
      <AvailableBranches path={path} state={confirmed} />
      <DiagnosticPanel path={path} state={confirmed} />
    </> : <section className={styles.panel} role="alert"><h2>Estado por confirmar</h2><p>{path.access === "revoked" ? "El acceso a esta ruta no está disponible. Tu historial se conserva." : "No pudimos cargar el estado confirmado de esta ruta. Vuelve a abrirla para revisar las opciones disponibles."}</p><Link href={routeHref(path.slug)}>Volver a la ruta</Link></section>}
  </main>;
}

export function ReviewQueuePanel({ path, state, inline }: { path: V2Path; state: V2State; inline?: boolean }) {
  const maintenance = state.maintenance;
  const action = state.nextAction;
  const batch = maintenance?.reviewBatch ?? [];
  const objectives = path.units.flatMap(unit => unit.objectives);
  const title = (key: string) => objectives.find(objective => objective.key === key)?.title ?? "Objetivo para repasar";

  // Only display dates already scheduled by the server. A pending count alone never authorizes a launch.
  if (!batch.length) {
    if (!inline) return null;
    if (action.kind === "review" || action.kind === "retention") return <section className={styles.available}>
      <h3>{action.kind === "retention" ? "Comprobación disponible" : "Repaso disponible"}</h3>
      <RouteAction path={path} state={state} showReason={false} />
      {action.kind === "review" ? <p>Puedes hacer hasta 10 repasos o seguir con otra actividad.</p> : null}
    </section>;
    if (!maintenance || state.dueReviews) return <p role="status" className={styles.note}>
      {state.dueReviews ? "Hay repasos pendientes, pero ninguno disponible ahora." : "Actualiza la ruta para consultar tus repasos."}
    </p>;
    const upcoming = maintenance.agenda
      .filter(item => Date.parse(item.dueAt) > Date.parse(maintenance.generatedAt))
      .sort((a, b) => Date.parse(a.dueAt) - Date.parse(b.dueAt))[0];
    return <div className={styles.upcoming}>
      <CheckCircle size={22} weight="fill" aria-hidden />
      <div>
        <strong>Sin repasos pendientes</strong>
        {upcoming ? <p>Próximo repaso <MaintenanceDate value={upcoming.dueAt} timeZone={maintenance.timeZone} relativeTo={maintenance.generatedAt} friendly /></p> : null}
      </div>
    </div>;
  }
  const recommendedKey = action.kind === "review" ? action.key : null;
  const ordered = inline && recommendedKey
    ? [...batch].sort((a, b) => Number(b.key === recommendedKey) - Number(a.key === recommendedKey))
    : batch;
  const visible = inline && ordered.length > 3 ? 2 : ordered.length;
  function reviewItem(item: typeof batch[number]) {
    const recommended = item.key === recommendedKey;
    return <li key={item.objectiveKey}>
      <div><strong>{title(item.objectiveKey)}</strong>
        <p>Pendiente desde <MaintenanceDate value={item.dueAt} timeZone={maintenance?.timeZone} compact /></p>
      </div>
      <RouteAction path={path} state={state} target={{ kind: "review", key: item.key }} label="Repasar"
        showReason={false} appearance={inline && recommended ? "primary" : "secondary"} />
    </li>;
  }
  return <MaintenanceSection inline={inline} label="Grupo de repaso" open heading={inline ? null :
    <><ArrowsClockwise size={20} aria-hidden /><h2>Repasos disponibles</h2><span className={styles.badge}>{batch.length}</span></>}>
    <ol className={styles.reviewList}>{ordered.slice(0, visible).map(reviewItem)}</ol>
    {ordered.length > visible ? <details className={styles.more}>
      <summary>Más repasos ({ordered.length - visible})</summary>
      <ol className={styles.reviewList} start={visible + 1}>{ordered.slice(visible).map(reviewItem)}</ol>
    </details> : null}
    {!inline ? <details className={styles.help}>
      <summary>Cómo funcionan los repasos</summary>
      <p>Cada objetivo abre su propia práctica. Verás hasta diez a la vez y puedes parar cuando quieras.</p>
    </details> : null}
  </MaintenanceSection>;
}

export function AvailableBranches({ path, state, inline }: { path: V2Path; state: V2State; inline?: boolean }) {
  const activities = state.maintenance?.activities;
  if (!activities?.length) return null;
  const objectives = path.units.flatMap(unit => unit.objectives);
  return <MaintenanceSection inline={inline} label="Otras ramas disponibles" heading={<><SquaresFour size={20} aria-hidden /><h2>Otras actividades</h2></>}><ul className={styles.reviewList}>{activities.map(item => <li key={item.key}><div><strong>{objectives.find(objective => objective.key === item.objectiveKey)?.title ?? "Objetivo disponible"}</strong><p>{item.reason}</p></div><RouteAction path={path} state={state} target={{ kind: "activity", key: item.key }} label={item.reason.startsWith("Ir a comprobar") ? "Ir a comprobar" : "Practicar este objetivo"} showReason={false} appearance="secondary" /></li>)}</ul>
  </MaintenanceSection>;
}

export function RouteMaintenance({ path, state }: { path: V2Path; state: V2State }) {
  if (!stateMatches(path, state) || path.access !== "enrolled") return null;
  const action = state.nextAction;
  return <div className={styles.practice}>
    {action.kind === "resume" ? <section className={styles.available}>
      <h3>Hay una sesión abierta</h3>
      <p>Termínala antes de empezar otra práctica.</p>
      <RouteAction path={path} state={state} label="Retomar sesión" showReason={false} />
    </section> : <ReviewQueuePanel path={path} state={state} inline />}
    <RemediationPanel path={path} state={state} inline />
    <GatePanel path={path} state={state} />
    <MaintenancePanel path={path} state={state} />
    <AvailableBranches path={path} state={state} />
  </div>;
}
