"use client";

import type { ReactNode } from "react";
import type { RoutePackage } from "@cediah/contracts";
import { DependenciesV2 } from "./dependencies";
import { FieldV2, type FormIssueV2 } from "./sources-fields";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";
import { EditorDisclosureV2 } from "./editor-disclosure";
import { sourceLabelV2 } from "./source-labels";

type Objective = RoutePackage["objectives"][number];
export const objectiveVerbsV2: Record<Objective["verb"], string> = { identify: "Identificar", recall: "Recordar", relate: "Relacionar", differentiate: "Diferenciar", explain: "Explicar", predict: "Predecir", order: "Ordenar", apply: "Aplicar", integrate: "Integrar" };
const importance: Record<Objective["criticality"], string> = { core: "Esencial", high_yield: "Prioritario", supporting: "Complementario", detail: "Detalle" };

export function objectiveDeletionBlockV2(pkg: RoutePackage, key: string) {
  if (pkg.activities.some((item) => item.objectiveKey === key || item.relatedObjectiveKeys.includes(key))) return "Este objetivo está vinculado a actividades. Reasígnalas antes de eliminarlo.";
  if (pkg.assessments.some((item) => item.objectiveKeys.includes(key))) return "Este objetivo está incluido en evaluaciones. Retíralo de ellas antes de eliminarlo.";
  return null;
}
export function deleteObjectiveV2(pkg: RoutePackage, key: string): RoutePackage {
  if (objectiveDeletionBlockV2(pkg, key)) return pkg;
  return { ...pkg, objectives: pkg.objectives.filter((item) => item.key !== key).map((item) => ({ ...item, prerequisiteKeys: item.prerequisiteKeys.filter((value) => value !== key) })), units: pkg.units.map((unit) => ({ ...unit, objectiveKeys: unit.objectiveKeys.filter((value) => value !== key) })), reviewPlan: { objectiveKeys: pkg.reviewPlan.objectiveKeys.filter((value) => value !== key) } };
}
export function moveObjectiveV2(pkg: RoutePackage, key: string, unitKey: string): RoutePackage {
  if (!pkg.units.some((unit) => unit.key === unitKey)) return pkg;
  const activityKeys = pkg.activities.filter((activity) => activity.objectiveKey === key).map((activity) => activity.key);
  return { ...pkg, objectives: pkg.objectives.map((item) => item.key === key ? { ...item, unitKey } : item), units: pkg.units.map((unit) => ({ ...unit, objectiveKeys: [...unit.objectiveKeys.filter((value) => value !== key), ...(unit.key === unitKey ? [key] : [])], activityKeys: [...unit.activityKeys.filter((value) => !activityKeys.includes(value)), ...(unit.key === unitKey ? activityKeys : [])] })) };
}
export function ObjectiveSettingsV2({ pkg, objective, path, issues, disabled, change, selectUnit, children }: {
  children: ReactNode;
  pkg: RoutePackage; objective: Objective; path: string; issues: FormIssueV2[]; disabled: boolean;
  change: (next: RoutePackage) => void; selectUnit: (key: string) => void;
}) {
  function patch(values: Partial<Objective>) {
    change({ ...pkg, objectives: pkg.objectives.map(item => item === objective ? { ...item, ...values } : item) });
  }
  return <EditorDisclosureV2 title="Ajustes del objetivo">
    <div className={local.objectiveFields}>
        <FieldV2 label="Unidad" path={`${path}.unitKey`} issues={issues}>{(input) => <select {...input} value={objective.unitKey} onChange={event => {
          change(moveObjectiveV2(pkg, objective.key, event.target.value));
          selectUnit(event.target.value);
        }}>{!pkg.units.some((unit) => unit.key === objective.unitKey) ? <option value={objective.unitKey}>Unidad ausente: selecciona otra</option> : null}{pkg.units.map((unit) => <option key={unit.key} value={unit.key}>{unit.title || "Unidad sin título"}</option>)}</select>}</FieldV2>
        <FieldV2 label="Acción del estudiante" path={`${path}.verb`} issues={issues}>{(input) => <select {...input} value={objective.verb} onChange={(event) => patch({ verb: event.target.value as Objective["verb"] })}>{Object.entries(objectiveVerbsV2).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</FieldV2>
        <FieldV2 label="Prioridad" path={`${path}.criticality`} issues={issues}>{(input) => <select {...input} value={objective.criticality} onChange={(event) => { const criticality = event.target.value as Objective["criticality"]; patch({ criticality, required: criticality === "core" || objective.required }); }}>{Object.entries(importance).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</FieldV2>
        <label className={`${styles.checkboxRow} ${local.objectiveRequired}`}><input data-field-path={`${path}.required`} disabled={disabled || objective.criticality === "core"} type="checkbox" checked={objective.required} onChange={(event) => patch({ required: event.target.checked })} />Obligatorio{objective.criticality === "core" ? " (objetivo esencial)" : ""}</label>
      </div>
      {children}
      <EditorDisclosureV2 title="Fuentes del objetivo" initiallyOpen={!objective.sourceKeys.length}>
        <p className={local.contextNote}>Las nuevas actividades heredarán estas fuentes.</p>
        <fieldset className={`${local.choices} ${local.objectiveSources}`} data-field-path={`${path}.sourceKeys`} tabIndex={-1}>
          <legend className={local.visuallyHidden}>Fuentes del objetivo</legend>
          {pkg.sources.map(source => <label className={`${styles.checkboxRow} ${local.sourceChoice}`} key={source.key}>
            <input type="checkbox" checked={objective.sourceKeys.includes(source.key)} onChange={event => patch({
              sourceKeys: event.target.checked ? [...objective.sourceKeys, source.key] : objective.sourceKeys.filter(key => key !== source.key),
            })} />
            <span>{sourceLabelV2(pkg.sources, source)}{source.locator.heading && !source.title.includes(source.locator.heading) ? <small>{source.locator.heading}</small> : null}</span>
          </label>)}
          {!pkg.sources.length ? <p className={styles.fieldHint}>Añade una fuente en «Detalles».</p> : null}
          {objective.sourceKeys.some(key => !pkg.sources.some(source => source.key === key)) ? <p role="alert" className={styles.fieldError}>Hay una fuente ausente. <button className={styles.textButton} type="button" onClick={() => patch({ sourceKeys: objective.sourceKeys.filter(key => pkg.sources.some(source => source.key === key)) })}>Retirar referencias ausentes</button></p> : null}
        </fieldset>
      </EditorDisclosureV2>
      <EditorDisclosureV2 title="Requisitos previos"><DependenciesV2 pkg={pkg} objectiveKey={objective.key} disabled={disabled} issues={issues} onChange={change} /></EditorDisclosureV2>
  </EditorDisclosureV2>;
}
