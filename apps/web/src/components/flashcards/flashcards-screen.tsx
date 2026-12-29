"use client";

import dynamic from "next/dynamic";
import { ReviewLauncher } from "../learning/review-launcher";
import { createV2Reader } from "../learning/v2/client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, CardsThree, CaretRight, CheckCircle, MagnifyingGlass, PencilSimple, Plus, Trash } from "@phosphor-icons/react";
import type { FlashcardCollection, StudyCard } from "@cediah/contracts";
import { normalizeSearchText } from "@/lib/content-search";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import { changeFlashcard, readFlashcards } from "./client";
import { GuideCardDialog, ReviewSession } from "./study";
import styles from "./flashcards.module.css";

const RouteReviews = dynamic(() => import("./route-reviews"), { loading: () => <p role="status">Preparando repaso…</p> });

function deckKey(card: StudyCard) {
  return card.sourceId ?? "personal:" + card.deck;
}

function CardEditor({ card, decks, onDone }: { card?: StudyCard; decks: string[]; onDone: (saved: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = useRef<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const [deck, front, back] = ["deck", "front", "back"].map(name => String(fields.get(name)).trim());
    if (!deck || !front || !back) return setError("Completa el mazo, el frente y el reverso.");
    setBusy(true);
    try {
      id.current ??= crypto.randomUUID();
      await changeFlashcard(card ? { action: "edit", id: card.id, version: card.version, deck, front, back }
        : { action: "create", id: id.current, deck, front, back });
      onDone(true);
    } catch (e) {
      setError(e instanceof Error ? e.message : "No se pudo guardar la tarjeta.");
      setBusy(false);
    }
  }

  return <form className={styles.editor} onSubmit={save}>
    <div className={styles.heading}>
      <button type="button" className={styles.icon} disabled={busy} aria-label="Volver a Flashcards" onClick={() => onDone(false)}><ArrowLeft size={20} /></button>
      <h1>{card ? "Editar tarjeta" : "Nueva tarjeta"}</h1>
    </div>
    <fieldset disabled={busy}>
      <label>Mazo<input name="deck" list="personal-decks" maxLength={100} required defaultValue={card?.deck ?? decks[0] ?? "Mis tarjetas"} /></label>
      <datalist id="personal-decks">{decks.map(deck => <option key={deck} value={deck} />)}</datalist>
      <label>Frente<textarea name="front" rows={3} maxLength={2000} placeholder="Escribe una pregunta" required defaultValue={card?.front} /></label>
      <label>Reverso<textarea name="back" rows={4} maxLength={4000} placeholder="Escribe la respuesta" required defaultValue={card?.back} /></label>
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}>
        <button className={styles.link} type="button" onClick={() => onDone(false)}>Cancelar</button>
        <button className={styles.primary} type="submit">{busy ? "Guardando…" : "Guardar tarjeta"}</button>
      </div>
    </fieldset>
  </form>;
}

export function FlashcardsScreen({ guided, userId }: { guided: boolean; userId: string }) {
  const [collection, setCollection] = useState<FlashcardCollection | null>(null);
  const [reload, setReload] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [open, setOpen] = useState("");
  const [editing, setEditing] = useState<StudyCard | "new" | null>(null);
  const [classic, setClassic] = useState(0);
  const [routes, setRoutes] = useState<{ enrollmentId: string; count: number }[]>([]);
  const [checkingRoutes, setCheckingRoutes] = useState(guided);
  const [routeError, setRouteError] = useState(false);
  const [global, setGlobal] = useState(false);
  const [session, setSession] = useState<StudyCard[] | null>(null);
  const [preview, setPreview] = useState<StudyCard[] | null>(null);

  useBodyScrollLock(preview !== null);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const data = await readFlashcards(controller.signal);
        if (controller.signal.aborted) return;
        setCollection(data);
        setError("");
        const next = data.cards.find(card => card.dueAt > data.now);
        if (next) timer = setTimeout(load, Math.max(1000, Date.parse(next.dueAt) - Date.parse(data.now) + 100));
      } catch {
        if (!controller.signal.aborted) setError("No pudimos cargar tus tarjetas.");
      }
    }
    if (guided) void createV2Reader().reviews(controller.signal).then(data => {
      if (!controller.signal.aborted) { setClassic(data.classicCards ?? 0); setRoutes(data.routes); setRouteError(false); }
    }).catch(() => { if (!controller.signal.aborted) setRouteError(true); }).finally(() => { if (!controller.signal.aborted) setCheckingRoutes(false); });
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [guided, reload]);

  function refresh() {
    setCheckingRoutes(guided);
    setClassic(0);
    setRoutes([]);
    setCollection(null);
    setError("");
    setReload(value => value + 1);
  }

  async function remove(card: StudyCard) {
    if (busy || !window.confirm("¿Retirar esta tarjeta de tu colección? Se perderá su historial de repaso.")) return;
    setBusy(true);
    try {
      await changeFlashcard({ action: "remove", id: card.id, version: card.version });
      refresh();
    } catch (e) { setError(e instanceof Error ? e.message : "No pudimos retirar la tarjeta."); }
    finally { setBusy(false); }
  }

  const cards = collection?.cards ?? [];
  const due = cards.filter(card => card.dueAt <= collection!.now);
  const upcoming = cards[due.length];
  const fresh = due.filter(card => !card.box).length;
  const decks = new Map<string, StudyCard[]>();
  const term = normalizeSearchText(query.trim());
  for (const card of cards) {
    if (term && !normalizeSearchText([card.deck, card.front, card.back].join(" ")).includes(term)) continue;
    const key = deckKey(card);
    if (!decks.has(key)) decks.set(key, []);
    decks.get(key)!.push(card);
  }
  if (editing) return <CardEditor card={editing === "new" ? undefined : editing}
    decks={[...new Set(cards.flatMap(card => card.sourceId ? [] : [card.deck]))]}
    onDone={saved => { setEditing(null); if (saved) { setQuery(""); refresh(); } }} />;
  const routeCount = classic + routes.reduce((sum, route) => sum + route.count, 0);
  const total = due.length + routeCount;
  function exit() { setSession(null); setGlobal(false); refresh(); }
  if (session) return <ReviewSession queue={session} onExit={exit}
    onFinished={global && routeCount ? () => setSession(null) : undefined} />;
  if (global && routes.length) return <RouteReviews routes={routes} onExit={exit} onFinished={classic ? () => setRoutes([]) : undefined} />;
  if (global && classic) return <ReviewLauncher key={classic} minutes={10} cardsOnly userId={userId}
    onExit={exit} onFinished={count => { if (count >= classic) exit(); else setClassic(classic - count); }} />;

  return <section className={styles.library}>
    <div className={styles.heading}>
      <h1>Flashcards</h1>
      <button className={styles.primary} onClick={() => setEditing("new")}><Plus size={18} /> Nueva tarjeta</button>
    </div>
    {error ? <p role="alert">{error} <button className={styles.link} onClick={refresh}>Reintentar</button></p> :
      (!collection || checkingRoutes) && <p role="status">Cargando tarjetas…</p>}
    {routeError && <p role="status">No se cargaron los repasos de rutas. <button className={styles.link} onClick={refresh}>Reintentar</button></p>}
    {collection && !checkingRoutes && (cards.length || routeCount ? <>
      <div className={styles.today}>
        <div>
          <h2>{total ? `${total} ${total === 1 ? "repaso pendiente" : "repasos pendientes"}` : routeError ? "Mazos al día" : "Estás al día"}</h2>
          {routeCount ? <p>{due.length} de mazos · {routeCount} de rutas</p> : due.length ? <p>{fresh} {fresh === 1 ? "nueva" : "nuevas"} · {due.length - fresh} para repasar</p> :
            upcoming && <p>Próximo repaso el {new Date(upcoming.dueAt).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" })}</p>}
        </div>
        {total ? <button className={styles.primary} onClick={() => { setGlobal(true); if (due.length) setSession(due); }}>Estudiar ahora <ArrowRight size={18} /></button>
          : <CheckCircle size={36} weight="duotone" aria-hidden />}
      </div>
      {cards.length > 0 && <>
      <div className={styles.bar}>
        <h2>Mis mazos</h2>
        <label className={styles.search}><MagnifyingGlass size={18} aria-hidden />
          <input type="search" placeholder="Buscar mazos o tarjetas" aria-label="Buscar mazos o tarjetas" value={query} onChange={e => setQuery(e.target.value)} />
        </label>
      </div>
      {!decks.size && <p role="status">Sin resultados. <button className={styles.link} onClick={() => setQuery("")}>Limpiar búsqueda</button></p>}
      <div className={styles.decks}>
        {[...decks].map(([key, items]) => {
          const first = items[0]!;
          const pending = items.filter(card => card.dueAt <= collection.now);
          const expanded = open === key;
          return <div key={key}>
            <div className={styles.deck}>
              <button className={styles.toggle} aria-expanded={expanded} onClick={() => setOpen(expanded ? "" : key)}>
                <CardsThree size={24} weight="duotone" aria-hidden />
                <span>{first.deck}<small>{first.sourceId ? "Koraz" : "Personal"} · {items.length} {items.length === 1 ? "tarjeta" : "tarjetas"}</small></span>
                <CaretRight aria-hidden size={15} />
              </button>
              {pending.length ? <button className={styles.link} onClick={() => setSession(pending)}>Estudiar ({pending.length})</button> :
                <button className={styles.link} onClick={() => setPreview(items)}>Practicar</button>}
            </div>
            {expanded && <div className={styles.rows}>
              {items.map((card, index) => <div className={styles.row} key={card.id}>
                <button className={styles.prompt} onClick={() => setPreview([card, ...items.slice(index + 1), ...items.slice(0, index)])}>
                  {card.front}<small>{card.box ? "Caja " + card.box : "Nueva"} · {card.dueAt <= collection.now ? "Disponible ahora" : new Date(card.dueAt).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" })}</small>
                </button>
                {!card.sourceId && <button className={styles.icon} aria-label="Editar tarjeta" onClick={() => setEditing(card)}><PencilSimple size={18} /></button>}
                <button className={styles.icon} disabled={busy} aria-label="Retirar tarjeta" onClick={() => remove(card)}><Trash size={18} /></button>
              </div>)}
            </div>}
          </div>;
        })}
      </div>
      </>}
    </> : <div className={styles.empty}>
      <CardsThree size={54} weight="duotone" aria-hidden />
      <h2>Tu colección está vacía</h2>
      <p>Crea una tarjeta o añade las que encuentres en las guías.</p>
    </div>)}
    <div className={styles.links}>
      <Link className={styles.link} href="/asignaturas?tipo=flashcards">Explorar flashcards <ArrowRight size={16} /></Link>
      {guided && <Link className={styles.link} href="/aprendizaje/repaso" prefetch={false}>Repaso de rutas <ArrowRight size={16} /></Link>}
    </div>
    {preview && <GuideCardDialog cards={preview} title={preview[0]!.deck} onClose={() => setPreview(null)} />}
  </section>;
}
