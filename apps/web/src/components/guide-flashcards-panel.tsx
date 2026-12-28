"use client";

import { CardsThree, CaretDown, CaretUp, Plus, Trash, UploadSimple } from "@phosphor-icons/react";
import { ensureFlashcardIdentity, type ContentDraft } from "@cediah/contracts";
import { useRef, useState } from "react";
import { parseFlashcards } from "@/lib/flashcard-import";
import styles from "./quiz-import-dropzone.module.css";

type Cards = NonNullable<Extract<ContentDraft, { kind: "guide" }>["content"]["cards"]>;

export function GuideFlashcardsPanel({ cards, disabled, onChange }: {
  cards: Cards; disabled: boolean; onChange: (cards: Cards) => void;
}) {
  const [collapsed, setCollapsed] = useState(true);
  const [reading, setReading] = useState(false);
  const [error, setError] = useState("");
  const input = useRef<HTMLInputElement>(null);
  const full = cards.length >= 500;
  const locked = disabled || reading;

  async function load(file?: File) {
    if (!file || locked || full) return;
    setError("");
    if (!/\.json$/i.test(file.name) || file.size > 1_000_000) {
      setError("Selecciona un archivo .json de hasta 1 MB.");
      return;
    }
    setReading(true);
    try {
      const imported = parseFlashcards(await file.text(), cards);
      if (input.current && !input.current.disabled) onChange([...cards, ...imported]);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos leer el archivo.");
    } finally { setReading(false); }
  }
  return <section className={`guide-companion-panel${collapsed ? " is-collapsed" : ""}`}>
    <header>
      <button aria-expanded={!collapsed} type="button" onClick={() => setCollapsed(!collapsed)}>
        <span><CardsThree size={19} /> Flashcards <small className="guide-count guide-count-flashcards">{cards.length}</small></span>
        {collapsed ? <CaretDown size={16} /> : <CaretUp size={16} />}
      </button>
    </header>
    {!collapsed && <div className="guide-companion-body">
      <div className={styles.dropzone} aria-disabled={locked || full}
        onDragOver={event => event.preventDefault()}
        onDrop={event => { event.preventDefault(); void load(event.dataTransfer.files[0]); }}>
        <UploadSimple size={18} aria-hidden />
        <div className={styles.copy}><strong>{reading ? "Leyendo…" : "Importar JSON"}</strong><span>{500 - cards.length} libres</span></div>
        <button className={styles.selectButton} type="button" disabled={locked || full} onClick={() => input.current?.click()}>Seleccionar</button>
        <input ref={input} type="file" accept=".json,application/json" hidden disabled={disabled || full}
          aria-label="Seleccionar archivo JSON con flashcards" onChange={event => {
            void load(event.currentTarget.files?.[0]);
            event.currentTarget.value = "";
          }} />
      </div>
      {error && <div role="alert" className={styles.statusError}>{error}</div>}
      {cards.map((card, i) => <div className="guide-card-editor" key={card.id ?? i}>
        <header><strong>Tarjeta {i + 1}</strong>
          <button type="button" aria-label={`Eliminar tarjeta ${i + 1}`} disabled={locked}
            onClick={() => onChange(cards.filter((_, index) => index !== i))}><Trash size={16} /></button></header>
        {(["front", "back"] as const).map(side => <label key={side}>
          {side === "front" ? "Frente" : "Reverso"}
          <textarea rows={2} disabled={locked} maxLength={side === "front" ? 2000 : 4000}
            value={card[side]} onChange={event => onChange(cards.map((entry, index) =>
              i === index ? { ...card, [side]: event.target.value } : entry))} />
        </label>)}
      </div>)}
      <button className="guide-panel-add" type="button" disabled={locked || full}
        onClick={() => onChange([...cards, ensureFlashcardIdentity({ front: "", back: "" }, () => crypto.randomUUID()).value])}>
        <Plus size={15} /> Añadir tarjeta
      </button>
    </div>}
  </section>;
}
