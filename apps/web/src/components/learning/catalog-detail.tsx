import { learningRouteHref } from "@/lib/learning-navigation";
import { AutoUpgrade } from "./v2/upgrade";
import { ResourceLink } from "./v2/resources";
import { StudyTools } from "./v2/path-screen";
import Link from "next/link";
import { ArrowCounterClockwise, CaretRight, Check } from "@phosphor-icons/react";
import { useEffect, useState } from "react";
import { createV2Reader } from "./v2/client";
import { activityFormats, activityTitle, recommendationTitle, unitActivityProgress } from "./v2/curriculum-model";
import { stateMatches, type V2Card, type V2Path, type V2State } from "./v2/model";
import { authorizedMaintenanceTarget, RouteAction } from "./v2/route-action";
import styles from "./catalog.module.css";

export function CatalogDetail({ card, state: snapshot, origin, initialPath, focusUnit }: {
  card: V2Card; state: V2State | null; origin?: string; initialPath?: V2Path; focusUnit?: string;
}) {
  const [loaded, setPath] = useState<V2Path | null>();
  const path = initialPath ?? loaded;
  const state = stateMatches(path ?? card, snapshot) ? snapshot : null;
  const [retry, setRetry] = useState(0);
  const [repeat, setRepeat] = useState(false);
  useEffect(() => {
    if (initialPath) return;
    const controller = new AbortController();
    createV2Reader().path(card.slug, controller.signal).then(({ path }) => {
      if (!controller.signal.aborted) setPath(path.pathId === card.id && path.pathVersionId === card.pathVersionId &&
        path.enrollmentId === card.enrollmentId ? path : null);
    }).catch(() => { if (!controller.signal.aborted) setPath(null); });
    return () => controller.abort();
  }, [card.slug, card.id, card.enrollmentId, card.pathVersionId, retry, initialPath]);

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
  const selected = focusUnit ?? state?.nextActionContext?.unitKey;
  useEffect(() => {
    if (!focusUnit) return;
    const frame = requestAnimationFrame(() => document.getElementById("leccion-" + focusUnit)?.scrollIntoView({ block: "nearest" }));
    return () => cancelAnimationFrame(frame);
  }, [focusUnit]);
  return <article className={styles.detail}>
    {initialPath && state && !paused && path?.access === "enrolled" && path.updateVersionId && !state.openReviewId && state.nextAction.kind !== "resume" &&
      <AutoUpgrade key={state.enrollmentId} enrollmentId={state.enrollmentId} expectedVersion={state.rowVersion} targetVersionId={path.updateVersionId} />}
    <div className={styles.summary}>
      <div className={styles.info}>
        <div>
          <div className={styles.meta}>
            <span data-status={complete ? "completadas" : card.enrollmentId ? "iniciadas" : "pendientes"}>
              {complete ? "Completada" : card.enrollmentId ? "En curso" : "Pendiente"}
            </span>
            {total != null && done != null && <span>{done} de {total} actividades</span>}
          </div>
          <h2>{card.title}</h2>
        </div>
        {percent !== null && <div className={styles.score}><strong>{percent}%</strong>Progreso</div>}
      </div>
      {percent !== null && <div className={styles.track} data-done={percent === 100}><i style={{width: percent + "%"}} /></div>}
      {state && state.dispensedActivities > 0 && <p>{state.dispensedActivities} ya cubiertas por conocimientos previos</p>}
      {path === undefined ? <p role="status">Cargando actividades…</p> : path === null ?
        <p role="alert">No se pudo confirmar la ruta. <button onClick={() => { setPath(undefined); setRetry(retry + 1); }}>Reintentar</button></p> :
        paused ? <p role="status">Ruta en mantenimiento. Tu progreso está guardado.</p> :
        <div className={styles.actions}>
          {path.updateVersionId && !initialPath ?
            <Link href={learningRouteHref(card.slug, { unit: selected ?? undefined, origin })}>Ver ruta</Link> :
            <RouteAction path={path} state={state} returnTo={origin} showReason={false}
              label={state?.nextAction.kind === "resume" ? "Retomar sesión" : state?.nextAction.kind === "activity" ? "Continuar" : undefined} />}
          {canRepeat && <button aria-pressed={repeat} onClick={() => setRepeat(!repeat)}>
            <ArrowCounterClockwise aria-hidden />{repeat ? "Ver todas" : "Repetir completadas"}
          </button>}
        </div>}
      {path && <div className={styles.tools}>
        {!paused && path.access === "available" && path.hasDiagnostic &&
          <RouteAction path={path} state={null} diagnostic label="Hacer diagnóstico" appearance="secondary" returnTo={origin} />}
        <ResourceLink unit={focusUnit} cards={path.units.some(unit => unit.flashcards?.length)} slug={path.slug} returnTo={origin} />
        {state && !paused && path.access === "enrolled" && <StudyTools path={path} state={state} />}
      </div>}
      {next && !repeat && <p>Siguiente: <span>{activityTitle(next)}</span></p>}
    </div>
    {path && <div className={styles.units} key={String(repeat)}>
      {!path.units.length && <p role="status">Esta ruta no tiene unidades disponibles.</p>}
      {path.units.map(unit => {
        const count = unitActivityProgress(unit, state);
        const activities = unit.activities ?? [];
        const items = repeat ? activities.filter(item => progress.get(item.key) === "completed" && allowed(item.key)) : activities;
        if (repeat && !items.length) return null;
        const completed = count ? count.completed + count.covered : 0;
        const size = count?.total ?? activities.filter(item => item.required && item.phase !== "remediate").length;
        return <details key={unit.key} id={`leccion-${unit.key}`} open={repeat || unit.key === selected}>
          <summary className={styles.unit}>
            <CaretRight aria-hidden /><span className={styles.copy}>{unit.title}</span>
            <b data-done={!!size && completed === size}>{count || !card.enrollmentId ? completed + "/" : ""}{size}</b>
          </summary>
          {!!unit.flashcards?.length && <Link className={styles.unit}
            href={learningRouteHref(path.slug, { unit: unit.key, tab: "resources", origin }).split("#")[0] + "#tarjetas-" + unit.key}>
            Flashcards de la unidad · {unit.flashcards.length}
          </Link>}
          {items.map(item => {
            const status = progress.get(item.key);
            const finished = status === "completed" || status === "dispensed";
            const current = item === next;
            return <div key={item.key} id={`actividad-${item.key}`} className={styles.activity} data-done={finished} aria-current={current ? "step" : undefined}>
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
          {!items.length && <p>Sin actividades disponibles.</p>}
        </details>;
      })}
    </div>}
  </article>;
}
