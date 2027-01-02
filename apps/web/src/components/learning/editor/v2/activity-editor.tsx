"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { Plus, BookOpen, DotsThree, Copy, ArrowUp, ArrowDown, FolderPlus } from "@phosphor-icons/react";
import { focusFieldIssueV2, type FormPropsV2 } from "./sources-fields";
import { activityLabelV2, activityValidationV2, addActivityV2, replaceActivityV2, type ActivityPresetV2 } from "./activity-model";
import { DropdownMenu } from "radix-ui";
import { addObjective, copyContent, moveContent } from "./studio-model";
import { syncCaseOrderV2 } from "./visual-presets";
import { nextLocalKeyV2 } from "./editor-model";
import ui from "./studio.module.css";
import { ActivityDetailV2 } from "./activity-content";
import { ActivityPickerV2, activityIconsV2 } from "./activity-picker";
import { RemoveButton, UnitGroup, type UnitNavigation } from "./unit-navigator";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";

export function ActivityEditorV2({ draft, disabled, onChange, issues = [], selectedKey, setSelectedKey, unit, selectUnit, expandedUnits, onRemove }: FormPropsV2 & UnitNavigation & {
  selectedKey?: string; setSelectedKey: (key: string) => void;
}) {
  const pkg = draft.package;
  const [editing,setEditing]=useState("");
  const [pickerOpen, setPickerOpen] = useState(false);
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const surfaceRef = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (!pendingFocus.current) return;
    const path = pendingFocus.current; pendingFocus.current = null;
    requestAnimationFrame(() => focusFieldIssueV2(surfaceRef.current, path));
  });
  const validation = activityValidationV2(pkg);
  const formIssues = [...issues, ...validation.issues];
  const stages = new Map(pkg.activities.flatMap(item=>item.kind==="case" ? item.payload.stages.map(stage=>[stage.childActivityKey,item.key] as const) : []));
  const activityIndices = new Map(pkg.activities.flatMap((activity, index) =>
    ["learning", "gate"].includes(activity.use) && !stages.has(activity.key) ? [[activity.key, index] as const] : []));
  const visible = (key: string) => activityIndices.has(key);
  const currentUnit = unit ?? pkg.units[0];
  const selectedIndex = activityIndices.get(selectedKey ?? "") ?? activityIndices.get(currentUnit?.activityKeys.find(visible) ?? "");
  const activity = selectedIndex === undefined ? undefined : pkg.activities[selectedIndex];
  useLayoutEffect(() => {
    const row = surfaceRef.current?.querySelector<HTMLElement>('[data-selected="true"]');
    if (row?.offsetParent) row.scrollIntoView({ block: "nearest" });
  }, [activity?.key]);
  const path = `package.activities.${selectedIndex}`;
  const fields = activity ? { activity, pkg, path, onPackage: change, issues: formIssues, onChange: (next: typeof activity) => change(replaceActivityV2(pkg, next)) } : null;
  function change(next: typeof pkg) { if (!disabled) onChange({ ...draft, package: next }); }
  function select(key: string) {
    const owner = pkg.units.find(item => item.activityKeys.includes(key));
    if (owner) selectUnit?.(owner.key);
    setSelectedKey(key); setMode("edit");
  }
  function create(preset: ActivityPresetV2, objectiveKey: string) {
    const next = addActivityV2(pkg, preset, objectiveKey);
    if (next === pkg) return;
    const owner = pkg.objectives.find(item => item.key === objectiveKey);
    if (owner) selectUnit?.(owner.unitKey);
    setMode("edit"); setSelectedKey(next.activities[pkg.activities.length]!.key);
    pendingFocus.current = `package.activities.${pkg.activities.length}.displayTitle`;
    change(next); setPickerOpen(false);
  }
  function createUnit() {
    const key=nextLocalKeyV2("unidad",pkg.units.map(item=>item.key));
    const title="Unidad "+(pkg.units.length+1);
    const next=addObjective({...pkg, units:[...pkg.units,{key,title,objectiveKeys:[],activityKeys:[],support:"full",estimatedMinutes:null}]},key);
    next.objectives.at(-1)!.title=title;
    change(next); selectUnit?.(key); select(""); setEditing(key);
  }
  function move(key:string,target:string) {
    const source=pkg.activities.find(item=>item.key===key);
    const dest=pkg.activities.find(item=>item.key===target);
    if (!source || !dest) return;
    let next=moveContent(pkg,key,dest.objectiveKey,target);
    if (next===pkg) return;
    for (const item of [source,dest]) if(item.kind==="case") next=syncCaseOrderV2(next,item);
    change(next);
    const owner=next.units.find(item=>item.activityKeys.includes(key));
    if(owner) selectUnit?.(owner.key);
    setSelectedKey(key);
  }
  const defaultObjective = activity?.objectiveKey ?? currentUnit?.objectiveKeys[0];
  return <div ref={surfaceRef} className={local.bank}>
    <ActivityPickerV2 key={defaultObjective} defaultObjective={defaultObjective} pkg={pkg} disabled={disabled} open={pickerOpen} onOpenChange={setPickerOpen} onCreate={create} />
    <div className={local.activityWorkspace}>
      <aside className={local.activityNavigator} aria-label="Actividades por unidad">
        <div className={local.activitiesHeading}>
          <h2>Actividades <span>{activityIndices.size}</span></h2>
          <button type="button" title="Añadir unidad" aria-label="Añadir unidad" data-field-path="package.units"
            className={styles.textButton} disabled={disabled || pkg.units.length>=30 || pkg.objectives.length>=200} onClick={createUnit}>
            <FolderPlus size={18}/> Unidad
          </button>
        </div>
        <div className={local.activityList}>

        {pkg.units.map((unit,unitIndex) => <UnitGroup
          path={"package.units."+unitIndex+".title"} editing={editing===unit.key} onEdit={value=>setEditing(value?unit.key:"")}
          rename={title=>change({...pkg,units:pkg.units.map(item=>item===unit?{...item,title}:item),
            objectives:pkg.objectives.map(item=>item.unitKey===unit.key && item.title===unit.title?{...item,title}:item)})} key={unit.key} unit={unit} onRemove={onRemove} count={unit.activityKeys.filter(visible).length}
          current={unit === currentUnit} expanded={(expandedUnits?.[unit.key] ?? unit === currentUnit)}
          onToggle={open => {
            selectUnit?.(unit.key, open);
            if (open && unit !== currentUnit) select(unit.activityKeys.find(visible) ?? "");
          }}>
          {unit.activityKeys.filter(visible).map((key,pos,keys) => {
            const index = activityIndices.get(key); const item = index === undefined ? undefined : pkg.activities[index];
            if (!item || index === undefined) return <p key={key} role="alert">Hay una actividad ausente en la unidad.</p>;
            const active = activity?.key === key && mode === "edit"; const Icon = activityIconsV2[item.kind];
            const label=item.displayTitle || item.prompt || activityLabelV2(item);
            return <div key={key} className={local.navRow} draggable={!disabled}
              onDragStart={event=>event.dataTransfer.setData("application/x-koraz-activity",key)}
              onDragOver={event=>{if(event.dataTransfer.types.includes("application/x-koraz-activity")) event.preventDefault();}}
              onDrop={event=>{event.preventDefault();move(event.dataTransfer.getData("application/x-koraz-activity"),key);}}>
              <details open={active} data-selected={activity?.key === key} className={local.activityListItem} onToggle={event => {
                if (!event.currentTarget.open) return;
                const summary = event.currentTarget.querySelector<HTMLElement>("summary");
                if (summary?.dataset.pendingFieldPath) { pendingFocus.current = summary.dataset.pendingFieldPath; delete summary.dataset.pendingFieldPath; }
                if (!active) select(key);
              }}><summary onClick={event => { event.preventDefault(); select(key); }} data-field-path={active ? undefined : `package.activities.${index}`} data-lazy-activity={active ? undefined : "true"} title={activityLabelV2(item)+" · "+label} aria-label={activityLabelV2(item)+" · "+label}>
                <Icon size={18} data-kind={item.kind} aria-hidden /><strong>{label}</strong>
              </summary></details>
              {!disabled && <DropdownMenu.Root>
                <DropdownMenu.Trigger aria-label="Acciones de actividad" className={local.removeItem}><DotsThree size={18}/></DropdownMenu.Trigger>
                <DropdownMenu.Portal><DropdownMenu.Content className={ui.popup} align="start" sideOffset={4}>
                  <DropdownMenu.Item disabled={!pos} onSelect={()=>move(key,keys[pos-1]!)}><ArrowUp/>Subir actividad</DropdownMenu.Item>
                  <DropdownMenu.Item disabled={pos===keys.length-1} onSelect={()=>move(key,keys[pos+1]!)}><ArrowDown/>Bajar actividad</DropdownMenu.Item>
                  <DropdownMenu.Item disabled={pkg.activities.length+(item.kind==="case"?item.payload.stages.length:0)>=2000} onSelect={()=>{
                    const next=copyContent(pkg,item.objectiveKey,key);
                    const copy=next.activities.slice(pkg.activities.length).find(entry=>entry.kind===item.kind);
                    if(copy){change(next);setSelectedKey(copy.key);selectUnit?.(unit.key);setMode("edit");}
                  }}><Copy/>Duplicar actividad</DropdownMenu.Item>
                </DropdownMenu.Content></DropdownMenu.Portal>
              </DropdownMenu.Root>}
              <RemoveButton kind="actividad" itemKey={key} name={item.displayTitle || item.prompt || activityLabelV2(item)} onRemove={onRemove} />
            </div>;
          })}
        </UnitGroup>)}
        {!pkg.units.length ? <p className={local.listEmpty}>Las actividades aparecerán aquí, organizadas por unidad.</p> : null}
        </div>
        <div className={local.navigatorFooter}><button aria-label="Añadir actividad" title="Añadir actividad" data-field-path="activity.new" className={styles.textButton} type="button" disabled={disabled || !defaultObjective || pkg.activities.length >= 2000} onClick={() => setPickerOpen(true)}><Plus size={16} aria-hidden /> Añadir actividad</button></div>
      </aside>
      {activity && fields ? <ActivityDetailV2 key={activity.key} fields={fields} disabled={disabled} mode={mode} setMode={setMode} /> : <div className={local.activityWelcome}><BookOpen size={40} weight="light" aria-hidden /><h3>{defaultObjective ? "Crea tu primera actividad" : "Crea una unidad para comenzar"}</h3><p>{defaultObjective ? "Explora los tipos y prueba un ejemplo antes de elegir." : "Usa el botón Unidad para empezar."}</p>{defaultObjective ? <button className={styles.primaryAction} type="button" disabled={disabled} onClick={() => setPickerOpen(true)}>Elegir actividad</button> : null}</div>}
    </div>

  </div>;
}
