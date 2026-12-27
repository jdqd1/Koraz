import { CaretDown } from "@phosphor-icons/react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { RoutePackage } from "@cediah/contracts";
import local from "./styles.module.css";

export function UnitNavigator({ title, count, action, onSwitch, children }: {
  title: "Unidades" | "Actividades" | "Evaluaciones"; count: number; action: ReactNode; onSwitch?: () => void; children: ReactNode;
}) {
  return <aside className={local.activityNavigator} aria-label={title === "Actividades" ? "Actividades por unidad" : title}>
    <div className={local.activitiesHeading}><h2>{title} <span>{count}</span></h2>{action}</div>
    {onSwitch && <div className={local.modeSwitch} role="group" aria-label="Vista de la unidad" data-unit-view>
      <button type="button" aria-pressed={title === "Unidades"} onClick={title === "Unidades" ? undefined : onSwitch}>Objetivos</button>
      <button type="button" aria-pressed={title === "Actividades"} onClick={title === "Actividades" ? undefined : onSwitch}>Actividades</button>
    </div>}
    <div className={local.activityList}>{children}</div>
  </aside>;
}

export type UnitNavigation = {
  onSwitch?: () => void;
  unit?: RoutePackage["units"][number];
  expandedUnits?: Record<string, boolean>;
  selectUnit?: (key: string, expanded?: boolean) => void;
};

export function UnitGroup({ title, count, current, expanded, onToggle, children }: {
  title: string; count: number; current: boolean; expanded: boolean;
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
    <h3 className={local.activityUnit}>
      <button type="button" aria-current={current ? "true" : undefined} aria-expanded={expanded}
        onClick={() => onToggle(!expanded)}>
        <span>{title || "Unidad sin título"}</span><small>{count}</small>
        <CaretDown size={14} aria-hidden />
      </button>
    </h3>
    <div hidden={!expanded}>{children}</div>
  </section>;
}
