import Link from "next/link";
import { publishedContentHref } from "@/lib/content-navigation";
import type { V2State, V2Path } from "./model";
import { RouteAction } from "./route-action";
import styles from "./concept-summary.module.css";

const labels = { unrated: "Sin evaluar", priority: "Prioridad alta", review: "Necesita repaso", developing: "En consolidación", mastered: "Dominado" };

export function ConceptSummary({ state, path, compact = false, objectiveKey }: {
  state: V2State; path?: V2Path; compact?: boolean; objectiveKey?: string;
}) {
  const reports = state.concepts?.filter(item => !objectiveKey || item.objectiveKeys.includes(objectiveKey));
  if (!reports?.length || state.availability === "maintenance") return null;
  const first = reports[0]!;
  const weak = first.level === "priority" || first.level === "review";
  if (!objectiveKey && !state.completedAt && (first.level === "unrated" || (compact && !weak))) return null;
  const title = objectiveKey ? "Balance del objetivo" : state.completedAt ? "Balance de la ruta" : weak ? "Para reforzar" : "Tu aprendizaje";
  function report(item: typeof first, index: number) {
    const resource = item.resource;
    const practice = (item.level === "priority" || item.level === "review") &&
      state.motivation?.practiceOffers.find(offer => offer.key === item.practiceKey &&
        offer.key !== state.nextAction.key && offer.available && offer.reason === "correct_error");
    return <li key={index}>
      <div><strong>{item.title}</strong><span data-level={item.level}>{labels[item.level]}</span></div>
      {item.suggestion && <p>{item.suggestion}</p>}
      {item.recurring && !item.suggestion && <p>Has tenido dificultades varias veces con este concepto.</p>}
      {resource ? <Link href={publishedContentHref(resource) + (resource.anchor ? "#" + encodeURIComponent(resource.anchor) : "")} prefetch={false}>
        {resource.kind === "guide" ? "Leer" : resource.kind === "flashcards" ? "Repasar" : "Practicar"} {resource.heading || resource.title}</Link> :
        path && practice && state.nextAction.kind !== "resume" ? <RouteAction path={path} state={state} target={{ kind: "activity", key: practice.key }} label="Practicar de nuevo" appearance="secondary" showReason={false} /> : null}
    </li>;
  }
  const breakdown = <><ul>{reports.slice(1).map(report)}</ul>
    <p>El progreso cuenta actividades. Para valorar cada tema hacen falta varias respuestas sin ayuda, preguntas distintas y práctica de aplicación.</p></>;
  return <section className={styles.summary} aria-label={title}>
    {compact ? <details><summary>{title} · {first.title}</summary><ul>{report(first, 0)}</ul>{breakdown}</details> : <>
      <h2>{title}</h2><ul>{report(first, 0)}</ul>
      <details open={!!state.completedAt}><summary>{reports.length > 1 ? "Ver todos los temas" : "Cómo se evalúa"}</summary>{breakdown}</details>
    </>}
  </section>;
}
