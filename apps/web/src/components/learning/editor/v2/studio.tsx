"use client";

import { useRef, useState, type DragEvent } from "react";
import { DotsThree, ArrowDown, ArrowUp, CaretDown, Copy, DotsSixVertical, Eye, Plus, Trash } from "@phosphor-icons/react";
import type { RoutePackage } from "@cediah/contracts";
import { ActivityContentV2 } from "./activity-content";
import { ActivitySettingsV2 } from "./activity-fields";
import { ActivityStudentPreviewV2 } from "./activity-student-preview";
import { activityTypesV2, addActivityV2, deleteActivityV2, replaceActivityV2, type ActivityPresetV2 } from "./activity-model";
import { activityIconsV2 } from "./activity-picker";
import { addObjective, copyContent, moveContent, removeObjective } from "./studio-model";
import type { FormPropsV2 } from "./sources-fields";
import styles from "../route-editor.module.css";
import ui from "./studio.module.css";

export function Studio({ draft, onChange, disabled, issues = [], unit, selectUnit, active, select }: FormPropsV2 & {
  unit?: RoutePackage["units"][number]; selectUnit: (key: string) => void;
  active: string; select: (key: string) => void;
}) {
  const pkg = draft.package;
  const [folded, fold] = useState<string[]>([]);
  const [preview, show] = useState(false);
  const [menu, setMenu] = useState("");
  const [message, notify] = useState("");
  const outline = useRef<HTMLDivElement>(null);
  const drag = useRef<string | null>(null);
  const objectives = new Map(pkg.objectives.map(item => [item.key, item]));
  const activities = new Map(pkg.activities.map(item => [item.key, item]));
  const sources = pkg.sources.filter(source => source.excerpt.trim() && source.excerpt.length <= 10000);
  function reuse(owner: string, sourceKey: string) {
    const source = sources.find(item => item.key === sourceKey);
    const next = addActivityV2(pkg, "study", owner);
    const item = next.activities[pkg.activities.length];
    if (!source || item?.kind !== "study") return;
    const title = source.locator.heading || source.title;
    change(replaceActivityV2(next, { ...item, prompt: title, sourceKeys: [source.key],
      payload: { ...item.payload, body: source.excerpt }, feedback: { ...item.feedback, sourceKeys: [source.key] } }));
    select(item.key); show(false);
  }
  function change(next: RoutePackage) {
    if (disabled) return;
    if (next === pkg) { notify("Revisa las dependencias y los límites antes de cambiar este elemento."); return; }
    notify("");
    setMenu("");
    onChange({ ...draft, package: next });
  }
  function focus(id: string) { requestAnimationFrame(() => document.getElementById(id)?.focus()); }
  function createObjective() {
    if (pkg.objectives.length >= 200) return;
    const next = addObjective(pkg, unit?.key);
    change(next); focus("name-" + next.objectives.at(-1)!.key);
  }
  function create(owner: string, kind: ActivityPresetV2) {
    const next = addActivityV2(pkg, kind, owner);
    change(next);
    const id = next.activities[pkg.activities.length]?.key;
    if (id) {
      select(id); show(false);
      requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-activity-form] textarea')?.focus());
    }
  }
  function move(key: string, owner: string, target?: string, isObjective = false) {
    change(moveContent(pkg, key, owner, target, isObjective));
    fold(prev => prev.filter(id => id !== owner));
  }
  function drop(event: DragEvent, owner: string, target?: string) {
    event.preventDefault(); event.stopPropagation();
    if (!drag.current || disabled) return;
    move(drag.current, owner, target); drag.current = null;
  }
  function actions(keys: string[], key: string, owner?: string) {
    const index = keys.indexOf(key);
    const label = owner ? "actividad" : "objetivo";
    const shift = (delta: number) => {
      const target = keys[index + delta]!;
      move(key, owner ?? target, owner ? target : undefined, !owner);
    };
    const menuKey = label + key;
    return <div className={ui.controls} data-expanded={menu === menuKey} onKeyDown={event => {
      if (event.key === "Escape") { setMenu(""); event.currentTarget.querySelector("button")?.focus(); }
    }} onBlur={event => {
      if (!event.currentTarget.contains(event.relatedTarget)) setMenu("");
    }}>
      <button type="button" aria-expanded={menu === menuKey} onClick={() => setMenu(menu === menuKey ? "" : menuKey)} aria-label={"Acciones de " + label}><DotsThree size={22} /></button><div>
      <button type="button" title={"Subir " + label} aria-label={"Subir " + label} disabled={!index} onClick={() => shift(-1)}><ArrowUp /></button>
      <button type="button" title={"Bajar " + label} aria-label={"Bajar " + label} disabled={index === keys.length - 1} onClick={() => shift(1)}><ArrowDown /></button>
      <button type="button" title={"Duplicar " + label} aria-label={"Duplicar " + label} onClick={() => {
        const next = copyContent(pkg, owner ?? key, owner ? key : undefined); change(next);
        if (next === pkg) return;
        if (owner) { select(next.activities.at(-1)!.key); show(false); }
        else focus("name-" + next.objectives.at(-1)!.key);
      }}><Copy /></button>
      <button type="button" title={"Eliminar " + label} aria-label={"Eliminar " + label} onClick={() => change(owner ? deleteActivityV2(pkg, key) : removeObjective(pkg, key))}><Trash /></button>
    </div></div>;
  }
  function handle(key: string) {
    return <span draggable={!disabled} className={ui.handle} aria-hidden onDragStart={event => {
      event.dataTransfer.setData("text/plain", key); drag.current = key;
    }} onDragEnd={() => { drag.current = null; }}><DotsSixVertical size={20} /></span>;
  }
  return <div ref={outline} className={ui.outline}>
    {pkg.units.length > 1 && <nav aria-label="Contenido por unidad" className={ui.units}>
      <h2>Unidades</h2>
      {pkg.units.map((item, index) => <button type="button" key={item.key} aria-pressed={unit === item}
        onClick={() => {
          selectUnit(item.key); select(""); notify("");
          if (outline.current && outline.current.getBoundingClientRect().top < 0) outline.current.scrollIntoView();
        }}>
        <span>{index + 1}</span>{item.title || "Sin título"}
      </button>)}
    </nav>}
    <div className={ui.unitBody}>
      <h2>{pkg.units.length > 1 ? unit?.title || "Sin título" : "Objetivos"}</h2>
      <fieldset className={ui.studio} disabled={disabled} aria-label="Objetivos">
        {message && <p role="status">{message}</p>}
        {unit?.objectiveKeys.map(key => {
          const objective = objectives.get(key);
          if (!objective) return null;
          const keys = unit.activityKeys.filter(id => activities.get(id)?.objectiveKey === key);
          const open = !folded.includes(key);
          return <section key={key} className={ui.objective} aria-label={objective.title || "Nuevo objetivo"}>
            <div className={ui.heading}>
              <button type="button" aria-label={open ? "Contraer objetivo" : "Expandir objetivo"} aria-expanded={open}
                onClick={() => fold(open ? [...folded, key] : folded.filter(id => id !== key))}><CaretDown /></button>
              <textarea rows={1} id={"name-" + key} placeholder="Objetivo de aprendizaje" aria-label="Objetivo de aprendizaje" value={objective.title} maxLength={240}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (objective.title.trim() && open && pkg.activities.length < 2000) create(key, "single_choice"); } }}
                onChange={e => change({ ...pkg, objectives: pkg.objectives.map(o => o === objective ? { ...o, title: e.target.value } : o) })} />
              <small>{keys.length} {keys.length === 1 ? "actividad" : "actividades"}</small>{actions(unit.objectiveKeys, key)}
            </div>
            {open && <div className={ui.content}>
              {keys.map(id => {
                const activity = activities.get(id)!;
                const Icon = activityIconsV2[activity.kind];
                const fields = { activity, pkg, issues, path: "package.activities." + pkg.activities.indexOf(activity),
                  onChange: (item: typeof activity) => change(replaceActivityV2(pkg, item)) };
                return <div key={id} className={ui.activity} onDragOver={e => { if (drag.current) e.preventDefault(); }} onDrop={e => drop(e, key, id)}>
                  <div className={ui.heading}>{handle(id)}
                    <button type="button" className={ui.prompt} aria-expanded={active === id} onClick={() => { selectUnit(unit.key); select(active === id ? "" : id); show(false); }}>
                      <Icon size={18} /><span>{activity.displayTitle || activity.prompt || activityTypesV2[activity.kind]}</span></button>
                    {actions(keys, id, key)}
                  </div>
                  {active === id && <div className={ui.form} data-activity-form={id}>
                    <div className={ui.top}><strong>{activityTypesV2[activity.kind]}</strong>
                      <button type="button" className={styles.textButton} onClick={() => show(!preview)}><Eye /> {preview ? "Editar" : "Probar"}</button></div>
                    {preview ? <ActivityStudentPreviewV2 activity={activity} assets={pkg.assets} activities={pkg.activities} /> : <>
                      <ActivityContentV2 {...fields} />
                      <ActivitySettingsV2 {...fields} />
                    </>}
                  </div>}
                </div>;
              })}
              <div className={ui.add}>
                <select value="" aria-label="Añadir actividad" disabled={pkg.activities.length >= 2000} onChange={event => create(key, event.target.value as ActivityPresetV2)}>
                  <option value="" disabled>Añadir actividad</option>
                  {Object.entries(activityTypesV2).map(([value, title]) => <option key={value} value={value}>{title}</option>)}
                </select>
                {sources.length > 0 && <select value="" aria-label="Reutilizar lectura" disabled={pkg.activities.length >= 2000}
                  onChange={event => reuse(key, event.target.value)}>
                  <option value="" disabled>Usar fragmento</option>
                  {sources.map(source => <option key={source.key} value={source.key}>{source.locator.heading || source.title}</option>)}
                </select>}
              </div>
            </div>}
          </section>;
        })}
        <button className={pkg.objectives.length ? styles.textButton : styles.primaryAction} type="button" disabled={pkg.objectives.length >= 200} onClick={createObjective}><Plus /> Añadir objetivo</button>
      </fieldset>
    </div>
  </div>;
}
