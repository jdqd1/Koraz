"use client";

import { useId, useState, type ReactNode } from "react";
import type { V2PublicActivity } from "@cediah/contracts";
import styles from "./visual.module.css";
import { AnswerSelect } from "./answer-select";
import ui from "../../activities/activity-ui.module.css";

type Activity = Extract<V2PublicActivity, { kind: "match" }>;
export function completePairs(activity: Activity, pairs: Record<string, string>) {
  const values = activity.payload.prompts.map(prompt => pairs[prompt.key]);
  return values.length > 0 && values.every(value => activity.payload.choices.some(choice => choice.key === value))
    && (activity.payload.allowReuse || new Set(values).size === values.length);
}

/** Selections supply the same relations for keyboard, pointer and touch users. */
export function MatchRenderer({ activity, disabled, tools, onSubmit }: { activity: Activity; disabled: boolean; tools?: ReactNode; onSubmit: (pairs: Record<string, string>) => void }) {
  const extra = activity.payload.choices.length > activity.payload.prompts.length;
  const choices = extra ? [...activity.payload.choices].sort((a,b)=>a.text.localeCompare(b.text,"es")) : activity.payload.choices;
  const [pairs, setPairs] = useState<Record<string, string>>({});
  const id = useId();
  const presentation = activity.payload.presentation;
  const selected = Object.values(pairs).filter(Boolean);
  const duplicate = !activity.payload.allowReuse && new Set(selected).size !== selected.length;
  function picker(key: string, index: number) {
    return <AnswerSelect id={`${id}-${index}`} value={pairs[key] ?? ""} choices={choices}
      placeholder="Elige una opción" onChange={value => setPairs(current => ({ ...current, [key]: value }))} />;
  }
  function row(prompt: Activity["payload"]["prompts"][number], index: number) {
    return <label className={styles.relation} htmlFor={`${id}-${index}`}><span>{prompt.text}</span><span aria-hidden="true">→</span>{picker(prompt.key, index)}</label>;
  }
  return <form className={styles.form} onSubmit={event => { event.preventDefault(); if (!disabled && completePairs(activity, pairs)) onSubmit({ ...pairs }); }}>
    <fieldset disabled={disabled}><legend className="sr-only">{presentation === "comparison_table" ? "Completa la tabla de comparación" : presentation === "causal_map" ? "Completa las relaciones del mapa" : "Relaciona cada elemento"}</legend>
      <p className={styles.instruction}>{activity.payload.allowReuse ? "Puedes repetir una opción." : extra ? "Elige una opción distinta por fila. Sobran opciones." : "Usa cada opción una vez."}</p>
      {presentation === "comparison_table" ? <div className={styles.tableRegion} role="region" aria-label="Tabla de relaciones" tabIndex={0}><table><thead><tr><th scope="col">Elemento</th><th scope="col">Relación</th></tr></thead><tbody>{activity.payload.prompts.map((prompt, index) => <tr key={prompt.key}><th scope="row"><label htmlFor={`${id}-${index}`}>{prompt.text}</label></th><td>{picker(prompt.key, index)}</td></tr>)}</tbody></table></div>
        : <div className={presentation === "causal_map" ? styles.map : styles.pairs}>{activity.payload.prompts.map((prompt, index) => <div key={prompt.key}>{row(prompt, index)}</div>)}</div>}
    </fieldset><p role="status" className={duplicate ? styles.warning : "sr-only"}>{selected.length} de {activity.payload.prompts.length} respuestas{duplicate ? ". Elige una opción distinta en cada fila." : ""}</p>
    {tools}<div className={ui.action}><button type="submit" className="learning-primary-button" disabled={disabled || !completePairs(activity, pairs)}>Enviar respuesta</button></div>
  </form>;
}
