"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, Check, CheckCircle, Plus, X } from "@phosphor-icons/react";
import { nextReview, type Recall, type StudyCard } from "@cediah/contracts";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import { changeFlashcard, readFlashcards } from "./client";
import styles from "./flashcards.module.css";

type Card = { id?: string; front: string; back: string };

function Face({ card, revealed, children }: { card: Card; revealed: boolean; children: ReactNode }) {
  return <div className={styles.face}>
    <h3>{card.front}</h3>
    {revealed && <p aria-live="polite">{card.back}</p>}
    {children}
  </div>;
}

export function GuideCards({ cards, sourceId }: { cards: Card[]; sourceId?: string }) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [saved, setSaved] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    if (!sourceId) return;
    const controller = new AbortController();
    void readFlashcards(controller.signal, sourceId).then(data => {
      if (controller.signal.aborted) return;
      const ids = data.cards.flatMap(item => item.sourceCardId ? [item.sourceCardId] : []);
      setSaved(current => [...new Set([...current, ...ids])]);
    }).catch(() => {
      // A failed membership lookup must not prevent practice or an idempotent add.
    });
    return () => controller.abort();
  }, [sourceId]);

  const card = cards[index];
  if (!card) return <p>Este mazo no tiene tarjetas.</p>;
  const all = cards.every(item => item.id && saved.includes(item.id));

  async function save(cardId?: string) {
    if (!sourceId || busy) return;
    setBusy(true);
    setError("");
    try {
      await changeFlashcard({ action: "add", sourceId, cardId });
      setSaved(current => cardId ? [...current, cardId] : cards.flatMap(item => item.id ? [item.id] : []));
    } catch (e) {
      setError(e instanceof Error ? e.message : "No pudimos añadir las tarjetas.");
    } finally { setBusy(false); }
  }

  function go(position: number) {
    setRevealed(false);
    setIndex(position);
  }

  return <div className={styles.reader}>
    <div className={styles.bar}>
      <span aria-live="polite">Tarjeta {index + 1} de {cards.length}</span>
      {sourceId && cards.length > 1 && <button type="button" className={styles.link} disabled={busy || all} onClick={() => save()}>
        {all ? <><Check size={17} /> Mazo añadido</> : <><Plus size={17} /> Añadir todas</>}
      </button>}
    </div>
    <Face card={card} revealed={revealed}>
      <button type="button" className={revealed ? styles.link : styles.primary} aria-expanded={revealed}
        onClick={() => setRevealed(!revealed)}>{revealed ? "Ocultar respuesta" : "Mostrar respuesta"}</button>
    </Face>
    <div className={styles.controls}>
      <button type="button" className={styles.icon} disabled={!index} aria-label="Tarjeta anterior" onClick={() => go(index - 1)}><ArrowLeft size={20} /></button>
      {sourceId && card.id && <button type="button" className={styles.link} disabled={busy || saved.includes(card.id)} onClick={() => save(card.id)}>
        {saved.includes(card.id) ? <><CheckCircle size={19} weight="fill" /> Añadida</> : <><Plus size={18} /> Añadir a mis flashcards</>}
      </button>}
      <button type="button" className={styles.icon} disabled={index === cards.length - 1} aria-label="Tarjeta siguiente" onClick={() => go(index + 1)}><ArrowRight size={20} /></button>
    </div>
    {error && <p role="alert">{error}</p>}
  </div>;
}

export function GuideCardDialog({ title, cards, sourceId, onClose }: {
  title: string; cards: Card[]; sourceId?: string; onClose: () => void;
}) {
  const ref = useDialogFocus();
  return <div className="guide-study-modal-backdrop" onMouseDown={e => { if (e.target === e.currentTarget) onClose(); }}>
    <section ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label={`Flashcards de ${title}`}
      className="guide-study-modal" onKeyDown={e => { if (e.key === "Escape") onClose(); }}>
      <header className="guide-study-modal-heading">
        <h2>{title}</h2>
        <button aria-label="Cerrar flashcards" type="button" onClick={onClose}><X size={20} /></button>
      </header>
      <GuideCards cards={cards} sourceId={sourceId} />
    </section>
  </div>;
}

function interval(box: number, recall: Recall) {
  const { minutes } = nextReview(box, recall);
  return minutes < 1440 ? `${minutes} min` : minutes === 1440 ? "1 día" : `${minutes / 1440} días`;
}

export function ReviewSession({ queue, onExit, onFinished }: { onFinished?: () => void; queue: StudyCard[]; onExit: () => void }) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [misses, setMisses] = useState(0);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const card = queue[index];

  useEffect(() => { heading.current?.focus(); }, [index]);

  async function rate(recall: Recall) {
    if (!card || busy || !revealed) return;
    setBusy(true);
    setError("");
    try {
      await changeFlashcard({ action: "review", id: card.id, version: card.version, revision: card.revision, recall });
      if (recall === "again") setMisses(n => n + 1);
      if (index + 1 === queue.length && onFinished) return onFinished();
      setIndex(i => i + 1);
      setRevealed(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo registrar el repaso.");
    } finally { setBusy(false); }
  }

  return <section className={styles.session}>
    <div className={styles.heading}>
      <button type="button" className={styles.icon} aria-label="Volver a Flashcards" onClick={onExit} disabled={busy}><ArrowLeft size={20} /></button>
      <h1 ref={heading} tabIndex={-1}>{card?.deck ?? "Sesión completada"}</h1>
    </div>
    {card ? <>
      <div className={styles.bar}><span>Tarjeta {index + 1} de {queue.length}</span>
        <span>{card.box ? `Caja ${card.box} de 5` : "Nueva"}</span></div>
      <Face card={card} revealed={revealed}>
        {revealed ? <div className={styles.ratings}>
          <button type="button" disabled={busy} onClick={() => rate("again")}>Otra vez <small>{interval(card.box, "again")}</small></button>
          <button type="button" disabled={busy} onClick={() => rate("remembered")}>La recordé <small>{interval(card.box, "remembered")}</small></button>
        </div> : <button type="button" className={styles.primary} onClick={() => setRevealed(true)}>Mostrar respuesta</button>}
      </Face>
      {error && <p role="alert">{error}</p>}
    </> : <div className={styles.empty}>
      <CheckCircle size={40} weight="duotone" aria-hidden />
      <p>Recordaste {queue.length - misses} de {queue.length} tarjetas.</p>
      {!!misses && <p>Las que marcaste «Otra vez» vuelven en 10 minutos.</p>}
      <button type="button" className={styles.primary} onClick={onExit}>Ver mis mazos</button>
    </div>}
  </section>;
}
