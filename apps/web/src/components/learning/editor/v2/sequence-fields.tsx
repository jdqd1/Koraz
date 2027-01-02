"use client";

import { ArrowUp, ArrowDown, Trash } from "@phosphor-icons/react";
import type { RouteActivity } from "@cediah/contracts";
import type { ActivityFieldsPropsV2 } from "./activity-fields";
import { FieldV2 } from "./sources-fields";
import { nextLocalKeyV2 } from "./editor-model";
import { moveEntryV2 } from "./visual-presets";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";
type Sequence = Extract<RouteActivity, {kind: "sequence"}>;

export function SequenceFieldsV2({ activity, path, issues, onChange, solution = false }: ActivityFieldsPropsV2<Sequence> & {solution?: boolean}) {
  const p = activity.payload;
  const patch = (values: Partial<Sequence["payload"]>) => onChange({ ...activity, payload: { ...p, ...values } });
  if (solution) return null;
  const first = p.acceptedOrders[0] ?? [];
  const ordered = first.map(key=>p.items.find(item=>item.key===key));
  const steps = ordered.length===p.items.length && new Set(first).size===p.items.length && ordered.every(item=>item!==undefined)
    ? ordered : p.items;
  function move(i: number, delta: number) {
    const items = moveEntryV2(steps,i,delta);
    patch({items, acceptedOrders:[items.map(item=>item.key), ...p.acceptedOrders.slice(1)]});
  }
  return <div className={local.stack} data-field-path={path+".payload.acceptedOrders"}>
    <h4>Pasos en orden correcto</h4>
    {steps.map((item,i)=><div key={item.key} className={local.entry}>
      <FieldV2 label={"Paso "+(i+1)} path={path+".payload.items."+p.items.indexOf(item)+".text"} issues={issues}>{input =>
        <textarea {...input} required rows={2} maxLength={2000} value={item.text} onChange={e=>patch({items:p.items.map(entry=>entry===item ? {...entry,text:e.target.value}:entry)})}/>}
      </FieldV2>
      <div className={local.tools}>
        <button type="button" disabled={!i} aria-label={"Subir paso "+(i+1)} onClick={()=>move(i,-1)}><ArrowUp/></button>
        <button type="button" disabled={i===p.items.length-1} aria-label={"Bajar paso "+(i+1)} onClick={()=>move(i,1)}><ArrowDown/></button>
        <button type="button" disabled={p.items.length<=3} aria-label={"Retirar paso "+(i+1)} onClick={()=>patch({
          items:p.items.filter(entry=>entry!==item),acceptedOrders:p.acceptedOrders.map(order=>order.filter(key=>key!==item.key))
        })}><Trash/></button>
      </div>
    </div>)}
    <button type="button" className={styles.secondaryButton} disabled={p.items.length >= 12} onClick={() => { const key = nextLocalKeyV2("paso", p.items.map((item) => item.key)); patch({ items: [...p.items, { key, text: "" }], acceptedOrders: p.acceptedOrders.map((order) => [...order, key]) }); }}>Añadir paso</button>
  </div>;
}
