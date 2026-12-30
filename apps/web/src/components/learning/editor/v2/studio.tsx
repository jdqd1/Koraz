"use client";

import { useRef, useState, type DragEvent, type Dispatch, type SetStateAction } from "react";
import { DropdownMenu } from "radix-ui";
import { DotsThree, ArrowDown, ArrowUp, CaretDown, Copy, CaretRight, DotsSixVertical, Plus, Target, Trash } from "@phosphor-icons/react";
import type { RoutePackage } from "@cediah/contracts";
import { activityLabelV2, activityTypesV2, addActivityV2, replaceActivityV2, type ActivityPresetV2 } from "./activity-model";
import { activityGroupLabelV2, activityModesV2, activityPresetGroupsV2, activityCatalogV2, modeLabelsV2 } from "./activity-catalog";
import { activityIconsV2 } from "./activity-picker";
import { addObjective, copyContent, moveContent } from "./studio-model";
import { normalizeFieldPathV2, type FormPropsV2 } from "./sources-fields";
import { nextLocalKeyV2 } from "./editor-model";
import { EditorDisclosureV2 } from "./editor-disclosure";
import { RemoveButton, UnitGroup, UnitNavigator, type UnitNavigation } from "./unit-navigator";
import local from "./styles.module.css";
import styles from "../route-editor.module.css";
import ui from "./studio.module.css";

export function Studio({ draft, onChange, disabled, issues = [], unit, selectUnit, expandedUnits, onSwitch, onRemove, active, select, onLocate, folded, fold, lastPreset, setLastPreset }: FormPropsV2 & UnitNavigation & {
  selectUnit: NonNullable<UnitNavigation["selectUnit"]>;
  folded: string[]; fold: Dispatch<SetStateAction<string[]>>;
  lastPreset: ActivityPresetV2; setLastPreset: (preset: ActivityPresetV2) => void;
  onLocate: (path: string) => void;
  active: string; select: (key: string) => void;
}) {
  const pkg = draft.package;
  const menuSelection = useRef(false);
  const [menu, setMenu] = useState("");
  const [message, notify] = useState("");
  const unitTitle = useRef<HTMLInputElement>(null);
  const drag = useRef<string | null>(null);
  const objectives = new Map(pkg.objectives.map(item => [item.key, item]));
  const activities = new Map(pkg.activities.map(item => [item.key, item]));
  function change(next: RoutePackage) {
    if (disabled) return;
    if (next === pkg) { notify("Revisa las dependencias y los límites antes de cambiar este elemento."); return; }
    notify("");
    setMenu("");
    onChange({ ...draft, package: next });
  }
  function focus(id: string) { requestAnimationFrame(() => document.getElementById(id)?.focus()); }
  function chooseUnit(key: string) {
    selectUnit(key); select(""); notify("");
    requestAnimationFrame(() => unitTitle.current?.scrollIntoView({ block: "nearest" }));
  }
  function createUnit() {
    if (disabled || pkg.units.length >= 30) return;
    const key = nextLocalKeyV2("unidad", pkg.units.map(item => item.key));
    const next = addObjective({ ...pkg, units: [...pkg.units, { key, title: `Unidad ${pkg.units.length + 1}`,
      objectiveKeys: [], activityKeys: [], support: "full", estimatedMinutes: null }] }, key);
    next.objectives.at(-1)!.title = next.units.at(-1)!.title;
    change(next);
    chooseUnit(key);
    requestAnimationFrame(() => { unitTitle.current?.focus(); unitTitle.current?.select(); });
  }
  function createObjective() {
    if (pkg.objectives.length >= 200) return;
    const next = addObjective(pkg, unit?.key);
    const key = next.objectives.at(-1)!.key;
    fold(prev => prev.filter(id => id !== key));
    change(next); focus("name-" + key);
  }
  function create(owner: string, kind: ActivityPresetV2) {
    const next = addActivityV2(pkg, kind, owner);
    change(next);
    const id = next.activities[pkg.activities.length]?.key;
    if (id) { setLastPreset(kind); select(id); }
  }
  function move(key: string, owner: string, target?: string, isObjective = false) {
    change(moveContent(pkg, key, owner, target, isObjective));
    if (!isObjective) fold(prev => prev.filter(id => id !== owner));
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
      {(owner || keys.length > 1) && <>
        <button type="button" aria-label={"Subir " + label} disabled={!index} onClick={() => shift(-1)}><ArrowUp /></button>
        <button type="button" aria-label={"Bajar " + label} disabled={index === keys.length - 1} onClick={() => shift(1)}><ArrowDown /></button>
      </>}
      {owner && <button type="button" aria-label="Duplicar actividad" onClick={() => {
        const next = copyContent(pkg, owner, key); change(next);
        if (next !== pkg) select(next.activities.at(-1)!.key);
      }}><Copy /></button>}
      <button type="button" aria-label={"Eliminar " + label} title={"Eliminar " + label} onClick={() => onRemove?.({ kind: label, key })}><Trash /></button>
    </div></div>;
  }
  function handle(key: string) {
    return <span draggable={!disabled} className={ui.handle} aria-hidden onDragStart={event => {
      event.dataTransfer.setData("text/plain", key); drag.current = key;
    }} onDragEnd={() => { drag.current = null; }}><DotsSixVertical size={20} /></span>;
  }
  const unitPath = unit ? `package.units.${pkg.units.indexOf(unit)}.title` : "";
  return <div className={local.activityWorkspace}>
    <UnitNavigator title="Unidades" onSwitch={onSwitch} count={pkg.units.length}
      action={<button className={styles.textButton} type="button" data-field-path="package.units" aria-label="Añadir unidad"
        disabled={disabled || pkg.units.length >= 30} onClick={createUnit}><Plus size={16} aria-hidden /> Añadir unidad</button>}>
      {pkg.units.map(item => <UnitGroup key={item.key} unit={item} onRemove={onRemove} count={item.objectiveKeys.length} current={item === unit}
        expanded={expandedUnits?.[item.key] ?? item === unit}
        onToggle={open => { if (open && item !== unit) chooseUnit(item.key); else selectUnit(item.key, open); }}>
        {item.objectiveKeys.map(key => <div key={key} className={local.navRow}>
          <div className={local.activityListItem} data-selected={item === unit && activities.get(active)?.objectiveKey === key}>
            <button type="button" onClick={() => onLocate(`package.objectives.${pkg.objectives.findIndex(o => o.key === key)}.title`)}>
              <Target size={16} aria-hidden /><strong>{objectives.get(key)?.title || "Objetivo sin título"}</strong>
            </button>
          </div>
          <RemoveButton kind="objetivo" itemKey={key} name={objectives.get(key)?.title ?? ""} onRemove={onRemove} />
        </div>)}
      </UnitGroup>)}
      {!pkg.units.length && <p className={local.listEmpty}>Aquí aparecerán las unidades y sus objetivos.</p>}
    </UnitNavigator>
    <div className={ui.contentCanvas}>
      <div className={ui.unitBody}>
      <div className={ui.unitHeading}>
        {unit ? <input ref={unitTitle} key={unit.key} aria-label="Nombre de la unidad" placeholder="Nombre de la unidad"
          data-field-path={unitPath} aria-invalid={issues.some(issue => normalizeFieldPathV2(issue.path) === unitPath)}
          disabled={disabled} required maxLength={240} value={unit.title}
          onChange={event => change({ ...pkg, units: pkg.units.map(item => item === unit ? { ...item, title: event.target.value } : item) })}
          onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }} /> : <h2>Objetivos</h2>}
      </div>
      <fieldset className={ui.studio} disabled={disabled} aria-label="Objetivos">
        {message && <p role="status">{message}</p>}
        {unit?.objectiveKeys.map(key => {
          const objective = objectives.get(key);
          if (!objective) return null;
          const keys = unit.activityKeys.filter(id => activities.get(id)?.objectiveKey === key && ["learning", "gate"].includes(activities.get(id)!.use));
          const open = !folded.includes(key);
          const path = `package.objectives.${pkg.objectives.indexOf(objective)}`;
          return <section key={key} className={ui.objective} aria-label={objective.title || "Nuevo objetivo"}>
            <div className={ui.heading}>
              <button type="button" aria-label={open ? "Contraer objetivo" : "Expandir objetivo"} aria-expanded={open}
                onClick={() => fold(open ? [...folded, key] : folded.filter(id => id !== key))}><CaretDown /></button>
              <textarea rows={1} id={"name-" + key} placeholder="Objetivo de aprendizaje" aria-label="Objetivo de aprendizaje" data-field-path={`${path}.title`} required aria-invalid={issues.some(issue => normalizeFieldPathV2(issue.path) === `${path}.title`)} value={objective.title} maxLength={240}
                onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (objective.title.trim() && open && pkg.activities.length < 2000) create(key, lastPreset); } }}
                onChange={e => change({ ...pkg, objectives: pkg.objectives.map(o => o === objective ? { ...o, title: e.target.value } : o) })} />
              <small>{keys.length} {keys.length === 1 ? "actividad" : "actividades"}</small>{actions(unit.objectiveKeys, key)}
            </div>
            {open && <div className={ui.content}>
              {keys.map(id => {
                const activity = activities.get(id)!;
                const Icon = activityIconsV2[activity.kind];
                return <div key={id} className={ui.activity} onDragOver={e => { if (drag.current) e.preventDefault(); }} onDrop={e => drop(e, key, id)}>
                  <div className={ui.heading}>{handle(id)}
                    <button type="button" className={ui.prompt} data-selected={active === id} onClick={() => select(id)}>
                      <Icon size={18} data-kind={activity.kind} aria-hidden /><span>{activity.displayTitle || activity.prompt || activityLabelV2(activity)}</span></button>
                    {actions(keys, id, key)}
                  </div>
                </div>;
              })}
              <div className={ui.add}>
                <div className={ui.split}>
                  <button type="button" disabled={pkg.activities.length + activityCatalogV2[lastPreset].count > 2000} title={activityTypesV2[lastPreset]} onClick={() => create(key, lastPreset)}>
                    <Plus size={16} aria-hidden /> Añadir actividad
                  </button>
                  <DropdownMenu.Root>
                    <DropdownMenu.Trigger disabled={disabled || pkg.activities.length >= 2000} aria-label="Elegir tipo de actividad"><CaretDown size={15} /></DropdownMenu.Trigger>
                    <DropdownMenu.Portal>
                      <DropdownMenu.Content className={ui.popup} onCloseAutoFocus={event => {
                        if (menuSelection.current) event.preventDefault();
                        menuSelection.current = false;
                      }} align="end" sideOffset={5} collisionPadding={10}>
                        {activityPresetGroupsV2.flatMap(group => group.presets).map(kind => {
                          const Icon = activityIconsV2[kind];
                          const modes = activityModesV2[kind];
                          const label = <><Icon size={17} aria-hidden />{activityGroupLabelV2(kind)}</>;
                          const choose = (preset: ActivityPresetV2) => { menuSelection.current = true; create(key, preset); };
                          return modes ? <DropdownMenu.Sub key={kind}>
                            <DropdownMenu.SubTrigger>{label}<CaretRight size={14} aria-hidden /></DropdownMenu.SubTrigger>
                            <DropdownMenu.Portal><DropdownMenu.SubContent className={ui.popup} collisionPadding={10}>
                              {modes.map(mode => <DropdownMenu.Item key={mode} disabled={pkg.activities.length + activityCatalogV2[mode].count > 2000}
                                onSelect={() => choose(mode)}>{modeLabelsV2[mode] ?? activityTypesV2[mode]}</DropdownMenu.Item>)}
                            </DropdownMenu.SubContent></DropdownMenu.Portal>
                          </DropdownMenu.Sub> : <DropdownMenu.Item key={kind} onSelect={() => choose(kind)}>{label}</DropdownMenu.Item>;
                        })}
                      </DropdownMenu.Content>
                    </DropdownMenu.Portal>
                  </DropdownMenu.Root>
                </div>
              </div>
            </div>}
          </section>;
        })}
      </fieldset>
        <button className={unit?.objectiveKeys.length ? styles.textButton : styles.primaryAction} data-field-path="package.objectives"
          type="button" disabled={disabled || pkg.objectives.length >= 200} onClick={createObjective}><Plus size={16} aria-hidden /> Añadir objetivo</button>
      {unit && <UnitCards key={unit.key} unit={unit} disabled={disabled}
        update={flashcards => change({ ...pkg, units: pkg.units.map(item => item === unit ? { ...unit, flashcards } : item) })} />}
      </div>
    </div>
  </div>;
}

type Unit = RoutePackage["units"][number];
function UnitCards({ unit, disabled, update }: { unit: Unit; disabled: boolean; update: (cards: Unit["flashcards"]) => void }) {
  const cards = unit.flashcards ?? [];
  function move(index: number, offset: number) {
    const next = [...cards];
    next.splice(index + offset, 0, ...next.splice(index, 1));
    update(next);
  }
  return <fieldset className={styles.fieldset} disabled={disabled}>
    <legend>Flashcards · {cards.length}</legend>
    {cards.map((card, i) => <div key={card.id} className={ui.cardFields}>
      {(["front", "back"] as const).map(side => <label key={side}>{side === "front" ? "Pregunta" : "Respuesta"}
        <textarea value={card[side]} required maxLength={side === "front" ? 2000 : 4000}
          onChange={event => update(cards.map(item => item === card ? { ...item, [side]: event.target.value } : item))} />
      </label>)}
      <div>
        <button className={styles.textButton} type="button" disabled={!i} onClick={() => move(i,-1)}>Subir</button>
        <button className={styles.textButton} type="button" disabled={i === cards.length - 1} onClick={() => move(i,1)}>Bajar</button>
        <button className={styles.textButton} type="button" onClick={() => update(cards.filter(item => item !== card))}>Quitar</button>
      </div>
    </div>)}
    <button type="button" className={styles.textButton} disabled={cards.length >= 200}
      onClick={() => update([...cards, { id: crypto.randomUUID(), front: "", back: "" }])}>Añadir flashcard</button>
  </fieldset>;
}
