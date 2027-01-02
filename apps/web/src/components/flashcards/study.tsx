"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { ArrowLeft, ArrowRight, ArrowsClockwise, Check, CheckCircle, Plus, X } from "@phosphor-icons/react";
import { nextReview, type Recall, type StudyCard } from "@cediah/contracts";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import { changeFlashcard, readFlashcards } from "./client";
import { CardContent } from "./card-content";
import styles from "./flashcards.module.css";

type Card = { id?: string; front: string; back: string };

export function Face({ value, revealed, flip, busy }: { value: string; revealed: boolean; flip: () => void; busy?: boolean }) {
  return <button type="button" className={styles.face} onClick={event => { event.currentTarget.scrollTop = 0; flip(); }} disabled={busy}
    aria-label="Girar tarjeta" aria-describedby="flashcard-content" aria-pressed={revealed}>
    <span className={styles.side}>{revealed ? "Reverso" : "Anverso"}</span>
    <span key={String(revealed)} id="flashcard-content" aria-live="polite"><CardContent value={value} /></span>
    <ArrowsClockwise size={22} aria-hidden />
  </button>;
}

export function StudyDialog({ children, onExit }: { children: ReactNode; onExit: () => void }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => { ref.current?.showModal(); }, []);
  return <dialog ref={ref} aria-label="Estudio de flashcards" className={styles.study}
    onCancel={event => { event.preventDefault(); onExit(); }}>{children}</dialog>;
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
    <progress aria-label="Progreso" value={index + 1} max={cards.length} />
    <Face value={revealed ? card.back : card.front} revealed={revealed} flip={() => setRevealed(!revealed)} />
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

const reviewRatings = [
  ["again", "No lo recordé"], ["partial", "En parte"], ["hard", "Con esfuerzo"], ["remembered", "Lo recordé"],
] as const;
const practiceRatings = [["again", "Otra vez"], ["remembered", "La recordé"]] as const;

function interval(box: number, recall: Recall) {
  const { minutes } = nextReview(box, recall);
  if (minutes < 1440 && minutes >= 60) return `${minutes / 60} h`;
  return minutes < 1440 ? `${minutes} min` : minutes === 1440 ? "1 día" : `${minutes / 1440} días`;
}

export function ReviewSession({ queue: initial, onExit, onFinished, practice = false }: { practice?: boolean; onFinished?: () => void; queue: StudyCard[]; onExit: () => void }) {
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  const [queue, setQueue] = useState(initial);
  const [misses, setMisses] = useState<StudyCard[]>([]);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const card = queue[index];

  useEffect(() => { heading.current?.focus(); }, [index]);

  async function rate(recall: Recall) {
    if (!card || busy || !revealed) return;
    setBusy(true);
    setError("");
    try {
      if (!practice) await changeFlashcard({ action: "review", id: card.id, version: card.version, revision: card.revision, recall });
      setMisses(previous => {
        const others = previous.filter(item => item.id !== card.id);
        return recall === "again" ? [...others, card] : others;
      });
      if (index + 1 === queue.length && onFinished) return onFinished();
      setIndex(i => i + 1);
      setRevealed(false);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo registrar el repaso.");
    } finally { setBusy(false); }
  }

  return <StudyDialog onExit={() => { if (!busy) onExit(); }}><section className={styles.session}>
    <div className={styles.heading}>
      <button type="button" className={styles.icon} aria-label="Volver a Flashcards" onClick={onExit} disabled={busy}><ArrowLeft size={20} /></button>
      <h1 ref={heading} tabIndex={-1}>{card?.deck ?? "Sesión completada"}</h1>
    </div>
    {card ? <>
      <div className={styles.bar}><span>Tarjeta {index + 1} de {queue.length}</span>
        {practice && <span>Práctica libre</span>}</div>
      <progress aria-label="Progreso" value={index + 1} max={queue.length} />
      <Face key={index} value={revealed ? card.back : card.front} revealed={revealed} busy={busy} flip={() => setRevealed(!revealed)} />
      <div className={styles.ratings} data-review={!practice}>
        {revealed && (practice ? practiceRatings : reviewRatings).map(([recall, label]) =>
          <button key={recall} type="button" disabled={busy} onClick={() => rate(recall)}>
            {label}{!practice && <small>{interval(card.box, recall)}</small>}
          </button>)}
      </div>
      {practice && <div className={styles.controls}>
        <button className={styles.icon} disabled={!index} aria-label="Tarjeta anterior" onClick={() => { setIndex(index - 1); setRevealed(false); }}><ArrowLeft size={20} /></button>
        <button className={styles.icon} disabled={index === queue.length - 1} aria-label="Tarjeta siguiente" onClick={() => { setIndex(index + 1); setRevealed(false); }}><ArrowRight size={20} /></button>
      </div>}
      {error && <p role="alert">{error}</p>}
    </> : <div className={styles.empty}>
      <CheckCircle size={40} weight="duotone" aria-hidden />
      {!practice && <p>Recordaste {queue.length - misses.length} de {queue.length} tarjetas.</p>}
      {!practice && !!misses.length && <p>Las que marcaste «No lo recordé» vuelven en 10 minutos.</p>}
      {practice && !!misses.length && <button className={styles.primary} onClick={() => {
        setQueue(misses); setMisses([]); setIndex(0);
      }}>Repetir pendientes ({misses.length})</button>}
      <button type="button" className={practice && misses.length ? styles.link : styles.primary} onClick={onExit}>Ver mis mazos</button>
    </div>}
  </section></StudyDialog>;
}
