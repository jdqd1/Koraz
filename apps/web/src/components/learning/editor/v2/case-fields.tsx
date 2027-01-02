"use client";

import type { ReactNode } from "react";
import { ArrowUp, ArrowDown, Trash } from "@phosphor-icons/react";
import { addActivityV2, replaceActivityV2, deleteActivityV2 } from "./activity-model";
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
  function add(index?: number) {
    if (!onPackage) return;
    const next = addActivityV2(pkg,"single_choice",activity.objectiveKey);
    if (next===pkg) return;
    const child = next.activities.at(-1)!;
    child.phase="apply";
    child.representation="case";
    child.use=activity.use;
    const entries=[...stages];
    if (index===undefined) entries.push({key:nextLocalKeyV2("etapa",stages.map(stage=>stage.key)),narrative:"",childActivityKey:child.key});
    else entries[index]={...entries[index]!,childActivityKey:child.key};
    onPackage(replaceActivityV2(next,{...activity,payload:{stages:entries}}));
  }
  function remove(index:number) {
    const stage=stages[index]!;
    const next=replaceActivityV2(pkg,{...activity,payload:{stages:stages.filter(item=>item!==stage)}});
    const child=next.activities.find(item=>item.key===stage.childActivityKey);
    onPackage?.(child?.representation==="case" ? deleteActivityV2(next,child.key) : next);
  }
  return <div className={local.stack}>
    {stages.map((stage,i)=>{
      const child=caseChildrenV2(pkg,activity,stage.key).find(item=>item.key===stage.childActivityKey);
      return <fieldset key={stage.key} className={local.caseStage}>
        <legend>Etapa {i+1}</legend>
        <div className={local.stack}>
          <FieldV2 label={"Enunciado de la etapa "+(i+1)} path={path+".payload.stages."+i+".narrative"} issues={issues}>
            {input=><textarea {...input} required rows={3} maxLength={4000} value={stage.narrative}
              onChange={e=>patch(stages.map(item=>item===stage?{...item,narrative:e.target.value}:item))}/>}
          </FieldV2>
          {child && renderChild && onPackage ? renderChild({
            activity:child,pkg,path:"package.activities."+pkg.activities.indexOf(child),issues,
            onChange:next=>onPackage(replaceActivityV2(pkg,next))
          }) : !child && <button type="button" className={styles.secondaryButton} disabled={pkg.activities.length>=2000}
            onClick={()=>add(i)}>Crear pregunta de selección simple</button>}
          <div className={local.tools}>
            <button type="button" disabled={!i} aria-label={"Subir etapa "+(i+1)} onClick={()=>patch(moveEntryV2(stages,i,-1))}><ArrowUp/></button>
            <button type="button" disabled={i===stages.length-1} aria-label={"Bajar etapa "+(i+1)} onClick={()=>patch(moveEntryV2(stages,i,1))}><ArrowDown/></button>
            <button type="button" aria-label={"Retirar etapa "+(i+1)} disabled={stages.length<=1} onClick={()=>remove(i)}><Trash/></button>
          </div>
        </div>
      </fieldset>;
    })}
    <button type="button" className={styles.secondaryButton} disabled={stages.length>=6 || pkg.activities.length>=2000} onClick={()=>add()}>Añadir etapa</button>
  </div>;
}
