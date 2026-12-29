import Link from "next/link";
import { publishedContentHref } from "@/lib/content-navigation";
import type { V2State, V2Path } from "./model";
import { RouteAction } from "./route-action";
import styles from "./concept-summary.module.css";

const labels = { unrated: "Sin evaluar", priority: "Prioridad alta", review: "Necesita repaso", developing: "En consolidación", mastered: "Dominado" };

export function ConceptSummary({ state, path }: { state: V2State; path: V2Path }) {
  const reports = state.concepts?.filter(item => item.level === "priority" || item.level === "review");
  if (!reports?.length || state.availability === "maintenance") return null;
  function report(item: NonNullable<V2State["concepts"]>[number], index: number) {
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
  return <section className={styles.summary} aria-label="Para reforzar">
    <h3>Para reforzar</h3>
    <ul>{reports.map(report)}</ul>
  </section>;
}
