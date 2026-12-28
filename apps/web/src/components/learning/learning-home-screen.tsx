"use client";

import { MagnifyingGlass } from "@phosphor-icons/react";
import { useState } from "react";
import { normalizeSearchText } from "@/lib/content-search";
import { LearningPathCard } from "./learning-path-card";
import { isV2Card, type RouteCard, type V2State } from "./v2/model";
import styles from "./catalog.module.css";

export function LearningCatalog({ paths, unavailable, states = [] }: {
  paths: RouteCard[];
  unavailable: boolean;
  states?: V2State[];
}) {
  const [query, setQuery] = useState("");
  const term = normalizeSearchText(query.trim());
  const byEnrollment = new Map(states.map(state => [state.enrollmentId, state]));
  const matches = paths.filter(path => !term || normalizeSearchText(
    path.title + " " + (isV2Card(path) ? path.topicLabel : path.topic.title)
  ).includes(term));
  const resume = matches.find(path => isV2Card(path) && path.enrollmentId &&
    byEnrollment.get(path.enrollmentId)?.nextAction.kind === "resume");

  return <section className={styles.catalog} id="learning-main" aria-label="Aprendizaje guiado">
    <header>
      <h1>Mis rutas</h1>
      {paths.length > 4 && <label className={styles.search}>
        <MagnifyingGlass size={19} aria-hidden />
        <input type="search" aria-label="Buscar por ruta o tema" placeholder="Buscar por ruta o tema"
          value={query} onChange={event => setQuery(event.target.value)} />
      </label>}
    </header>
    {unavailable && <p role="alert">No pudimos cargar todas las rutas. <a href="/aprendizaje">Reintentar</a></p>}
    {!unavailable && !paths.length && <p role="status">Aún no hay rutas publicadas.</p>}
    {!!paths.length && !matches.length && <p role="status">Sin resultados. <button onClick={() => setQuery("")}>Limpiar búsqueda</button></p>}
    <ul>
      {(resume ? [resume, ...matches.filter(path => path !== resume)] : matches).map(path =>
        <li key={path.id}><LearningPathCard path={path}
          v2State={isV2Card(path) && path.enrollmentId ? byEnrollment.get(path.enrollmentId) : null} /></li>)}
    </ul>
  </section>;
}
