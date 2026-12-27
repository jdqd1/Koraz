import { CaretDown, Trash } from "@phosphor-icons/react";
import type { RemovalTarget } from "./studio-model";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { RoutePackage } from "@cediah/contracts";
import local from "./styles.module.css";

export function UnitNavigator({ title, count, action, onSwitch, children }: {
  title: "Unidades" | "Actividades" | "Evaluaciones"; count: number; action: ReactNode; onSwitch?: () => void; children: ReactNode;
}) {
  return <aside className={local.activityNavigator} aria-label={title === "Actividades" ? "Actividades por unidad" : title}>
    {!onSwitch && <div className={local.activitiesHeading}><h2>{title} <span>{count}</span></h2>{action}</div>}
    {onSwitch && <div className={local.modeSwitch} role="group" aria-label="Vista de la unidad" data-unit-view>
      <button type="button" aria-pressed={title === "Unidades"} onClick={title === "Unidades" ? undefined : onSwitch}>Objetivos</button>
      <button type="button" aria-pressed={title === "Actividades"} onClick={title === "Actividades" ? undefined : onSwitch}>Actividades</button>
    </div>}
    <div className={local.activityList}>{children}</div>
    {onSwitch && <div className={local.navigatorFooter}>{action}</div>}
  </aside>;
}

export type UnitNavigation = {
  onSwitch?: () => void;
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

export function UnitGroup({ unit, count, current, expanded, onToggle, onRemove, children }: Pick<UnitNavigation, "onRemove"> & {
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
      <button type="button" aria-current={current ? "true" : undefined} aria-expanded={expanded}
        onClick={() => onToggle(!expanded)}>
        <span>{unit.title || "Unidad sin título"}</span><small>{count}</small>
        <CaretDown size={14} aria-hidden />
      </button>
      <RemoveButton kind="unidad" itemKey={unit.key} name={unit.title} onRemove={onRemove} />
    </h2>
    <div hidden={!expanded}>{children}</div>
  </section>;
}
