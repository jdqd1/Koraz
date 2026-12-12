"use client";

import { CaretDown, CaretLeft, CaretRight, Check } from "@phosphor-icons/react/dist/ssr";
import { useSearchParams } from "next/navigation";
import { RouteDetailContent } from "../route-detail-content";
import { contextFromQuery, learningRouteHref, type LearningRouteContext } from "@/lib/learning-navigation";
import { stateMatches, type V2Path, type V2State } from "./model";
import { UnitActivities, CurriculumResources } from "./curriculum";
import { actionLocation, unitActivityProgress, type V2Unit } from "./curriculum-model";
import { UnitObjectiveStatus } from "./signals";
import styles from "./curriculum.module.css";

function UnitMeta({ unit, state, progress = unitActivityProgress(unit, state) }: {
  unit: V2Unit; state: V2State | null; progress?: ReturnType<typeof unitActivityProgress>;
}) {
  return <span className={styles.unitMeta}>
    <UnitObjectiveStatus objectives={unit.objectives} state={state} />
    {progress?.total ? <span>{progress.completed} de {progress.total} actividades{progress.covered ? ` · ${progress.covered} ya cubiertas` : ""}</span>
      : <span>{unit.activities ? `${unit.activities.length} actividades` : `${unit.objectives.length} objetivos`}</span>}
  </span>;
}

export function RouteContent({ path, state: snapshot, focusUnit, returnTo, context }: {
  path: V2Path; state: V2State | null; focusUnit?: string; returnTo?: string | null; context?: LearningRouteContext;
}) {
  const state = stateMatches(path, snapshot) ? snapshot : null;
  const params = useSearchParams();
  const query = contextFromQuery(Object.fromEntries(params));
  const { units } = path;
  const recommended = state && actionLocation(path, state).unit;
  const selected = units.find(unit => unit.key === query.unit)
    ?? units.find(unit => unit.activities?.some(activity => activity.key === query.activity))
    ?? units.find(unit => unit.objectives.some(objective => objective.key === query.objective))
    ?? units.find(unit => unit.key === (context?.unit ?? focusUnit))
    ?? recommended ?? units[0];
  if (!selected) return <p className={styles.empty} role="status">Esta ruta no tiene unidades disponibles.</p>;
  const index = units.indexOf(selected);
  function choose(unit?: V2Unit) {
    if (!unit || unit === selected) return;
    const current = contextFromQuery(Object.fromEntries(new URLSearchParams(window.location.search)));
    const href = learningRouteHref(path.slug, { unit: unit.key, tab: current.tab, origin: current.origin ?? returnTo });
    window.history.pushState(null, "", href);
    requestAnimationFrame(() => {
      const heading = document.getElementById("leccion-" + unit.key);
      if (heading && heading.getBoundingClientRect().top < 90) heading.scrollIntoView({ block: "start" });
    });
  }
  const heading = <div className={styles.activeUnit} data-unit-nav>
    {units.length > 1 ? <button type="button" onClick={() => choose(units[index - 1])} disabled={!index} aria-label="Unidad anterior"><CaretLeft size={19} aria-hidden /></button> : null}
    <div className={styles.selection}>
      <span>Unidad {index + 1} de {units.length}{units.length > 1 ? <CaretDown size={15} aria-hidden /> : null}</span>
      <h2 aria-live="polite" id={`leccion-${selected.key}`} tabIndex={-1} data-unit-key={selected.key}>{selected.title}</h2>
      <UnitMeta unit={selected} state={state} />
      {units.length > 1 ? <select aria-label="Cambiar de unidad" value={selected.key} onChange={event => choose(units[event.currentTarget.selectedIndex])}>
        {units.map((unit, i) => <option value={unit.key} key={unit.key}>{i + 1}. {unit.title}</option>)}
      </select> : null}
    </div>
    {units.length > 1 ? <button type="button" onClick={() => choose(units[index + 1])} disabled={index === units.length - 1} aria-label="Unidad siguiente"><CaretRight size={19} aria-hidden /></button> : null}
  </div>;
  return <div className={styles.workspace}>
    {units.length > 1 ? <nav className={styles.index} data-unit-nav aria-label="Unidades de la ruta">
      <h2>Unidades <span>{units.length}</span></h2>
      {units.map((unit, i) => {
        const progress = unitActivityProgress(unit, state);
        const done = !!progress?.total && progress.completed + progress.covered === progress.total;
        return <button key={unit.key} type="button" aria-current={unit === selected ? "true" : undefined} onClick={() => choose(unit)}>
          <span className={styles.unitNumber} data-done={done}>{done ? <Check size={18} aria-hidden /> : i + 1}</span>
          <span className={styles.unitCopy}>
            <strong>{unit.title}</strong>
            <UnitMeta unit={unit} state={state} progress={progress} />
          </span>
        </button>;
      })}
    </nav> : null}
    <RouteDetailContent slug={path.slug} context={{ ...context, unit: selected.key }} unitHeader={heading}
      activities={<UnitActivities key={selected.key} path={path} state={state} unit={selected} returnTo={returnTo} />}
      resources={<CurriculumResources path={path} unit={selected} returnTo={returnTo} />} />
  </div>;
}
