import Link from "next/link";
import { ArrowCounterClockwise, CaretRight, Check } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { createV2Reader } from "./v2/client";
import { activityFormats, activityTitle, recommendationTitle, unitActivityProgress } from "./v2/curriculum-model";
import { routeHref, type V2Card, type V2Path, type V2State } from "./v2/model";
import { authorizedMaintenanceTarget, RouteAction } from "./v2/route-action";
import styles from "./catalog.module.css";

export function CatalogDetail({ card, state, origin }: { card: V2Card; state: V2State | null; origin?: string }) {
  const [path, setPath] = useState<V2Path | null>();
  const [retry, setRetry] = useState(0);
  const [repeat, setRepeat] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    createV2Reader().path(card.slug, controller.signal).then(({ path }) => {
      if (!controller.signal.aborted) setPath(path.pathId === card.id && path.pathVersionId === card.pathVersionId &&
        path.enrollmentId === card.enrollmentId ? path : null);
    }).catch(() => { if (!controller.signal.aborted) setPath(null); });
    return () => controller.abort();
  }, [card.slug, card.id, card.enrollmentId, card.pathVersionId, retry]);

  const complete = card.completed || state?.completedAt;
  const done = state ? state.completedActivities + state.dispensedActivities : complete ? card.activityCount : card.enrollmentId ? undefined : 0;
  const total = state?.plannedRequiredActivities ?? card.activityCount ?? path?.units.reduce((sum, unit) =>
    sum + (unit.activities?.filter(item => item.required && item.phase !== "remediate").length ?? 0), 0);
  const percent = complete ? 100 : total && done !== undefined ? Math.round(done * 100 / total) : null;
  const paused = path?.availability === "maintenance" || state?.availability === "maintenance";
  const next = path && state && !paused && path.access === "enrolled" && ["activity", "resume"].includes(state.nextAction.kind)
    ? recommendationTitle(path, state).activity : null;
  const progress = new Map(state?.activityProgress?.map(item => [item.key, item.status]));
  function allowed(key: string) {
    return !!state && !paused && path?.access === "enrolled" && authorizedMaintenanceTarget(state, { kind: "activity", key });
  }
  const canRepeat = path?.units.some(unit => unit.activities?.some(item => progress.get(item.key) === "completed" && allowed(item.key)));
  const href = routeHref(card.slug, state?.nextActionContext?.unitKey ?? undefined, origin);
  return <article className={styles.detail}>
    <div className={styles.summary}>
      <div className={styles.info}>
        <div>
          <div className={styles.meta}>
            <span data-status={complete ? "completadas" : card.enrollmentId ? "iniciadas" : "pendientes"}>
              {complete ? "Completada" : card.enrollmentId ? "En curso" : "Pendiente"}
            </span>
            {total != null && done != null && <span>{done} de {total} actividades</span>}
          </div>
          <h2><Link href={href} title="Ver ruta completa" prefetch={false} aria-label={"Abrir ruta " + card.title}>{card.title}</Link></h2>
        </div>
        {percent !== null && <div className={styles.score}><strong>{percent}%</strong>Progreso</div>}
      </div>
      {percent !== null && <div className={styles.track} data-done={percent === 100}><i style={{width: percent + "%"}} /></div>}
      {state && state.dispensedActivities > 0 && <p>{state.dispensedActivities} ya cubiertas por conocimientos previos</p>}
      {path === undefined ? <p role="status">Cargando actividades…</p> : path === null ?
        <p role="alert">No se pudo confirmar la ruta. <button onClick={() => { setPath(undefined); setRetry(retry + 1); }}>Reintentar</button> · <Link href={href}>Ver ruta</Link></p> :
        paused ? <p role="status">Ruta en mantenimiento. Tu progreso está guardado.</p> :
        <div className={styles.actions}>
          {path.updateVersionId || (state && !["activity", "resume"].includes(state.nextAction.kind) && !canRepeat)
            ? <Link href={href}>Ver ruta</Link> :
            <RouteAction path={path} state={state} returnTo={origin} showReason={false}
              label={state?.nextAction.kind === "resume" ? "Retomar sesión" : state?.nextAction.kind === "activity" ? "Continuar" : undefined} />}
          {canRepeat && <button aria-pressed={repeat} onClick={() => setRepeat(!repeat)}>
            <ArrowCounterClockwise aria-hidden />{repeat ? "Ver todas" : "Repetir completadas"}
          </button>}
        </div>}
      {next && !repeat && <p>Siguiente: <span>{activityTitle(next)}</span></p>}
    </div>
    {path && <div className={styles.units} key={String(repeat)}>
      {path.units.map(unit => {
        const count = unitActivityProgress(unit, state);
        const activities = unit.activities ?? [];
        const items = repeat ? activities.filter(item => progress.get(item.key) === "completed" && allowed(item.key)) : activities;
        if (repeat && !items.length) return null;
        const completed = count ? count.completed + count.covered : 0;
        const size = count?.total ?? activities.filter(item => item.required && item.phase !== "remediate").length;
        return <details key={unit.key} open={repeat}>
          <summary className={styles.unit}>
            <CaretRight aria-hidden /><span className={styles.copy}>{unit.title}</span>
            <b data-done={!!size && completed === size}>{count || !card.enrollmentId ? completed + "/" : ""}{size}</b>
          </summary>
          {items.map(item => {
            const status = progress.get(item.key);
            const finished = status === "completed" || status === "dispensed";
            const current = item === next;
            return <div key={item.key} className={styles.activity} data-done={finished} aria-current={current ? "step" : undefined}>
              <span className={styles.marker}>{finished && <Check size={13} weight="bold" aria-label="Completada" />}</span>
              <div className={styles.copy}>
                {activityTitle(item)}
                <div className={styles.tags}>
                  <span>{activityFormats[item.kind]}</span>
                  {current && "Siguiente"}{status === "dispensed" && "Ya cubierta"}{!item.required && " Opcional"}
                </div>
              </div>
              {allowed(item.key) && <RouteAction path={path} state={state} returnTo={origin} appearance="secondary" showReason={false}
                target={current && state?.nextAction.kind === "resume" ? undefined : { kind: "activity", key: item.key }}
                label={finished ? "Repetir" : "Abrir " + activityTitle(item)} icon={finished ? undefined : "next"} />}
            </div>;
          })}
          {!items.length && <Link className={styles.unit} href={routeHref(card.slug, unit.key, origin)}>Ver unidad</Link>}
        </details>;
      })}
    </div>}
  </article>;
}
