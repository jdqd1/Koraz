"use client";

import { BookOpen, SquaresFour, CaretDown, CaretRight, CaretUp, CheckCircle, Clock, Flask, Heart, MagnifyingGlass, PlayCircle } from "@phosphor-icons/react";
import { useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import type { LearningRouteContext } from "@/lib/learning-navigation";
import { normalizeSearchText } from "@/lib/content-search";
import Link from "next/link";
import { LearningPathCard } from "./learning-path-card";
import { CatalogDetail } from "./catalog-detail";
import { isV2Card, routeHref, stateMatches, type RouteCard, type V2Path, type V2State } from "./v2/model";
import styles from "./catalog.module.css";

const views = { catalogo: "Todo", iniciadas: "En curso", pendientes: "Pendientes", completadas: "Completadas" };

export function LearningCatalog({ paths, unavailable, states = [], initialPath, context, notice }: {
  initialPath?: V2Path;
  context?: LearningRouteContext;
  notice?: string | null;
  paths: RouteCard[];
  unavailable: boolean;
  states?: V2State[];
}) {
  const params = useSearchParams();
  const [query, setQuery] = useState("");
  const term = normalizeSearchText(query.trim());
  const origin = context?.origin ? new URL(context.origin, "https://learning.local") : null;
  const requested = params?.get("vista") ?? origin?.searchParams.get("vista") ?? "";
  const subjectId = params?.get("materia");
  const topicId = params?.get("tema");
  const rows = useMemo(() => {
    const byEnrollment = new Map<string, V2State>(states.map(state => [state.enrollmentId, state]));
    return paths.map(path => {
      const enrollment = isV2Card(path) ? path.enrollmentId : path.enrollment?.id;
      const candidate = enrollment ? byEnrollment.get(enrollment) ?? null : null;
      const state = isV2Card(path) && stateMatches(path, candidate) ? candidate : null;
      const done = isV2Card(path) ? path.completed || state?.completedAt : path.enrollment?.completedAt;
      const status = done ? "completadas" : enrollment ? "iniciadas" : "pendientes";
      const location = path.location;
      const topic = location?.topic ?? (isV2Card(path) ? path.topicLabel : path.topic.title);
      const search = normalizeSearchText([path.title, topic, location?.subject].join(" "));
      const total = state?.plannedRequiredActivities ?? (isV2Card(path) ? path.activityCount : undefined);
      const completed = state ? state.completedActivities + state.dispensedActivities : done ? total : enrollment ? undefined : 0;
      const percent = done ? 100 : !enrollment ? 0 : total && completed !== undefined ? Math.round(completed * 100 / total) : null;
      return { path, state, status, location, search, topic, unit: location?.topicId ?? topic, total, completed, percent, subject: location?.subjectId ?? "otras" };
    }).sort((a,b) => (a.location?.subjectOrder ?? Infinity) - (b.location?.subjectOrder ?? Infinity)
      || (a.location?.subject ?? "").localeCompare(b.location?.subject ?? "", "es")
      || (a.location?.topicOrder ?? 0) - (b.location?.topicOrder ?? 0)
      || (a.location?.topic ?? "").localeCompare(b.location?.topic ?? "", "es")
      || (a.location?.position ?? 0) - (b.location?.position ?? 0)
      || a.path.title.localeCompare(b.path.title, "es"));
  }, [paths, states]);
  const initial = initialPath && rows.find(row => isV2Card(row.path) && row.path.id === initialPath.pathId);
  const view = Object.hasOwn(views, requested) && (!initial || initial.status === requested) ? requested : "catalogo";
  const [selection, setSelection] = useState(initial?.path.id ?? "");
  const [expanded, setExpanded] = useState<Set<string> | null>(null);
  const [drawer, setDrawer] = useState(!!initial);
  const search = useRef<HTMLInputElement>(null);
  const panel = useRef<HTMLButtonElement>(null);
  const trigger = useRef<HTMLButtonElement | null>(null);
  const grid = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState<boolean | null>(null);
  const matches = rows.filter(row => row.search.includes(term));
  const visible = matches.filter(row => view === "catalogo" || row.status === view);
  const active = visible.find(row => row.path.id === selection)
    ?? visible.find(row => row.subject === subjectId && (!topicId || row.unit === topicId))
    ?? visible.find(row => row.state?.nextAction.kind === "resume")
    ?? visible.find(row => row.status === "iniciadas") ?? visible[0];
  const showingDetail = drawer && wide === false && !!active;
  const subjects = Map.groupBy(visible, row => row.subject);
  const keys = visible.flatMap(row => [row.subject, row.subject + "/" + row.unit]);
  const opened = expanded ?? new Set(term ? keys : active && (initial || subjectId) ? [active.subject, active.subject + "/" + active.unit] : []);
  const all = keys.every(key => opened.has(key));
  function originFor(row: typeof rows[number]) {
    return view !== "catalogo" ? "/aprendizaje?vista=" + view : row.location
      ? "/aprendizaje?materia=" + row.subject + "&tema=" + row.unit : undefined;
  }

  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => {
      const desktop = entry!.contentRect.width >= 1040;
      if (desktop) setDrawer(false);
      setWide(desktop);
    });
    if (grid.current) observer.observe(grid.current);
    function shortcut(event: KeyboardEvent) {
      if (event.key !== "/" || event.ctrlKey || event.metaKey || event.altKey || panel.current ||
        (event.target instanceof HTMLElement && event.target.closest("input,textarea,select,[contenteditable]"))) return;
      event.preventDefault();
      search.current?.focus();
    }
    window.addEventListener("keydown", shortcut);
    return () => { observer.disconnect(); window.removeEventListener("keydown", shortcut); };
  }, []);
  useEffect(() => {
    if (!showingDetail) {
      trigger.current?.focus();
      trigger.current = null;
      return;
    }
    panel.current?.focus({ preventScroll: true });
    panel.current?.scrollIntoView({ block: "start" });
    function close(event: KeyboardEvent) {
      if (event.key === "Escape" && !event.defaultPrevented && !document.querySelector("dialog[open]")) setDrawer(false);
    }
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [showingDetail]);

  function toggle(key: string) {
    const next = new Set(opened);
    if (next.has(key)) next.delete(key);
    else next.add(key);
    setExpanded(next);
  }
  function choose(key: string) {
    setSelection("");
    setExpanded(null);
    setQuery("");
    const filter = key === "catalogo" ? "" : "?vista=" + key;
    if (initialPath) window.location.assign("/aprendizaje" + filter);
    else window.history.pushState(null, "", window.location.pathname + filter);
  }
  function percentage(group: typeof rows) {
    if (group.some(row => row.percent === null)) return null;
    if (group.every(row => row.total && row.completed !== undefined)) {
      return Math.round(100 * group.reduce((sum, row) => sum + row.completed!, 0) / group.reduce((sum, row) => sum + row.total!, 0));
    }
    return Math.round(group.reduce((sum, row) => sum + row.percent!, 0) / group.length);
  }
  function route(row: typeof rows[number]) {
    const { path, total, percent } = row;
    const content = <>
      <span className={styles.dot} />
      <span className={styles.copy}>{path.title}<small>{total != null ? total + (total === 1 ? " actividad" : " actividades")
        : path.unitCount + (path.unitCount === 1 ? " unidad" : " unidades")}</small></span>
      {percent !== null && <b>{percent}%</b>}<CaretRight aria-hidden />
    </>;
    if (!isV2Card(path)) return <Link key={path.id} className={styles.route} prefetch={false}
      href={routeHref(path.slug, undefined, originFor(row))} aria-label={"Abrir ruta " + path.title}>{content}</Link>;
    return <button key={path.id} className={styles.route} aria-pressed={active === row} data-status={row.status}
      onClick={event => { if (!wide) trigger.current = event.currentTarget; setSelection(path.id); setDrawer(!wide); }}>{content}</button>;
  }
  const detail = active && (isV2Card(active.path)
    ? <CatalogDetail key={active.path.id + active.path.pathVersionId + active.path.enrollmentId} card={active.path} state={active.state} origin={originFor(active)}
        initialPath={active === initial ? initialPath : undefined} focusUnit={active === initial ? context?.unit : undefined} />
    : <LearningPathCard path={active.path} origin={originFor(active)} />);

  return <section className={styles.catalog} id="learning-main" data-detail={showingDetail} aria-label="Aprendizaje guiado">
    <header>
      <h1>Mis rutas</h1>
      {!!paths.length && <label className={styles.search}>
        <MagnifyingGlass size={18} aria-hidden />
        <input ref={search} type="search" aria-label="Buscar por ruta o tema" placeholder="Buscar materia, unidad o tema..."
          value={query} onChange={event => { setQuery(event.target.value); setExpanded(null); }} />
        <kbd>/</kbd>
      </label>}
    </header>
    {notice && <p role="status">{notice}</p>}
    {unavailable && <p role="alert">No pudimos cargar todas las rutas. <a href="/aprendizaje">Reintentar</a></p>}
    {!unavailable && !paths.length && <p role="status">Aún no hay rutas publicadas.</p>}
    {!!paths.length && <nav className={styles.views} aria-label="Mostrar rutas">
      {Object.entries(views).map(([key, label], index) => {
        const Icon = [SquaresFour, PlayCircle, Clock, CheckCircle][index];
        return <button key={key} aria-pressed={view === key} aria-label={label} data-status={key}
          onClick={() => choose(key)}>{Icon && <Icon aria-hidden />}{label}<b>{key === "catalogo" ? matches.length : matches.filter(row => row.status === key).length}</b></button>;
      })}
      {!!visible.length && <button className={styles.expand} onClick={() => setExpanded(new Set(all ? [] : keys))}>
        {all ? <CaretUp aria-hidden /> : <CaretDown aria-hidden />}{all ? "Contraer todo" : "Expandir todo"}
      </button>}
    </nav>}
    {!!paths.length && !visible.length && <p role="status">{term ? "Sin resultados." : "No hay rutas en esta sección."} <button onClick={() => choose(term ? view : "catalogo")}>{term ? "Limpiar búsqueda" : "Ver catálogo"}</button></p>}
    <div className={styles.grid} ref={grid} data-wide={!!wide}>
      <div>
        {[...subjects].map(([id, group]) => {
          const units = Map.groupBy(group, row => row.unit);
          const title = group[0]!.location?.subject || "Sin materia";
          const Icon = /fisiolog/i.test(title) ? Heart : /patolog/i.test(title) ? Flask : BookOpen;
          const percent = percentage(group);
          return <section className={styles.subject} key={id}>
            <button className={styles.heading} aria-expanded={opened.has(id)} onClick={() => toggle(id)}>
              <Icon aria-hidden /><span className={styles.copy}>{title}<small>{units.size} {units.size === 1 ? "unidad" : "unidades"}</small></span>
              {percent !== null && <><span className={styles.track} data-done={percent === 100}><i style={{width: percent + "%"}} /></span><b>{percent}%</b></>}
              {opened.has(id) ? <CaretUp aria-hidden /> : <CaretDown aria-hidden />}
            </button>
            {opened.has(id) && <div className={styles.units}>
              {[...units].map(([unit, items]) => {
                const key = id + "/" + unit;
                const percent = percentage(items);
                return <div key={key}>
                  <button className={styles.unit} aria-expanded={opened.has(key)} onClick={() => toggle(key)}>
                    {opened.has(key) ? <CaretDown aria-hidden /> : <CaretRight aria-hidden />}
                    <span className={styles.copy}>{items[0]!.topic}</span>{percent !== null && <b>{percent}%</b>}
                  </button>
                  {opened.has(key) && items.map(route)}
                </div>;
              })}
            </div>}
          </section>;
        })}
      </div>
      {wide ? <aside className={styles.side}>{detail}</aside> :
        showingDetail && <section className={styles.drawer} aria-label="Detalles de la ruta">
          <button ref={panel} onClick={() => setDrawer(false)}>← Volver</button>
          {detail}
        </section>}
    </div>
  </section>;
}
