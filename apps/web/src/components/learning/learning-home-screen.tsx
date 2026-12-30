"use client";

import { BookOpen, CaretRight, MagnifyingGlass } from "@phosphor-icons/react";
import { useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { normalizeSearchText } from "@/lib/content-search";
import { LearningPathCard } from "./learning-path-card";
import { isV2Card, stateMatches, type RouteCard, type V2State } from "./v2/model";
import styles from "./catalog.module.css";

const views = { catalogo: "Catálogo", iniciadas: "En curso", pendientes: "Pendientes", completadas: "Completadas" };

export function LearningCatalog({ paths, unavailable, states = [] }: {
  paths: RouteCard[];
  unavailable: boolean;
  states?: V2State[];
}) {
  const params = useSearchParams();
  const [query, setQuery] = useState("");
  const term = normalizeSearchText(query.trim());
  const requested = params?.get("vista") ?? "";
  const view = Object.hasOwn(views, requested) ? requested : "catalogo";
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
      return { path, state, status, location, search, subject: location?.subjectId ?? "otras" };
    }).sort((a,b) => (a.location?.subjectOrder ?? Infinity) - (b.location?.subjectOrder ?? Infinity)
      || (a.location?.subject ?? "").localeCompare(b.location?.subject ?? "", "es")
      || (a.location?.topicOrder ?? 0) - (b.location?.topicOrder ?? 0)
      || (a.location?.topic ?? "").localeCompare(b.location?.topic ?? "", "es")
      || (a.location?.position ?? 0) - (b.location?.position ?? 0)
      || a.path.title.localeCompare(b.path.title, "es"));
  }, [paths, states]);
  const catalog = view === "catalogo" && !term;
  const selected = rows.filter(row => term ? row.search.includes(term) : !catalog ? row.status === view :
    (!subjectId || row.subject === subjectId) && (!topicId || row.location?.topicId === topicId));
  const subjects = catalog && !subjectId && rows.some(row => row.location?.subjectId);
  const topics = catalog && subjectId && !topicId;
  const groups = new Map<string, { title: string; count: number }>();
  if (subjects || topics) for (const row of selected) {
    const id = subjects ? row.subject : row.location?.topicId;
    if (!id) continue;
    const title = subjects ? row.location?.subject ?? "Sin materia" : row.location!.topic;
    const group = groups.get(id) ?? { title, count: 0 };
    group.count++;
    groups.set(id, group);
  }
  const first = selected[0]?.location;
  const resume = catalog && !subjectId && (rows.find(row => row.state?.nextAction.kind === "resume") ?? rows.find(row => row.status === "iniciadas"));
  function choose(search = "") {
    setQuery("");
    window.history.pushState(null, "", window.location.pathname + search);
  }
  function card(row: typeof rows[number]) {
    const origin = term ? "" : !catalog ? "?vista=" + view : subjectId && topicId ? "?materia=" + subjectId + "&tema=" + topicId : "";
    return <LearningPathCard path={row.path} v2State={row.state} origin={origin ? "/aprendizaje" + origin : undefined} />;
  }

  return <section className={styles.catalog} id="learning-main" aria-label="Aprendizaje guiado">
    <header>
      <h1>Mis rutas</h1>
      {!!paths.length && <label className={styles.search}>
        <MagnifyingGlass size={19} aria-hidden />
        <input type="search" aria-label="Buscar por ruta o tema" placeholder="Buscar materia, tema o ruta"
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>}
    </header>
    {unavailable && <p role="alert">No pudimos cargar todas las rutas. <a href="/aprendizaje">Reintentar</a></p>}
    {!unavailable && !paths.length && <p role="status">Aún no hay rutas publicadas.</p>}
    {!!paths.length && <nav className={styles.views} aria-label="Mostrar rutas">
      {Object.entries(views).map(([key, label]) => <button key={key} aria-pressed={!term && view === key}
        onClick={() => choose(key === "catalogo" ? "" : "?vista=" + key)}>{label}</button>)}
    </nav>}
    {resume && <div className={styles.resume}><h2>Continúa estudiando</h2>{card(resume)}</div>}
    {subjects && <h2>Materias</h2>}
    {catalog && subjectId && <nav className={styles.trail} aria-label="Ubicación">
      <button onClick={() => choose()}>Materias</button><CaretRight aria-hidden />
      {topicId && <><button onClick={() => choose("?materia=" + subjectId)}>{first?.subject}</button><CaretRight aria-hidden /></>}
      <h2>{topicId ? first?.topic : first?.subject}</h2>
    </nav>}
    {!!paths.length && !selected.length && <p role="status">{term ? "Sin resultados." : "No hay rutas en esta sección."} <button onClick={() => choose()}>{term ? "Limpiar búsqueda" : "Ver catálogo"}</button></p>}
    {groups.size ? <ul className={styles.groups}>
      {[...groups].map(([id, group]) => <li key={id}><button onClick={() => choose(subjects ? "?materia=" + id : "?materia=" + subjectId + "&tema=" + id)}>
        {subjects && <BookOpen size={24} weight="duotone" aria-hidden />}
        <strong>{group.title}</strong><span>{group.count} {group.count === 1 ? "ruta" : "rutas"}</span><CaretRight aria-hidden />
      </button></li>)}
    </ul> : <ul>{selected.filter(row => row !== resume).map(row => <li key={row.path.id}>{card(row)}</li>)}</ul>}
  </section>;
}
