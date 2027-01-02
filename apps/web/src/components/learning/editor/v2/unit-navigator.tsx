import { CaretDown, PencilSimple, Trash } from "@phosphor-icons/react";
import type { RemovalTarget } from "./studio-model";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { RoutePackage } from "@cediah/contracts";
import local from "./styles.module.css";

export type UnitNavigation = {
  onRemove?: (target: RemovalTarget) => void;
  unit?: RoutePackage["units"][number];
  expandedUnits?: Record<string, boolean>;
  selectUnit?: (key: string, expanded?: boolean) => void;
};

export function RemoveButton({ kind, itemKey, name, onRemove }: Pick<UnitNavigation, "onRemove"> & {
  kind: RemovalTarget["kind"]; itemKey: string; name: string;
}) {
  return onRemove && <button type="button" className={local.removeItem} title={`Eliminar ${kind} «${name}»`}
    aria-label={`Eliminar ${kind}`} onClick={() => onRemove({ kind, key: itemKey })}>
    <Trash size={16} aria-hidden />
  </button>;
}

export function UnitGroup({ unit, count, current, expanded, onToggle, onRemove, children, editing, onEdit, rename, path }: Pick<UnitNavigation, "onRemove"> & {
  editing: boolean; onEdit: (editing:boolean)=>void; rename:(value:string)=>void; path:string;
  unit: RoutePackage["units"][number]; count: number; current: boolean; expanded: boolean;
  onToggle: (open: boolean) => void; children: ReactNode;
}) {
  const group = useRef<HTMLElement>(null);
  useLayoutEffect(() => {
    const section = group.current;
    if (current && section?.parentElement && window.matchMedia("(min-width: 1001px)").matches) {
      section.parentElement.scrollTop = section.offsetTop;
    }
  }, [current]);
  return <section ref={group}>
    <h2 className={local.activityUnit}>
      {editing ? <label className={local.unitName}><span aria-hidden="true">*</span>
        <input aria-label="Nombre de la unidad" required maxLength={240} value={unit.title} data-field-path={path}
          ref={input=>{if(input && document.activeElement!==input){input.focus();input.select();}}}
          onChange={event=>rename(event.target.value)} onBlur={()=>onEdit(false)}
          onKeyDown={event=>{if(event.key==="Enter" || event.key==="Escape")event.currentTarget.blur();}}/>
      </label> : <button type="button" aria-current={current ? "true" : undefined} aria-expanded={expanded}
        onClick={() => onToggle(!expanded)}>
        <span>{unit.title || "Unidad sin título"}</span><small>{count}</small>
        <CaretDown size={14} aria-hidden />
      </button>}
      {!editing && onRemove && <button className={local.removeItem} type="button" aria-label="Editar nombre de la unidad" data-field-path={path}
        title="Editar nombre de la unidad" onClick={()=>onEdit(true)}><PencilSimple size={15}/></button>}
      <RemoveButton kind="unidad" itemKey={unit.key} name={unit.title} onRemove={onRemove} />
    </h2>
    <div hidden={!expanded}>{children}</div>
  </section>;
}
