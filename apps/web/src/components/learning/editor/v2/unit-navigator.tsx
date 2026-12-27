import { CaretDown, MagnifyingGlass } from "@phosphor-icons/react";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import type { RoutePackage } from "@cediah/contracts";
import local from "./styles.module.css";

export function filterUnits(units: RoutePackage["units"], field: "objectiveKeys" | "activityKeys", search: string, label: (key: string) => string) {
  const term = search.trim().toLocaleLowerCase("es");
  return units.flatMap(item => {
    if (!term || item.title.toLocaleLowerCase("es").includes(term)) return [{ item, keys: item[field] }];
    const keys = item[field].filter(key => label(key).toLocaleLowerCase("es").includes(term));
    return keys.length ? [{ item, keys }] : [];
  });
}

export function UnitNavigator({ title, count, action, search, setSearch, children, footer }: {
  title: "Objetivos" | "Actividades"; count: number; action: ReactNode; search: string;
  setSearch: (text: string) => void; children: ReactNode; footer?: ReactNode;
}) {
  const label = title === "Objetivos" ? "Buscar objetivo" : "Buscar actividad";
  return <aside className={local.activityNavigator} aria-label={title + " por unidad"}>
    <div className={local.activitiesHeading}><h2>{title} <span>{count}</span></h2>{action}</div>
    <label className={local.activitySearch}>
      <MagnifyingGlass size={17} aria-hidden /><span className={local.visuallyHidden}>{label}</span>
      <input type="search" placeholder={label} value={search} onChange={event => setSearch(event.target.value)} />
    </label>
    <div className={local.activityList}>{children}</div>
    {footer}
  </aside>;
}

export type UnitNavigation = {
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
        onClick={() => onToggle(!current || !expanded)}>
        <span>{title || "Unidad sin título"}</span><small>{count}</small>
        <CaretDown size={14} aria-hidden />
      </button>
    </h3>
    <div hidden={!expanded}>{children}</div>
  </section>;
}
