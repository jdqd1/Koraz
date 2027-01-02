"use client";

import { ReviewLauncher } from "../learning/review-launcher";
import { createV2Reader } from "../learning/v2/client";
import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { ArrowLeft, ArrowRight, Compass, GearSix, StackPlus, Book, CardsThree, CheckCircle, DotsThree, DotsThreeVertical, Play, FolderSimple, ListBullets, MagnifyingGlass, PencilSimple, Plus, SquaresFour, Stack, Trash } from "@phosphor-icons/react";
import type { FlashcardCollection, StudyCard } from "@cediah/contracts";
import { normalizeSearchText } from "@/lib/content-search";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import { changeFlashcard, importSelection, readFlashcards, readSelection } from "./client";
import dynamic from "next/dynamic";
import { CardContent, cardText } from "./card-content";
import { StudyDialog, ReviewSession } from "./study";
import styles from "./flashcards.module.css";


const CardField = dynamic(() => import("./card-field"), { ssr: false });

function deckKey(card: StudyCard) {
  return card.enrollmentId ? card.enrollmentId + ":" + card.unitKey : card.sourceId ?? "personal:" + card.deck;
}

type DeckDialog = { kind: "create" } | { kind: "rename" | "delete" | "transfer" | "merge"; deck: string; count: number } | { kind: "move"; card: StudyCard };

function DeckForm({ action, names, close }: {
  action: DeckDialog; names: string[]; close: (created?: string) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const bulk = action.kind === "transfer" || action.kind === "merge";
  const title = { transfer: "Mover tarjetas", merge: "Unir mazos", create: "Nuevo mazo", rename: "Editar nombre", delete: "Eliminar mazo", move: "Mover tarjeta" }[action.kind];
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const name = String(new FormData(event.currentTarget).get("name") ?? "").trim();
    if (action.kind !== "delete" && !name) return setError("Escribe el nombre del mazo.");
    if (action.kind === "move" && action.card.deck === name) return setError("Elige un mazo diferente.");
    if (action.kind === "rename" && action.deck === name) return close();
    if ((action.kind === "create" || action.kind === "rename") && names.includes(name)) return setError("Ya tienes un mazo con ese nombre.");
    setBusy(true);
    try {
      if (bulk) {
        await changeFlashcard({ action: "transferDeck", deck: action.deck, name, merge: action.kind === "merge", count: action.count });
      } else if (action.kind === "move") {
        const { id, version, front, back } = action.card;
        await changeFlashcard({ action: "edit", id, version, front, back, deck: name });
      } else if (action.kind === "delete") {
        await changeFlashcard({ action: "deleteDeck", deck: action.deck, count: action.count });
      } else if (action.kind === "rename") {
        await changeFlashcard({ action: "renameDeck", deck: action.deck, name });
      } else {
        await changeFlashcard({ action: "createDeck", deck: name });
      }
      close(action.kind === "merge" || action.kind === "create" || action.kind === "rename" ? name : "");
    } catch {
      setError("No se pudo guardar. Comprueba el nombre o actualiza la colección.");
      setBusy(false);
    }
  }
  return <dialog className={styles.modal} ref={dialog} aria-labelledby="deck-title"
    onCancel={event => { event.preventDefault(); if (!busy) close(); }}>
    <form onSubmit={submit}>
      <h2 id="deck-title">{title}</h2>
      {bulk && <p>Se moverán todas las tarjetas de «{action.deck}» ({action.count}) con su progreso.
        {action.kind === "merge" ? " Se eliminará el mazo de origen." : " El mazo de origen quedará vacío."}</p>}
      {action.kind === "delete" ? <p>Se eliminará «{action.deck}» junto con sus tarjetas ({action.count}) y su historial de repaso. Esta acción es irreversible.</p>
        : bulk || (action.kind === "move" && names.length > 1) ? <label>Mazo de destino
          <select required name="name" defaultValue="">
            <option disabled value="">Selecciona un mazo</option>
            {names.filter(n => n !== (action.kind === "move" ? action.card.deck : action.deck)).map(n => <option key={n}>{n}</option>)}
          </select>
        </label> : <label>{action.kind === "move" ? "Nombre del nuevo mazo" : "Nombre del mazo"}
          <input required name="name" maxLength={100} defaultValue={action.kind === "rename" ? action.deck : ""} />
        </label>}
      {error && <p role="alert">{error}</p>}
      <div className={styles.actions}>
        <button type="button" className={styles.link} disabled={busy} onClick={() => close()}>Cancelar</button>
        <button className={styles.primary} data-danger={action.kind === "delete"} disabled={busy}>
          {busy ? "Guardando…" : { transfer: "Mover todas", merge: "Unir", create: "Crear mazo", rename: "Guardar", delete: "Eliminar", move: "Mover" }[action.kind]}
        </button>
      </div>
    </form>
  </dialog>;
}

function CardEditor({ card, decks, onDone }: { card?: StudyCard; decks: string[]; onDone: (saved: boolean) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const id = useRef<string | null>(null);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const fields = new FormData(event.currentTarget);
    const [deck = "", front = "", back = ""] = ["deck", "front", "back"].map(name => String(fields.get(name) ?? "").trim());
    if (front.length > 2000 || back.length > 4000) return setError("El límite con formato es de 2000 caracteres en el frente y 4000 en el reverso.");
    if (!deck || !cardText(front) || !cardText(back)) return setError("Completa el mazo, el frente y el reverso.");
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
      <CardField name="front" label="Frente" value={card?.front} disabled={busy} />
      <CardField name="back" label="Reverso" value={card?.back} disabled={busy} />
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
  const [searching, setSearching] = useState(false);
  const [list, setList] = useState(false);
  const [filter, setFilter] = useState("");
  const [grid, setGrid] = useState(false);
  const [order, setOrder] = useState("recent");
  const [marked, setMarked] = useState<string[]>([]);
  const [open, setOpen] = useState("");
  const [dialog, setDialog] = useState<DeckDialog | null>(null);
  const [editing, setEditing] = useState<StudyCard | "new" | null>(null);
  const [classic, setClassic] = useState(0);
  const [checkingRoutes, setCheckingRoutes] = useState(guided);
  const [routeError, setRouteError] = useState(false);
  const [global, setGlobal] = useState(false);
  const [session, setSession] = useState<StudyCard[] | null>(null);
  const [preview, setPreview] = useState<StudyCard[] | null>(null);

  const settings = useRef<HTMLDialogElement>(null);
  const [savingSelection, setSavingSelection] = useState(false);
  const [selectionError, setSelectionError] = useState("");
  const excluded = collection?.selection?.excluded ?? [];
  const selectionVersion = collection?.selection?.version ?? 0;

  useBodyScrollLock(!!preview || !!session || global || !!dialog);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    async function load() {
      try {
        const data = await readFlashcards(controller.signal);
        if (controller.signal.aborted) return;
        await importSelection(userId, data, controller.signal);
        if (controller.signal.aborted) return;
        if (settings.current?.open) {
          timer = setTimeout(load, 30000);
          return;
        }
        setCollection(previous => (previous?.selection?.version ?? 0) > (data.selection?.version ?? 0)
          ? { ...data, selection: previous?.selection } : data);
        setError("");
        const next = data.cards.find(card => card.dueAt > data.now);
        if (next) timer = setTimeout(load, Math.max(1000, Date.parse(next.dueAt) - Date.parse(data.now) + 100));
      } catch {
        if (!controller.signal.aborted) setError("No pudimos cargar tus tarjetas.");
      }
    }
    if (guided) void createV2Reader().reviews(controller.signal).then(data => {
      if (!controller.signal.aborted) { setClassic(data.classicCards ?? 0); setRouteError(false); }
    }).catch(() => { if (!controller.signal.aborted) setRouteError(true); }).finally(() => { if (!controller.signal.aborted) setCheckingRoutes(false); });
    void load();
    return () => { controller.abort(); clearTimeout(timer); };
  }, [guided, reload, userId]);

  const syncEnabled = !!collection?.selection && !open && !editing && !session && !preview && !global;
  useEffect(() => {
    if (!syncEnabled) return;
    const controller = new AbortController();
    async function sync() {
      if (document.hidden || settings.current?.open) return;
      try {
        const selection = await readSelection(controller.signal);
        if (controller.signal.aborted || settings.current?.open) return;
        setCollection(current => current && selection.version > (current.selection?.version ?? 0)
          ? { ...current, selection } : current);
      } catch { /* Keep the confirmed selection and retry on the next sync. */ }
    }
    const interval = setInterval(sync, 30000);
    window.addEventListener("focus", sync);
    document.addEventListener("visibilitychange", sync);
    return () => {
      controller.abort();
      clearInterval(interval);
      window.removeEventListener("focus", sync);
      document.removeEventListener("visibilitychange", sync);
    };
  }, [syncEnabled]);

  function refresh() {
    setCheckingRoutes(guided);
    setClassic(0);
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
  const omitted = new Set(excluded);
  const included = cards.filter(card => !omitted.has(deckKey(card)));
  const due = included.filter(card => card.dueAt <= collection!.now);
  const upcoming = included[due.length];
  const decks = new Map<string, StudyCard[]>();
  const names = [...new Set([...(collection?.decks ?? []), ...cards.flatMap(card => card.sourceId || card.enrollmentId ? [] : [card.deck])])];
  for (const card of cards) {
    const key = deckKey(card);
    if (!decks.has(key)) decks.set(key, []);
    decks.get(key)!.push(card);
  }
  for (const name of names) if (!decks.has("personal:" + name)) decks.set("personal:" + name, []);
  const term = normalizeSearchText(query.trim());
  const visible = [...decks].filter(([key, items]) => !term ||
    normalizeSearchText(items[0]?.deck ?? key.slice(9)).includes(term) ||
    items.some(card => normalizeSearchText(cardText(card.front) + " " + cardText(card.back)).includes(term)));
  const current = decks.get(open);
  const personal = open.startsWith("personal:");
  const name = current?.[0]?.deck ?? open.slice(9);
  if (editing) return <CardEditor card={editing === "new" ? undefined : editing}
    decks={personal ? [name, ...names.filter(n => n !== name)] : names}
    onDone={saved => { setEditing(null); if (saved) { setQuery(""); refresh(); } }} />;
  const routeCount = omitted.has("routes") ? 0 : classic;
  const total = due.length + routeCount;
  function exit() { setSession(null); setGlobal(false); refresh(); }
  if (preview) return <ReviewSession queue={preview} practice onExit={() => setPreview(null)} />;
  if (session) return <ReviewSession queue={session} onExit={exit}
    onFinished={global && routeCount ? () => setSession(null) : undefined} />;
  if (global && routeCount) return <StudyDialog onExit={exit}><ReviewLauncher key={classic} minutes={10} cardsOnly userId={userId}
    onExit={exit} onFinished={count => { if (count >= classic) exit(); else setClassic(classic - count); }} /></StudyDialog>;

  const search = normalizeSearchText(filter.trim());
  const results = (current ?? []).filter(card => !search || normalizeSearchText(cardText(card.front) + " " + cardText(card.back)).includes(search));
  if (order === "recent") results.sort((a, b) => (b.addedAt ?? "").localeCompare(a.addedAt ?? ""));
  if (order === "alpha") results.sort((a, b) => cardText(a.front).localeCompare(cardText(b.front), "es"));
  const selected = results.filter(card => marked.includes(card.id));
  const completed = included.length - due.length;
  const explore = <Link className={styles.explore} href="/asignaturas?tipo=flashcards" aria-label="Explorar"><Compass size={20} /><span>Explorar</span></Link>;
  function options(menu: string, title: string, items: StudyCard[], editable: boolean) {
    const deck = { deck: title, count: items.length };
    return <>
      <button className={styles.icon} aria-label={`Opciones de ${title}`} popoverTarget={menu}><DotsThree size={24} weight="bold" /></button>
      <div popover="auto" id={menu} className={styles.options} onClick={e => e.currentTarget.hidePopover()}>
        <strong>{title}</strong>
        <p>{items.filter(card => card.box > 0).length} de {items.length} estudiadas</p>
        {!!items.length && <button className={styles.link} onClick={() => setPreview(items)}><Play size={18} /> Practicar todo el mazo</button>}
        {editable && <>
          <button className={styles.link} onClick={() => setDialog({ kind: "rename", ...deck })}><PencilSimple size={18} /> Editar nombre</button>
          {!!items.length && <>
            <button className={styles.link} disabled={names.length < 2} onClick={() => setDialog({ kind: "transfer", ...deck })}><FolderSimple size={18} /> Mover tarjetas</button>
            <button className={styles.link} disabled={names.length < 2} onClick={() => setDialog({ kind: "merge", ...deck })}><StackPlus size={18} /> Unir mazos</button>
            {names.length < 2 && <p>Crea otro mazo para mover o unir tarjetas.</p>}
          </>}
          <button className={styles.link} data-danger onClick={() => setDialog({ kind: "delete", ...deck })}><Trash size={18} /> Eliminar mazo</button>
        </>}
      </div>
    </>;
  }
  const choices = [...decks].map(([key, items]) => ({ key, title: items[0]?.deck ?? key.slice(9) }));
  if (classic) choices.push({ key: "routes", title: "Repasos de rutas" });
  return <section className={styles.library} id="mazos">
    {error ? <p role="alert">{error} <button className={styles.link} onClick={refresh}>Reintentar</button></p> :
      (!collection || checkingRoutes) && <p role="status">Cargando tarjetas…</p>}
    {routeError && <p role="status">No se cargaron los repasos de rutas. <button className={styles.link} onClick={refresh}>Reintentar</button></p>}
    {dialog && <DeckForm action={dialog} names={names} close={created => {
      setDialog(null);
      if (created === undefined) return;
      if (created && (dialog.kind === "create" || current)) setOpen("personal:" + created);
      if (dialog.kind === "delete") setOpen("");
      setMarked([]);
      setQuery("");
      refresh();
    }} />}
    {collection && current ? <div className={styles.detail}>
      <div className={styles.heading}>
        <button className={styles.icon} aria-label="Volver a mis mazos" onClick={() => { setOpen(""); setFilter(""); setMarked([]); }}><ArrowLeft size={18} /></button>
        <h1>{name}</h1>
        <span className={styles.count}>{current.length}<span> {current.length === 1 ? "tarjeta" : "tarjetas"}</span></span>
        {options("deck-options", name, current, personal)}
        <button className={styles.practice} disabled={!results.length} onClick={() => setPreview(selected.length ? selected : results)}>
          <Play size={16} /> Practicar{selected.length ? ` (${selected.length})` : ""}
        </button>
        {personal && <button className={styles.primary} aria-label="Nueva tarjeta" onClick={() => setEditing("new")}><Plus size={24} /><span>Nueva tarjeta</span></button>}
      </div>
      <div className={styles.tools}>
        <label className={styles.search}><MagnifyingGlass size={17} />
          <input type="search" placeholder="Buscar en este mazo..." aria-label="Buscar en este mazo" value={filter} onChange={e => { setFilter(e.target.value); setMarked([]); }} />
        </label>
        <div className={styles.views}>
          <button aria-label="Vista de lista" aria-pressed={!grid} onClick={() => setGrid(false)}><ListBullets size={19} /></button>
          <button aria-label="Vista de tarjetas" aria-pressed={grid} onClick={() => setGrid(true)}><SquaresFour size={19} /></button>
        </div>
        <select aria-label="Ordenar tarjetas" value={order} onChange={e => setOrder(e.target.value)}>
          <option value="recent">Más recientes</option>
          <option value="alpha">Anverso A-Z</option>
          <option value="due">Por repasar</option>
        </select>
      </div>
      {!results.length ? <p role="status">{current.length ? "No hay tarjetas que coincidan con tu búsqueda." : "Este mazo aún no tiene tarjetas."}</p> :
      <div className={grid ? styles.cardGrid : styles.rows}>
        {!grid && <div className={styles.columns}>
          <input type="checkbox" aria-label="Seleccionar todas las tarjetas visibles" checked={selected.length === results.length}
            ref={el => { if (el) el.indeterminate = !!selected.length && selected.length < results.length; }}
            onChange={e => setMarked(e.target.checked ? results.map(card => card.id) : [])} />
          <span>Anverso</span><span>Reverso</span><span>Acciones</span>
        </div>}
        {results.map((card, index) => {
          const status = (card.dueAt <= collection.now ? "Disponible ahora" : new Date(card.dueAt).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" }));
          const actions = <>
            {personal && <>
              <button className={styles.icon} aria-label="Editar tarjeta" title="Editar tarjeta" onClick={() => setEditing(card)}><PencilSimple size={19} /><span>Editar tarjeta</span></button>
              <button className={styles.icon} aria-label="Mover tarjeta" title="Mover tarjeta" onClick={() => setDialog({ kind: "move", card })}><FolderSimple size={19} /><span>Mover tarjeta</span></button>
            </>}
            <button className={styles.icon} disabled={busy} aria-label="Retirar tarjeta" title="Retirar tarjeta" onClick={() => remove(card)}><Trash size={19} /><span>Retirar tarjeta</span></button>
          </>;
          return <div className={styles.row} key={card.id}>
            <input type="checkbox" aria-label={`Seleccionar tarjeta ${index + 1}`} checked={marked.includes(card.id)}
              onChange={e => setMarked(e.target.checked ? [...marked, card.id] : marked.filter(id => id !== card.id))} />
            {grid && <span className={styles.side}>Anverso</span>}
            <button className={styles.prompt} title={status} onClick={() => setPreview([...results.slice(index), ...results.slice(0, index)])}>
              <CardContent value={card.front} /><span>{grid && <span className={styles.side}>Reverso</span>}<CardContent value={card.back} /></span>
            </button>
            <div className={styles.inline}>{actions}</div>
            <button className={styles.more} aria-label={`Opciones de tarjeta ${index + 1}`} popoverTarget={card.id}><DotsThreeVertical size={18} weight="bold" /></button>
            <div className={styles.options} popover="auto" id={card.id} onClick={e => e.currentTarget.hidePopover()}>
              <p>{status}</p>{actions}
            </div>
          </div>;
        })}
        {grid && personal && <button className={styles.placeholder} onClick={() => setEditing("new")}><Plus size={17} /> Añadir tarjeta</button>}
      </div>}
    </div> : collection && !checkingRoutes && (decks.size || classic ? <>
      <dialog className={styles.modal} ref={settings} aria-label="Mazos para repasar"
        onCancel={event => { if (savingSelection) event.preventDefault(); }}>
        <form key={selectionVersion} onSubmit={async event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const next = new Set(excluded);
          for (const { key } of choices) {
            if (data.has(key)) next.delete(key);
            else next.add(key);
          }
          if (savingSelection) return;
          setSavingSelection(true);
          setSelectionError("");
          try {
            const result = await changeFlashcard({ action: "selectDecks", version: selectionVersion, excluded: [...next] });
            const selection = result?.selection ?? await readSelection();
            setCollection(current => current && { ...current, selection });
            if (!result) setSelectionError("La selección cambió en otro dispositivo. Revisa los ajustes actualizados antes de guardar.");
            else settings.current?.close();
          } catch {
            setSelectionError("No pudimos guardar tu selección. Vuelve a intentarlo.");
          } finally {
            setSavingSelection(false);
          }
        }}>
          <h2>Mazos para repasar</h2>
          <div className={styles.choices}>
            {choices.map(({ key, title }) => <label key={key}><input type="checkbox" disabled={savingSelection} name={key} defaultChecked={!omitted.has(key)} />{title}</label>)}
          </div>
          {selectionError && <p role="alert">{selectionError}</p>}
          <div className={styles.actions}>
            <button type="button" disabled={savingSelection} className={styles.link} onClick={() => settings.current?.close()}>Cancelar</button>
            <button className={styles.primary} disabled={savingSelection}>{savingSelection ? "Guardando…" : "Guardar"}</button>
          </div>
        </form>
      </dialog>
      <div className={styles.today}>
        <div>
          <h2>{choices.every(({ key }) => omitted.has(key)) ? "Sin mazos seleccionados" : total ? `${total} ${total === 1 ? "tarjeta pendiente" : "tarjetas pendientes"}` : routeError ? "Mazos al día" : "Estás al día"}</h2>
          {routeCount ? <p>{due.length} de mazos · {routeCount} de rutas</p> :
            !total && upcoming && <p>Próximo repaso el {new Date(upcoming.dueAt).toLocaleString("es", { dateStyle: "medium", timeStyle: "short" })}</p>}
        </div>
        <button className={styles.settings} aria-label="Configurar repaso" onClick={() => {
          setSelectionError("");
          settings.current?.querySelector("form")?.reset();
          settings.current?.showModal();
        }}><GearSix size={22} /></button>
        {total > 0 && <div className={styles.summary}>
          <progress aria-label="Tarjetas al día" value={completed} max={included.length + routeCount} />
          {completed} / {included.length + routeCount} al día
        </div>}
        {total ? <button className={styles.primary} onClick={() => { setGlobal(true); if (due.length) setSession(due); }}>Estudiar ahora <ArrowRight size={18} /></button>
          : choices.some(({ key }) => !omitted.has(key)) && <CheckCircle size={36} weight="duotone" aria-hidden />}
      </div>
      <div className={styles.bar}>
        <h2>Mis mazos</h2>
        <button className={styles.add} aria-label="Nuevo mazo" title="Nuevo mazo" onClick={() => setDialog({ kind: "create" })}><Plus size={19} /></button>
        <div className={styles.views}>{explore}
          <button title="Buscar mazos o tarjetas" aria-label="Buscar mazos o tarjetas" aria-expanded={searching} onClick={() => { setSearching(!searching); setQuery(""); }}><MagnifyingGlass size={20} /></button>
          <button aria-label="Vista de cuadrícula" aria-pressed={!list} onClick={() => setList(false)}><SquaresFour size={22} /></button>
          <button aria-label="Vista de lista" aria-pressed={list} onClick={() => setList(true)}><ListBullets size={22} /></button>
        </div>
      </div>
      {decks.size > 0 && <>
        {searching && <label className={styles.search}><MagnifyingGlass size={18} aria-hidden />
          <input type="search" placeholder="Buscar mazos o tarjetas" aria-label="Buscar mazos o tarjetas" value={query} onChange={e => setQuery(e.target.value)} />
        </label>}
      {!visible.length && <p role="status">Sin resultados. <button className={styles.link} onClick={() => setQuery("")}>Limpiar búsqueda</button></p>}
      <div className={list ? styles.list : styles.decks}>
        {visible.map(([key, items], index) => {
          const first = items[0];
          const title = first?.deck ?? key.slice(9);
          const menu = "deck-options-" + index;
          const pending = items.filter(card => card.dueAt <= collection.now);
          const studied = items.filter(card => card.box > 0).length;
          return <article key={key} className={styles.pile}>
            <div className={styles.deck}>
              <div className={styles.deckTitle}>
                <button className={styles.toggle} onClick={() => setOpen(key)}>
                  <Stack size={26} aria-hidden />
                  <span>{title}</span>
                  {!!pending.length && <i aria-hidden />}
                </button>
                <span className={styles.count}>{items.length} {items.length === 1 ? "tarjeta" : "tarjetas"}</span>
                {options(menu, title, items, key.startsWith("personal:"))}
              </div>
              {!!items.length && <progress aria-label="Tarjetas estudiadas" value={studied} max={items.length} title={`${studied} de ${items.length} estudiadas`} />}
              <div className={styles.deckActions}>
                {!items.length ? <button className={styles.primary} onClick={() => { setOpen(key); setEditing("new"); }}>Nueva tarjeta</button> :
                <button className={styles.primary} onClick={() => pending.length ? setSession(pending) : setPreview(items)}>
                  {pending.length ? `Repasar pendientes (${pending.length})` : `Estudiar (${items.length})`} <ArrowRight size={20} />
                </button>}
                <button className={styles.link} onClick={() => setOpen(key)}>
                  <Book size={20} /> Ver mazo
                </button>
              </div>
            </div>
          </article>;
        })}
      </div>
      </>}
    </> : <div className={styles.empty}>
      <CardsThree size={54} weight="duotone" aria-hidden />
      <h2>Tu colección está vacía</h2>
      <p>Crea tu primer mazo o añade tarjetas desde las guías.</p>
      <button className={styles.primary} onClick={() => setDialog({ kind: "create" })}><Plus size={18} /> Nuevo mazo</button>
      {explore}
    </div>)}
  </section>;
}
