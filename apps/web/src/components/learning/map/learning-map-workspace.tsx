"use client";
import { ReviewLink } from "../learning-today-panel";
import Link from "next/link";
import { normalizeSearchText } from "@/lib/content-search";
import { actionLabel, routeHref } from "../v2/model";
import { RouteAction } from "../v2/route-action";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { ReactFlowProvider } from "@xyflow/react";
import "@xyflow/react/dist/style.css";
import {
  ArrowLeft,
  CaretRight,
  ListBullets, ArrowRight, MagnifyingGlass,
  MapTrifold,
  X,
} from "@phosphor-icons/react";
import type {
  MapItem,
  MapRoute,
} from "@cediah/contracts";
import { MapWorkspaceProvider, useMapWorkspace } from "./map-provider";
import type { MapClient } from "./map-client";
import { buildMapHref, mapItemRoute, ROOT_MAP_ROUTE } from "./map-route";
import { LearningMapItem, type MapItemAction } from "./nodes/learning-map-item";
import { MedicalMapIcon } from "./medical-map-icon";
import { LessonDetailPanel } from "./lesson-detail-panel";
import { MapMobileSheet } from "./map-mobile-sheet";
import { MapIconColorDialog } from "./map-icon-color-dialog";
import styles from "./learning-map.module.css";
import { guidedMapClient, v2MapItem, v2MapGroup, v2MapLevel, v2MapSummary } from "./v2-adapter";
import { V2MapPanel } from "../v2/map-panel";
import { V2MapStatus } from "./v2-status";
const Canvas = dynamic(() => import("./learning-map-canvas"), {
  ssr: false,
  loading: () => <p className={styles.empty}>Preparando mapa…</p>,
});
function Workspace() {
  const {
    account,
    client,
    level,
    loading,
    error,
    phase,
    direction,
    queue,
    navigate,
    back,
    refresh,
    prefetch,
    detail,
  } = useMapWorkspace();
  const root = useRef<HTMLDivElement>(null),
    heading = useRef<HTMLHeadingElement>(null);
  const [wide, setWide] = useState(false),
    [list, setList] = useState(true);
  const [queries, setQueries] = useState<Record<string, string>>({});
  const offsets = useRef(new Map<string, number>());
  const selecting = false;
  const
    [info, setInfo] = useState<MapItem | "container" | null>(null),
    [colorItem, setColorItem] = useState<MapItem | null>(null),
    [iconColors, setIconColors] = useState<Record<string, string>>({});
  const [message, setMessage] = useState("");
  const backToParent = useCallback(() => { setInfo(null); back(); }, [back]);
  useEffect(() => {
    const el = root.current;
    if (!el) return;
    let frame = 0;
    const size = () => {
      const parent = el.parentElement && getComputedStyle(el.parentElement);
      const bottom = parent ? parseFloat(parent.paddingBottom) + parseFloat(parent.marginBottom) : 0;
      el.style.setProperty(
        "--map-height",
        `${Math.max(240, (window.visualViewport?.height ?? window.innerHeight) - el.getBoundingClientRect().top - bottom)}px`,
      );
    };
    const scheduleSize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(size);
    };
    const observer = new ResizeObserver((entries) => {
      setWide(entries[0]!.contentRect.width >= 768);
      scheduleSize();
    });
    observer.observe(el);
    window.addEventListener("resize", scheduleSize);
    window.visualViewport?.addEventListener("resize", scheduleSize);
    size();
    return () => {
      observer.disconnect();
      cancelAnimationFrame(frame);
      window.removeEventListener("resize", scheduleSize);
      window.visualViewport?.removeEventListener("resize", scheduleSize);
    };
  }, []);
  const currentLevelKey = level?.levelKey;
  const mapId = level?.mapId;
  useEffect(() => {
    if (!mapId) return;
    const timer = window.setTimeout(() => {
      try {
        const saved = localStorage.getItem(`map-icon-colors:${account}:${mapId}`);
        setIconColors(saved ? JSON.parse(saved) as Record<string, string> : {});
      } catch { setIconColors({}); }
    }, 0);
    return () => clearTimeout(timer);
  }, [account, mapId]);
  useEffect(() => {
    if (currentLevelKey) heading.current?.focus({ preventScroll: true });
  }, [currentLevelKey]);
  const routeFor = useCallback(
    (item: MapItem): MapRoute => {
      if (!level) return ROOT_MAP_ROUTE;
      return mapItemRoute(level, item);
    },
    [level],
  );
  const open = useCallback(
    (item: MapItem) => {
      setInfo(null);
      navigate(routeFor(item));
    },
    [navigate, routeFor],
  );
  const action = useCallback((item: MapItem, action: MapItemAction) => {
    if (action === "info") {
      setInfo(item);
    }
    if (action === "color") {
      setColorItem(item);
    }
  }, []);
  const intention = useCallback(
    (item: MapItem) => prefetch(routeFor(item)),
    [prefetch, routeFor],
  );
  const closePanel = useCallback(() => {
    setInfo(null);
    if (level?.selectedLesson || level?.route.unitStableKey && v2MapLevel(level)) back();
    else if (detail && level)
      window.history.replaceState(null, "", buildMapHref(level.route));
  }, [back, detail, level]);
  const saveIconColor = (item: MapItem, color: string | null) => {
    if (!level) return;
    const next = { ...iconColors };
    if (color) next[item.occurrenceId] = color;
    else delete next[item.occurrenceId];
    setIconColors(next);
    try { localStorage.setItem(`map-icon-colors:${account}:${level.mapId}`, JSON.stringify(next)); } catch { /* Keep this session's choice. */ }
    setColorItem(null);
  };
  useEffect(() => {
    const escape = (e: KeyboardEvent) => {
      if (
        e.key === "Escape" &&
        !(e.target instanceof HTMLInputElement)
      )
        closePanel();
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [closePanel]);
  async function resolveConflict(mine: boolean) {
    try {
      for (const [key, q] of queue.levels)
        if (q.state === "conflict") {
          const r =
            queue.routes.get(key) ??
            (key === "root"
              ? ROOT_MAP_ROUTE
              : key.startsWith("node:")
                ? { nodeId: key.slice(5), entryId: null, unitStableKey: null }
                : level?.levelKey === key
                  ? level.route
                  : null);
          if (!r)
            throw new Error(
              "Vuelve al bloque con cambios pendientes para resolver su conflicto.",
            );
          const saved = await client.level(r);
          queue.resolve(key, saved.layout.rowVersion, mine);
        }
      await refresh();
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "No pudimos recuperar las posiciones.",
      );
    }
  }
  const selected = useMemo(() => level?.selectedLesson || level?.route.unitStableKey && v2MapLevel(level)
      ? [
          level.route.unitStableKey
            ? `lesson:${level.route.unitStableKey}`
            : level.route.entryId!,
        ]
      : [], [level]);
  const unavailableSelection =
    level?.route.entryId &&
    !level.selectedLesson &&
    level.items.find(
      (item) =>
        item.occurrenceId === level.route.entryId &&
        item.kind === "lesson" &&
        item.availability !== "available",
    );
  const v2Selection = v2MapLevel(level);
  const v2Info = info && info !== "container" ? v2MapItem(info) : null;
  const progress = level?.items.length ? level.containerSummary.progress : null;
  const key = level?.levelKey ?? "";
  const restoreScroll = useCallback((el: HTMLDivElement | null) => {
    if (el) el.scrollTop = offsets.current.get(key) ?? 0;
  }, [key]);
  const searchable = (level?.items.length ?? 0) > 4;
  const query = searchable ? queries[key] ?? "" : "";
  const term = normalizeSearchText(query.trim());
  const items = level?.items ?? [];
  const matches = term ? items.filter(item => normalizeSearchText(item.title).includes(term)) : items;
  const routes = items.flatMap(item => {
    const route = v2MapItem(item);
    return (v2MapGroup(item) ?? (route ? [route] : [])).map(meta => ({ ...meta, item }));
  });
  const available = routes.filter(({ state }) => state && state.availability !== "maintenance" && state.nextAction.kind !== "none");
  const active = available.find(({ state }) => state?.nextAction.kind === "resume") ?? available[0];
  const ongoing = items.find(item => !v2MapItem(item) && item.availability === "available" && item.progress.status === "in_progress");
  const featured = active?.item ?? ongoing;
  const next = active?.state?.nextAction;
  const progressLabel = progress && progress.percentage !== null ? (
    <span className={styles.levelStatus}>
      <span className={styles.levelProgress} aria-hidden="true"><span style={{ width: `${progress.percentage}%` }} /></span>
      {progress.percentage} % de avance
      {progress.completedEssentialSteps !== null && progress.totalEssentialSteps !== null ?
        <span className={styles.hidden}>{progress.completedEssentialSteps} de {progress.totalEssentialSteps} actividades esenciales completadas</span> : null}
    </span>
  ) : null;
  const panel = level && (v2Selection && (level.route.unitStableKey || detail || info) || v2Info) ? (
    <V2MapPanel meta={v2Info ?? v2Selection!} route={level.route} onClose={closePanel} onSelectUnit={key => navigate({ ...level.route, unitStableKey: key })} />
  ) : unavailableSelection ? (
    <aside className={styles.panel} aria-label="Lección no disponible">
      <header className={styles.panelHeader}>
        <h2>Lección no disponible</h2>
        <button
          className={styles.iconButton}
          aria-label="Cerrar lección"
          onClick={back}
        >
          <X size={18} />
        </button>
      </header>
      <div className={styles.panelScroll}>
        <p>
          La lección fue retirada o no existe en tu versión actual de la ruta.
          Tu organización y el progreso registrado se conservan.
        </p>
        <button
          className={styles.button}
          onClick={() => void refresh().catch((e) => setMessage(e.message))}
        >
          Actualizar contenido
        </button>
      </div>
    </aside>
  ) : level?.selectedLesson ? (
    <LessonDetailPanel
      key={`${level.selectedLesson.pathId}:${level.selectedLesson.unitStableKey}`}
      lesson={level.selectedLesson}
      onClose={closePanel}
    />
  ) : info || detail ? (
    <aside className={`${styles.panel} ${styles.infoPanel}`} aria-label="Información del contenido">
      <header className={styles.panelHeader}>
        <div className={styles.panelTitle}>
          <h2>
            {info && info !== "container"
              ? info.title
              : level?.containerSummary.title}
          </h2>
          {(!info || info === "container") && level?.containerSummary.description ? <p>{level.containerSummary.description}</p> : null}
        </div>
        <button
          className={styles.iconButton}
          aria-label="Cerrar información"
          onClick={closePanel}
        >
          <X size={18} />
        </button>
      </header>
      <div className={styles.panelScroll}>
        {info && info !== "container" ? (
          <>
            <p>
              {info.progress.percentage !== null ? `${info.progress.percentage} % de avance · ` : null}
              {info.childCountLabel}
              {v2MapGroup(info) ? " · Práctica por objetivos" : null}
            </p>
            <button className={styles.primary} onClick={() => open(info)}>
              Abrir contenido
            </button>
          </>
        ) : (
          level?.items.map((item) => (
            <div className={styles.suggestion} key={item.occurrenceId}>
              <div>
                <strong>{item.title}</strong>
                <small>{v2MapItem(item) ? v2MapSummary(v2MapItem(item)!) : v2MapGroup(item) ? "Práctica por objetivos" : item.progress.percentage === null ? item.childCountLabel : `${item.progress.percentage} %`}</small>
              </div>
              <button
                className={styles.iconButton}
                aria-label={`Abrir ${item.title}`}
                onClick={() => open(item)}
              >
                <CaretRight size={18} />
              </button>
            </div>
          ))
        )}
        {level?.edges.length ? (
          <details>
            <summary>Relaciones del nivel</summary>
            <ul>
              {level.edges.map((e, i) => (
                <li key={i}>
                  {
                    level.items.find(
                      (x) => x.occurrenceId === e.sourceOccurrenceId,
                    )?.title
                  }{" "}
                  →{" "}
                  {
                    level.items.find(
                      (x) => x.occurrenceId === e.targetOccurrenceId,
                    )?.title
                  }
                  : {e.label}
                </li>
              ))}
            </ul>
          </details>
        ) : null}
      </div>
    </aside>
  ) : null;
  return (
    <section className={styles.workspace} data-catalog={list} ref={root} aria-label={list ? "Aprendizaje guiado" : "Mapa de aprendizaje"}>
      <div
        data-map-background
        style={{
          display: "flex",
          flexDirection: "column",
          flex: 1,
          minHeight: 0,
        }}
      >
        <header className={styles.header}>
          <div className={styles.headerIdentity}>
            {level?.route.nodeId ? (
              <button
                className={`${styles.iconButton} ${styles.backButton}`}
                aria-label={list ? "Volver" : "Atrás en el mapa"}
                onClick={backToParent}
              >
                <ArrowLeft size={20} />
              </button>
            ) : null}
            <div className={styles.headerText}>
              <h1 ref={heading} tabIndex={-1}>
                {list && !level?.route.nodeId ? "Mis rutas" : level?.containerSummary.title ?? "Mi mapa de aprendizaje"}
              </h1>
              {!level?.route.nodeId && (!list || !featured) ? progressLabel : null}
            </div>
          </div>
          <div className={styles.headerActions}>
            <span className={styles.status} role="status">
              {loading ? "Abriendo…" : queue.state === "saving" ? "Guardando…" : queue.state === "saved" ? "" : "Posiciones pendientes"}
            </span>
            {!level?.route.nodeId ? <ReviewLink className={styles.button} /> : null}
            <button className={`${styles.button} ${styles.viewToggle}`} aria-label={list ? "Vista de mapa" : "Vista de lista"} title={list ? "Mapa" : "Lista"} onClick={() => setList(!list)}>
              {list ? <MapTrifold size={19} /> : <ListBullets size={19} />}
            </button>
          </div>
        </header>
        {level?.route.nodeId ? <div className={styles.navigationLine}>
          <nav className={styles.breadcrumbs} aria-label="Ruta del mapa">
            {level.ancestry.slice(0, -1).map((ancestor, index) => <span key={index}>
              <button onClick={() => { setInfo(null); navigate(ancestor.route); }}>{ancestor.route.nodeId ? ancestor.title : list ? "Mis rutas" : "Mi mapa"}</button>
              {index < level.ancestry.length - 2 ? <CaretRight size={12} aria-hidden="true" /> : null}
            </span>)}
          </nav>
          {v2Selection ? <span className={styles.levelStatus} role="group" aria-label={v2MapSummary({ ...v2Selection, unitKey: undefined })}><V2MapStatus meta={v2Selection} /></span>
            : progressLabel}
        </div> : null}
        {error ? (
          <div className={styles.notice} role="alert">
            {error}
            <button
              className={styles.button}
              onClick={() => void refresh().catch((e) => setMessage(e.message))}
            >
              Reintentar
            </button>
            <button
              className={styles.button}
              onClick={() => navigate(ROOT_MAP_ROUTE)}
            >
              Ver mis rutas
            </button>
          </div>
        ) : null}
        {queue.state === "conflict" ? (
          <div className={styles.notice} role="alert">
            Hay otras posiciones guardadas. Tu borrador se conserva.
            <button
              className={styles.button}
              onClick={() => void resolveConflict(true)}
            >
              Aplicar mis posiciones
            </button>
            <button
              className={styles.button}
              onClick={() => void resolveConflict(false)}
            >
              Usar las guardadas
            </button>
          </div>
        ) : queue.state === "failed" ? (
          <div className={styles.notice} role="alert">
            No se confirmaron las posiciones.
            <button
              className={styles.button}
              onClick={() => {
                for (const [key, q] of queue.levels)
                  if (q.state === "failed") void queue.flush(key);
              }}
            >
              Reintentar guardado
            </button>
          </div>
        ) : null}
        {message ? (
          <div className={styles.notice} role="status">
            {message}
          </div>
        ) : null}
        <div className={styles.body}>
          {!level ? (
            loading && <div className={styles.empty}><h2>Cargando rutas…</h2></div>
          ) : !level.items.length ? (
            <div className={styles.empty}>
              <MedicalMapIcon iconKey="folder" size={56} />
              <h2>No hay rutas disponibles</h2>
            </div>
          ) : list ? (
            <div className={styles.catalog} key={key}
              ref={restoreScroll}
              onScroll={event => offsets.current.set(key, event.currentTarget.scrollTop)}>
              <div className={styles.collection}>
                {!term && featured && !v2Selection && !level.selectedLesson ? (
                  <div className={styles.feature}>
                    <div>
                      <strong>{active ? active.card.title : featured.title}</strong>
                      {active?.state ? <span>{active.state.completedActivities} de {active.state.plannedRequiredActivities} actividades obligatorias</span>
                        : featured.progress.percentage !== null ? <span>{featured.progress.percentage} % de avance</span> : null}
                      {active ? <Link prefetch={false} href={routeHref(active.card.slug, active.state?.nextActionContext?.unitKey ?? undefined, buildMapHref(level.route))}>
                        {next?.kind === "resume" ? "Retomar sesión" : actionLabel(next ?? null)} <ArrowRight aria-hidden size={18} />
                      </Link> : <button onClick={() => open(featured)}>Continuar <ArrowRight aria-hidden size={18} /></button>}
                    </div>
                    <MedicalMapIcon iconKey={featured.iconKey} size={88} />
                  </div>
                ) : null}
                {v2Selection?.path && !panel ? (
                  <div className={styles.routeStart}>
                    <Link href={routeHref(v2Selection.card.slug, undefined, buildMapHref(level.route))}>Ver ruta completa <ArrowRight size={16} aria-hidden /></Link>
                    <RouteAction path={v2Selection.path} state={v2Selection.state} returnTo={buildMapHref(level.route)} showReason={false} />
                  </div>
                ) : null}
                {searchable ? <label className={styles.search}>
                  <MagnifyingGlass size={20} aria-hidden />
                  <input type="search" aria-label="Buscar en la lista" placeholder={level.levelKey.startsWith("block:") ? "Buscar unidad" : items.every(item => item.kind === "node") ? "Buscar materia" : "Buscar en la lista"}
                    value={query} onChange={event => setQueries({ ...queries, [key]: event.target.value })} />
                </label> : null}
                {!matches.length ? <p role="status">Sin resultados. <button className={styles.button} onClick={() => setQueries({ ...queries, [key]: "" })}>Limpiar búsqueda</button></p> : null}
                <div className={styles.list}>
                  {matches.map((item) => (
                    <LearningMapItem
                      key={item.occurrenceId}
                      data={{
                        item,
                        iconColor: iconColors[item.occurrenceId],
                        selected: selected.includes(item.occurrenceId),
                        selecting,
                        organizing: false,
                        onOpen: open,
                        onAction: action,
                        onPrefetch: intention,
                      }}
                    />
                  ))}
                </div>
              </div>
            </div>
          ) : (
            <Canvas
              level={level}
              account={account}
              iconColors={iconColors}
              onOpen={open}
              onAction={action}
              onPrefetch={intention}
              onBack={backToParent}
              selecting={selecting}
              selected={selected}
              phase={phase}
              direction={direction}
            />
          )}
          {wide ? panel : null}
        </div>
        <span className={styles.hidden} aria-live="polite">
          {level
            ? `${level.containerSummary.title}, ${level.items.length} contenidos`
            : ""}
        </span>
      </div>
      {!wide && panel ? (
        <MapMobileSheet onClose={closePanel}>{panel}</MapMobileSheet>
      ) : null}
      {colorItem ? (
        <MapIconColorDialog
          item={colorItem}
          color={iconColors[colorItem.occurrenceId] ?? null}
          onChoose={(color) => saveIconColor(colorItem, color)}
          onClose={() => setColorItem(null)}
        />
      ) : null}
    </section>
  );
}
export function LearningMapWorkspace({
  account,
  client = guidedMapClient,
}: {
  account: string;
  client?: MapClient;
}) {
  return (
    <MapWorkspaceProvider key={account} account={account} client={client}>
      <ReactFlowProvider>
        <Workspace />
      </ReactFlowProvider>
    </MapWorkspaceProvider>
  );
}
