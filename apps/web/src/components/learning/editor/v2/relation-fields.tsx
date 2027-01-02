"use client";

import { Trash } from "@phosphor-icons/react";
import type { RouteActivity } from "@cediah/contracts";
import type { ActivityFieldsPropsV2 } from "./activity-fields";
import { FieldV2 } from "./sources-fields";
import { nextLocalKeyV2 } from "./editor-model";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";
type Match = Extract<RouteActivity, {kind: "match"}>;

export function RelationFieldsV2({ activity, path, issues, onChange, solution = false }: ActivityFieldsPropsV2<Match> & {solution?: boolean}) {
  const p = activity.payload;
  const patch = (values: Partial<Match["payload"]>) => onChange({ ...activity, payload: { ...p, ...values } });
  const paired = !p.allowReuse && !p.edges.length && p.prompts.length <= p.choices.length &&
    new Set(Object.values(p.correctByPrompt)).size === p.prompts.length &&
    p.prompts.every(item=>p.choices.some(choice=>choice.key===p.correctByPrompt[item.key]));
  if (paired) {
    if (solution) return null;
    const correct = new Set(Object.values(p.correctByPrompt));
    const extras = p.choices.filter(item=>!correct.has(item.key));
    function add() {
      const keys=[...p.prompts,...p.choices].map(item=>item.key);
      const left=nextLocalKeyV2("enunciado",keys),right=nextLocalKeyV2("opcion",keys);
      patch({prompts:[...p.prompts,{key:left,text:""}],choices:[{key:right,text:""},...p.choices],correctByPrompt:{...p.correctByPrompt,[left]:right}});
    }
    return <div className={local.stack}><h4>Pares correctos</h4>
      {p.prompts.map((prompt,i)=>{
        const index=p.choices.findIndex(item=>item.key===p.correctByPrompt[prompt.key]);
        const option=p.choices[index]!;
        return <div key={prompt.key} className={local.answerOption}>
          <button type="button" className={styles.dangerButton} aria-label={"Retirar enunciado "+(i+1)} disabled={p.prompts.length===1} onClick={()=>{
            const correctByPrompt={...p.correctByPrompt}; delete correctByPrompt[prompt.key];
            patch({prompts:p.prompts.filter(row=>row!==prompt),choices:p.choices.filter(row=>row!==option),correctByPrompt});
          }}><Trash size={17}/></button>
          <strong>Par {i+1}</strong>
          <FieldV2 label={"Enunciado "+(i+1)} path={path+".payload.prompts."+i+".text"} issues={issues}>{input=>
            <textarea {...input} required rows={2} maxLength={2000} value={prompt.text} onChange={e=>patch({prompts:p.prompts.map(row=>row===prompt?{...row,text:e.target.value}:row)})}/>}</FieldV2>
          <FieldV2 label={"Correspondencia "+(i+1)} path={path+".payload.choices."+index+".text"} issues={issues}>{input=>
            <textarea {...input} required rows={2} maxLength={2000} value={option.text} onChange={e=>patch({choices:p.choices.map(row=>row===option?{...row,text:e.target.value}:row)})}/>}</FieldV2>
        </div>;
      })}
      <button type="button" className={styles.secondaryButton} onClick={add}>Añadir par</button>
      {extras.map((option,i)=><div className={local.answerOption} key={option.key}>
        <button className={styles.dangerButton} type="button" aria-label={"Retirar distractor "+(i+1)}
          onClick={()=>patch({choices:p.choices.filter(item=>item!==option)})}><Trash size={17}/></button>
        <FieldV2 label={"Distractor "+(i+1)} path={path+".payload.choices."+p.choices.indexOf(option)+".text"} issues={issues}>
          {input=><textarea {...input} required rows={2} maxLength={2000} placeholder="Opción sin pareja" value={option.text}
            onChange={event=>patch({choices:p.choices.map(item=>item===option?{...item,text:event.target.value}:item)})}/>}
        </FieldV2>
      </div>)}
      <button type="button" className={styles.textButton} onClick={()=>{
        const key=nextLocalKeyV2("opcion",[...p.prompts,...p.choices].map(item=>item.key));
        patch({choices:[...p.choices,{key,text:""}]});
      }}>Añadir distractor</button>
    </div>;
  }
  if (solution) return <div className={local.stack}>
    <h4>Correspondencias correctas</h4><p className={styles.fieldHint}>Cada fila relaciona un enunciado con una opción. Se puede editar íntegramente con teclado.</p>
    <div className={local.relationTable} role="table" aria-label="Tabla de correspondencias" data-field-path={`${path}.payload.correctByPrompt`} tabIndex={-1}><div role="row" className={local.relationRow}><span role="columnheader">Enunciado</span><span role="columnheader">Opción correcta</span></div>
      {p.prompts.map((prompt, i) => <div role="row" key={prompt.key} className={local.relationRow}><span role="cell">{prompt.text || `Enunciado ${i + 1}`}</span><div role="cell"><FieldV2 label={`Correspondencia ${i + 1}`} path={`${path}.payload.correctByPrompt.${prompt.key}`} issues={issues}>{(input) => <select {...input} value={p.correctByPrompt[prompt.key] ?? ""} onChange={(e) => { const map = { ...p.correctByPrompt }; if (e.target.value) map[prompt.key] = e.target.value; else delete map[prompt.key]; patch({ correctByPrompt: map }); }}><option value="">Selecciona una opción</option>{p.choices.map((choice, j) => <option key={choice.key} value={choice.key}>{choice.text || `Opción ${j + 1}`}</option>)}</select>}</FieldV2></div></div>)}
    </div><label className={styles.checkboxRow}><input type="checkbox" data-field-path={`${path}.payload.allowReuse`} checked={p.allowReuse} onChange={(e) => patch({ allowReuse: e.target.checked })} />Permitir reutilizar una opción</label>
    {p.presentation === "causal_map" ? <div className={local.stack}><h4>Relaciones del micro-mapa</h4><p className={styles.fieldHint}>Define las conexiones entre los elementos existentes. Las relaciones pertenecen a la solución editorial.</p>
      {p.edges.map((edge, i) => <div key={i} className={local.activitySubcard}><div className={styles.fieldGrid}>{(["from", "to"] as const).map((side) => <FieldV2 key={side} label={`${side === "from" ? "Origen" : "Destino"} de relación ${i + 1}`} path={`${path}.payload.edges.${i}.${side}`} issues={issues}>{(input) => <select {...input} value={edge[side]} onChange={(e) => patch({ edges: p.edges.map((item, j) => j === i ? { ...item, [side]: e.target.value } : item) })}><option value="">Selecciona un elemento</option>{[...p.prompts, ...p.choices].map((item) => <option key={item.key} value={item.key}>{item.text || item.key}</option>)}</select>}</FieldV2>)}<FieldV2 label={`Relación ${i + 1}`} path={`${path}.payload.edges.${i}.label`} issues={issues}>{(input) => <input {...input} maxLength={500} value={edge.label} onChange={(e) => patch({ edges: p.edges.map((item, j) => j === i ? { ...item, label: e.target.value } : item) })} />}</FieldV2></div><button type="button" className={styles.textButton} onClick={() => patch({ edges: p.edges.filter((_, j) => j !== i) })}>Retirar relación {i + 1}</button></div>)}
      <button type="button" className={styles.secondaryButton} onClick={() => patch({ edges: [...p.edges, { from: "", to: "", label: "" }] })}>Añadir relación</button>
      {p.edges.length ? <ul aria-label="Vista editorial de relaciones">{p.edges.map((edge, i) => <li key={i}>{[...p.prompts, ...p.choices].find((item) => item.key === edge.from)?.text || "Origen pendiente"} → {edge.label || "Relación pendiente"} → {[...p.prompts, ...p.choices].find((item) => item.key === edge.to)?.text || "Destino pendiente"}</li>)}</ul> : null}
    </div> : null}
  </div>;
  return <div className={local.stack}>
    {p.presentation !== "causal_map" && p.edges.length ? <p role="alert">Hay relaciones del mapa guardadas. <button type="button" className={styles.textButton} onClick={() => patch({ edges: [] })}>Retirar relaciones para usar esta presentación</button></p> : null}
    {(["prompts", "choices"] as const).map((collection) => <div key={collection} className={local.stack}><h4>{collection === "prompts" ? "Enunciados" : "Opciones"}</h4>{p[collection].map((item, i) => <div key={item.key} className={local.activityOption}><FieldV2 label={`${collection === "prompts" ? "Enunciado" : "Opción relacional"} ${i + 1}`} path={`${path}.payload.${collection}.${i}.text`} issues={issues}>{(input) => <textarea {...input} required rows={2} maxLength={2000} value={item.text} onChange={(e) => patch({ [collection]: p[collection].map((entry, j) => j === i ? { ...entry, text: e.target.value } : entry) })} />}</FieldV2><button type="button" aria-label={(collection==="prompts"?"Retirar enunciado ":"Retirar opción ")+(i+1)} className={styles.dangerButton} disabled={p[collection].length <= 1} onClick={() => patch({ [collection]: p[collection].filter((_, j) => j !== i), correctByPrompt: Object.fromEntries(Object.entries(p.correctByPrompt).filter(([key, value]) => collection === "prompts" ? key !== item.key : value !== item.key)), edges: p.edges.filter((edge) => edge.from !== item.key && edge.to !== item.key) })}><Trash size={17}/></button></div>)}<button type="button" className={styles.secondaryButton} onClick={() => patch({ [collection]: [...p[collection], { key: nextLocalKeyV2(collection === "prompts" ? "enunciado" : "opcion", [...p.prompts, ...p.choices].map((item) => item.key)), text: "" }] })}>Añadir {collection === "prompts" ? "enunciado" : "opción relacional"}</button></div>)}
  </div>;
}
