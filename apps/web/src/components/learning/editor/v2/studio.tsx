"use client";

import { useRef, useState, type DragEvent, type ReactNode } from "react";
import { DotsThree, ArrowDown, ArrowUp, CaretDown, Copy, DotsSixVertical, Eye, Plus, Target, Trash } from "@phosphor-icons/react";
import type { RoutePackage } from "@cediah/contracts";
import { ActivityContentV2 } from "./activity-content";
import { ActivitySettingsV2 } from "./activity-fields";
import { ActivityStudentPreviewV2 } from "./activity-student-preview";
import { activityTypesV2, addActivityV2, deleteActivityV2, replaceActivityV2, type ActivityPresetV2 } from "./activity-model";
import { activityIconsV2 } from "./activity-picker";
import { addObjective, copyContent, moveContent, removeObjective } from "./studio-model";
import { HelpV2, normalizeFieldPathV2, type FormPropsV2 } from "./sources-fields";
import { nextLocalKeyV2 } from "./editor-model";
import { DependencyOrderV2 } from "./dependencies";
import { EditorDisclosureV2 } from "./editor-disclosure";
import { ObjectiveSettingsV2 } from "./objectives";
import { filterUnits, UnitGroup, UnitNavigator, type UnitNavigation } from "./unit-navigator";
import local from "./styles.module.css";
import styles from "../route-editor.module.css";
import ui from "./studio.module.css";

export function Studio({ draft, onChange, disabled, issues = [], unit, selectUnit, expandedUnits, active, select, onLocate, children }: FormPropsV2 & UnitNavigation & {
  selectUnit: NonNullable<UnitNavigation["selectUnit"]>;
  children: ReactNode; onLocate: (path: string) => void;
  active: string; select: (key: string) => void;
}) {
  const pkg = draft.package;
  const [folded, fold] = useState<string[]>([]);
  const [preview, show] = useState(false);
  const [menu, setMenu] = useState("");
  const [message, notify] = useState("");
  const [search, setSearch] = useState("");
  const unitTitle = useRef<HTMLInputElement>(null);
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
  function chooseUnit(key: string) {
    selectUnit(key); select(""); notify(""); show(false);
    requestAnimationFrame(() => unitTitle.current?.scrollIntoView({ block: "nearest" }));
  }
  function createUnit() {
    if (disabled || pkg.units.length >= 30) return;
    const key = nextLocalKeyV2("unidad", pkg.units.map(item => item.key));
    change({ ...pkg, units: [...pkg.units, { key, title: `Unidad ${pkg.units.length + 1}`,
      objectiveKeys: [], activityKeys: [], support: "full", estimatedMinutes: null }] });
    setSearch("");
    chooseUnit(key);
    requestAnimationFrame(() => { unitTitle.current?.focus(); unitTitle.current?.select(); });
  }
  function locateObjective(key: string) {
    const index = pkg.objectives.findIndex(item => item.key === key);
    if (index < 0) return;
    fold(prev => prev.filter(id => id !== key));
    onLocate(`package.objectives.${index}.title`);
  }
  function createObjective() {
    if (pkg.objectives.length >= 200) return;
    const next = addObjective(pkg, unit?.key);
    setSearch(""); change(next); focus("name-" + next.objectives.at(-1)!.key);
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
  const groups = filterUnits(pkg.units, "objectiveKeys", search, key => objectives.get(key)?.title ?? "");
  const unitPath = unit ? `package.units.${pkg.units.indexOf(unit)}.title` : "";
  return <div className={local.activityWorkspace}>
    <UnitNavigator title="Objetivos" count={pkg.objectives.length} search={search} setSearch={setSearch}
      action={<button className={styles.textButton} type="button" data-field-path="package.units"
        disabled={disabled || pkg.units.length >= 30} onClick={createUnit}><Plus size={16} aria-hidden /> Nueva unidad</button>}
      footer={pkg.objectives.length > 0 && <EditorDisclosureV2 title="Orden de aprendizaje">
        <DependencyOrderV2 pkg={pkg} onLocate={locateObjective} embedded />
      </EditorDisclosureV2>}>
      {groups.map(({ item, keys }) => <UnitGroup key={item.key} title={item.title} count={keys.length} current={item === unit}
        expanded={!!search.trim() || (expandedUnits?.[item.key] ?? item === unit)}
        onToggle={open => { setSearch(""); if (open && item !== unit) chooseUnit(item.key); else selectUnit(item.key, open); }}>
        {keys.map(key => <div className={local.activityListItem} key={key} data-selected={item === unit && activities.get(active)?.objectiveKey === key}>
          <button type="button" onClick={() => locateObjective(key)}>
            <Target size={16} aria-hidden /><strong>{objectives.get(key)?.title || "Objetivo sin título"}</strong>
          </button>
        </div>)}
      </UnitGroup>)}
      {!groups.length && <p className={local.listEmpty}>{search.trim() ? "Sin resultados." : "Aquí aparecerán las unidades y sus objetivos."}</p>}
    </UnitNavigator>
    <div className={ui.contentCanvas}>
      <div className={ui.unitBody}>
      {children}
      <div className={ui.unitHeading}>
        {unit ? <input ref={unitTitle} key={unit.key} aria-label="Nombre de la unidad" placeholder="Nombre de la unidad"
          data-field-path={unitPath} aria-invalid={issues.some(issue => normalizeFieldPathV2(issue.path) === unitPath)}
          disabled={disabled} required maxLength={240} value={unit.title}
          onChange={event => change({ ...pkg, units: pkg.units.map(item => item === unit ? { ...item, title: event.target.value } : item) })}
          onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} /> : <h2>Objetivos</h2>}
        <button className={pkg.objectives.length ? styles.textButton : styles.primaryAction} data-field-path="package.objectives"
          type="button" disabled={disabled || pkg.objectives.length >= 200} onClick={createObjective}><Plus size={16} aria-hidden /> Añadir objetivo</button>
      </div>
      <fieldset className={ui.studio} disabled={disabled} aria-label="Objetivos">
        {message && <p role="status">{message}</p>}
        {unit?.objectiveKeys.map(key => {
          const objective = objectives.get(key);
          if (!objective) return null;
          const keys = unit.activityKeys.filter(id => activities.get(id)?.objectiveKey === key);
          const open = !folded.includes(key);
          const path = `package.objectives.${pkg.objectives.indexOf(objective)}`;
          return <section key={key} className={ui.objective} aria-label={objective.title || "Nuevo objetivo"}>
            <div className={ui.heading}>
              <button type="button" aria-label={open ? "Contraer objetivo" : "Expandir objetivo"} aria-expanded={open}
                onClick={() => fold(open ? [...folded, key] : folded.filter(id => id !== key))}><CaretDown /></button>
              <textarea rows={1} id={"name-" + key} placeholder="Objetivo de aprendizaje" aria-label="Objetivo de aprendizaje" data-field-path={`${path}.title`} required aria-invalid={issues.some(issue => normalizeFieldPathV2(issue.path) === `${path}.title`)} value={objective.title} maxLength={240}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (objective.title.trim() && open && pkg.activities.length < 2000) create(key, "single_choice"); } }}
                onChange={e => change({ ...pkg, objectives: pkg.objectives.map(o => o === objective ? { ...o, title: e.target.value } : o) })} />
              <HelpV2 label="Objetivo de aprendizaje">Por ejemplo, identificar las relaciones de una estructura.</HelpV2>
              <small>{keys.length} {keys.length === 1 ? "actividad" : "actividades"}</small>{actions(unit.objectiveKeys, key)}
            </div>
            <ObjectiveSettingsV2 pkg={pkg} objective={objective} path={path} issues={issues} disabled={disabled} change={change} selectUnit={chooseUnit} />
            {open && <div className={ui.content}>
              {keys.map(id => {
                const activity = activities.get(id)!;
                const Icon = activityIconsV2[activity.kind];
                const fields = { activity, pkg, issues, path: "package.activities." + pkg.activities.indexOf(activity),
                  onChange: (item: typeof activity) => change(replaceActivityV2(pkg, item)) };
                return <div key={id} className={ui.activity} onDragOver={e => { if (drag.current) e.preventDefault(); }} onDrop={e => drop(e, key, id)}>
                  <div className={ui.heading}>{handle(id)}
                    <button type="button" className={ui.prompt} aria-expanded={active === id} onClick={() => { selectUnit(unit.key); select(active === id ? "" : id); show(false); }}>
                      <Icon size={18} data-kind={activity.kind} aria-hidden /><span>{activity.displayTitle || activity.prompt || activityTypesV2[activity.kind]}</span></button>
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
      </fieldset>
      </div>
    </div>
  </div>;
}
