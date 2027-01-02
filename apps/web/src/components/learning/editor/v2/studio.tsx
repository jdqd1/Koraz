"use client";

import { useState } from "react";
import type { RoutePackage } from "@cediah/contracts";
import type { FormPropsV2 } from "./sources-fields";
import styles from "../route-editor.module.css";
import ui from "./studio.module.css";

export function RouteCards({draft,disabled,onChange}:FormPropsV2) {
  const pkg=draft.package;
  const [selected,setSelected]=useState("");
  const unit=pkg.units.find(item=>item.key===selected) ?? pkg.units[0];
  if (!unit) return null;
  return <section className={styles.card}>
    <h3>Flashcards</h3>
    {pkg.units.length>1 && <label className={styles.field}>Unidad
      <select value={unit.key} onChange={event=>setSelected(event.target.value)}>
        {pkg.units.map(item=><option key={item.key} value={item.key}>{item.title}</option>)}
      </select>
    </label>}
    <UnitCards key={unit.key} unit={unit} disabled={disabled}
      update={flashcards=>onChange({...draft,package:{...pkg,units:pkg.units.map(item=>item===unit?{...unit,flashcards}:item)}})}/>
  </section>;
}

type Unit = RoutePackage["units"][number];
function UnitCards({ unit, disabled, update }: { unit: Unit; disabled: boolean; update: (cards: Unit["flashcards"]) => void }) {
  const cards = unit.flashcards ?? [];
  function move(index: number, offset: number) {
    const next = [...cards];
    next.splice(index + offset, 0, ...next.splice(index, 1));
    update(next);
  }
  return <fieldset className={styles.fieldset} disabled={disabled}>

    {cards.map((card, i) => <div key={card.id} className={ui.cardFields}>
      {(["front", "back"] as const).map(side => <label key={side}>{side === "front" ? "Pregunta" : "Respuesta"}
        <span aria-hidden="true"> *</span><textarea value={card[side]} required maxLength={side === "front" ? 2000 : 4000}
          onChange={event => update(cards.map(item => item === card ? { ...item, [side]: event.target.value } : item))} />
      </label>)}
      <div>
        <button className={styles.textButton} type="button" disabled={!i} onClick={() => move(i,-1)}>Subir</button>
        <button className={styles.textButton} type="button" disabled={i === cards.length - 1} onClick={() => move(i,1)}>Bajar</button>
        <button className={styles.textButton} type="button" onClick={() => update(cards.filter(item => item !== card))}>Quitar</button>
      </div>
    </div>)}
    <button type="button" className={styles.textButton} disabled={cards.length >= 200}
      onClick={() => update([...cards, { id: crypto.randomUUID(), front: "", back: "" }])}>Añadir flashcard</button>
  </fieldset>;
}
