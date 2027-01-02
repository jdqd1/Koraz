"use client";

import type { ReactNode } from "react";
import { ArrowUp, ArrowDown, Trash } from "@phosphor-icons/react";
import { addActivityV2, replaceActivityV2, activityTypesV2 } from "./activity-model";
import type { RouteActivity, RoutePackage } from "@cediah/contracts";
import type { ActivityFieldsPropsV2 } from "./activity-fields";
import { FieldV2 } from "./sources-fields";
import { nextLocalKeyV2 } from "./editor-model";
import { moveEntryV2 } from "./visual-presets";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";
type Case = Extract<RouteActivity, {kind: "case"}>;

export function caseChildrenV2(pkg: RoutePackage, activity: Case, stageKey: string) {
  const reserved = new Set(pkg.activities.filter((item) => item.kind === "case").flatMap((item) => item.payload.stages.filter((stage) => item.key !== activity.key || stage.key !== stageKey).map((stage) => stage.childActivityKey)));
  return pkg.activities.filter((item) => item.kind !== "case" && item.key !== activity.key && item.objectiveKey === activity.objectiveKey && item.use === activity.use && !reserved.has(item.key)
    && !pkg.assessments.some((assessment) => assessment.candidateActivityKeys.includes(item.key)));
}
export function CaseFieldsV2({ activity, pkg, path, issues, onChange, onPackage, renderChild }: ActivityFieldsPropsV2<Case> & {renderChild?: (fields: ActivityFieldsPropsV2) => ReactNode}) {
  const stages = activity.payload.stages;
  const patch = (next: Case["payload"]["stages"]) => onChange({ ...activity, payload: { stages: next } });
  return <div className={local.stack}>    {stages.map((stage, i) => { const options = caseChildrenV2(pkg, activity, stage.key);
      const child = options.find(item=>item.key===stage.childActivityKey);
      const create = ["single_choice","short_answer","match","image_target","study","sequence"] as const;
      function link(key:string) {
        const kind = create.find(item => "new:"+item === key);
        const next = kind ? addActivityV2(pkg,kind,activity.objectiveKey) : pkg;
        if (kind && next===pkg) return;
        const updated = stages.map(entry=>entry===stage ? {...entry,childActivityKey:kind ? next.activities.at(-1)!.key : key} : entry);
        if (kind) onPackage?.(replaceActivityV2(next,{...activity,payload:{stages:updated}}));
        else patch(updated);
      }
      return <fieldset key={stage.key} className={local.choices}><legend>{options.find(item => item.key === stage.childActivityKey)?.displayTitle || `Etapa ${i + 1}`}</legend><div className={local.stack}>
      <FieldV2 label={`Datos de la etapa ${i + 1}`} path={`${path}.payload.stages.${i}.narrative`} issues={issues}>{(input) => <textarea {...input} rows={3} maxLength={4000} value={stage.narrative} onChange={(e) => patch(stages.map((entry, j) => j === i ? { ...entry, narrative: e.target.value } : entry))} />}</FieldV2>
      <FieldV2 label={`Actividad de la etapa ${i + 1}`} path={`${path}.payload.stages.${i}.childActivityKey`} issues={issues}>{(input) => <select {...input} value={stage.childActivityKey} onChange={e=>link(e.target.value)}><option value="">Selecciona una actividad</option>
        {onPackage && activity.use==="learning" && <optgroup label="Crear en esta etapa">{create.map(kind=><option key={kind} value={"new:"+kind} disabled={pkg.activities.length>=2000}>{activityTypesV2[kind]}</option>)}</optgroup>}{stage.childActivityKey && !options.some((item) => item.key === stage.childActivityKey) ? <option value={stage.childActivityKey}>Vínculo inválido: reasigna esta etapa</option> : null}{options.map((item) => <option value={item.key} key={item.key}>{item.displayTitle || item.prompt || "Actividad sin consigna"}</option>)}</select>}</FieldV2>
      {child && renderChild && onPackage && <div className={local.stageBody}>{renderChild({
        activity:child, pkg, path:"package.activities."+pkg.activities.indexOf(child),issues,
        onChange:next=>onPackage(replaceActivityV2(pkg,next))
      })}</div>}
      <div className={local.tools}><button type="button" disabled={i === 0} aria-label={`Subir etapa ${i + 1}`} onClick={() => patch(moveEntryV2(stages, i, -1))}><ArrowUp/></button><button type="button" disabled={i === stages.length - 1} aria-label={`Bajar etapa ${i + 1}`} onClick={() => patch(moveEntryV2(stages, i, 1))}><ArrowDown/></button><button type="button" aria-label={"Retirar etapa "+(i+1)} disabled={stages.length <= 1} onClick={() => patch(stages.filter((_, j) => j !== i))}><Trash/></button></div>
    </div></fieldset>; })}
    <button type="button" className={styles.secondaryButton} disabled={stages.length >= 6} onClick={() => patch([...stages, { key: nextLocalKeyV2("etapa", stages.map((item) => item.key)), narrative: "", childActivityKey: "" }])}>Añadir etapa</button>
  </div>;
}
