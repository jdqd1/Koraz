"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { V2HttpContracts, type FlashcardCollection, type StudyCard } from "@cediah/contracts";
import { Books } from "@phosphor-icons/react";
import { useSearchParams } from "next/navigation";
import { contextFromQuery, learningRouteHref } from "@/lib/learning-navigation";
import { readFlashcards } from "../../flashcards/client";
import { ReviewSession } from "../../flashcards/study";
import type { V2Path, V2State } from "./model";
import styles from "./path-screen.module.css";

function useResourcesHref(slug: string, origin?: string | null) {
  const query = useSearchParams();
  const context = contextFromQuery(Object.fromEntries(query));
  return learningRouteHref(slug, { ...context, tab: "resources", origin });
}

export function ResourceLink({ slug, returnTo, cards, unit }: { unit?: string; cards?: boolean; slug: string; returnTo?: string | null }) {
  const href = learningRouteHref(slug, { unit, tab: "resources", origin: returnTo });
  return <Link className="learning-secondary-button" href={href}><Books size={18} aria-hidden /> {cards ? "Flashcards y recursos" : "Recursos"}</Link>;
}

function AddCards({ enrollmentId, pathVersionId, unitKeys, refresh }: Pick<V2State, "enrollmentId" | "pathVersionId"> & {
  unitKeys: string[]; refresh?: () => void;
}) {
  const [status, setStatus] = useState<"idle" | "busy" | "saved" | "error">("idle");
  async function add() {
    setStatus("busy");
    try {
      const response = await fetch(`/api/v2/guided-learning/enrollments/${enrollmentId}/flashcards`, {
        method: "POST", headers: { "Content-Type": "application/json", "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({ pathVersionId, unitKeys }),
      });
      if (!response.ok) throw new Error();
      V2HttpContracts.saveCards.response.parse(await response.json());
      window.dispatchEvent(new Event("flashcards:changed"));
      setStatus("saved");
      refresh?.();
    } catch { setStatus("error"); }
  }
  return status === "saved" ? <span role="status">En tus flashcards</span> : <div>
    <button type="button" className="learning-secondary-button" disabled={status === "busy"} onClick={add}>
      {status === "busy" ? "Añadiendo…" : "Añadir a mis flashcards"}
    </button>
    {status === "error" && <p role="alert">No pudimos confirmar el cambio. Vuelve a intentarlo.</p>}
  </div>;
}

export function CardOffer({ state }: { state: V2State }) {
  return state.cardOffer ? <AddCards enrollmentId={state.enrollmentId} pathVersionId={state.pathVersionId} unitKeys={state.cardOffer.unitKeys} /> : null;
}

export function RouteResources({ path, returnTo }: { path: V2Path; returnTo?: string | null }) {
  const [collection, setCollection] = useState<FlashcardCollection>();
  const [queue, setQueue] = useState<StudyCard[]>();
  const [error, setError] = useState(false);
  const [reload, setReload] = useState(0);
  const enrollmentId = path.access === "enrolled" ? path.enrollmentId : null;
  const refresh = () => setReload(value => value + 1);
  useEffect(() => {
    if (!enrollmentId || queue) return;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout>;
    void readFlashcards(controller.signal, undefined, enrollmentId).then(data => {
      if (controller.signal.aborted) return;
      setCollection(data);
      setError(false);
      const next = data.cards.find(item => item.dueAt > data.now);
      if (next) timer = setTimeout(refresh, Math.max(1000, Date.parse(next.dueAt) - Date.parse(data.now) + 100));
    }).catch(() => { if (!controller.signal.aborted) setError(true); });
    window.addEventListener("focus", refresh);
    return () => { controller.abort(); clearTimeout(timer); window.removeEventListener("focus", refresh); };
  }, [enrollmentId, reload, queue]);
  const back = useResourcesHref(path.slug, returnTo);
  if (queue) return <ReviewSession queue={queue} onExit={() => setQueue(undefined)} />;
  const units = path.units.filter(unit => unit.flashcards?.length);
  const saved = new Set(collection?.cards.map(item => item.routeCardId));
  const due = collection?.cards.filter(item => item.dueAt <= collection.now) ?? [];
  const guides = [...new Map(path.units.flatMap(unit => unit.resources ?? [])
    .filter(item => item.kind === "guide").map(item => [item.key, item])).values()];
  return <div className={styles.resourcesView}>
    <section><h2>Flashcards</h2>
      {enrollmentId && !units.length && <p>Esta ruta aún no tiene tarjetas.</p>}
      {enrollmentId && !collection && !error && units.length > 0 && <p role="status">Consultando tus tarjetas…</p>}
      {error && <p role="alert">No pudimos actualizar tus tarjetas. <button onClick={refresh}>Reintentar</button></p>}
      {due.length > 0 && <button className="learning-primary-button" onClick={() => setQueue(due)}>Repasar toda la ruta · {due.length}</button>}
      {units.map(unit => {
        const cards = unit.flashcards!;
        const pending = due.filter(card => card.unitKey === unit.key);
        const count = cards.filter(card => saved.has(card.id)).length;
        return <div key={unit.key} className={styles.deck} id={"tarjetas-" + unit.key}>
          <div><h3>{unit.title}</h3><p>{collection ? `${count} de ${cards.length} añadidas` : `${cards.length} tarjetas`}</p></div>
          {enrollmentId && collection && count < cards.length && <AddCards enrollmentId={enrollmentId} pathVersionId={path.pathVersionId} unitKeys={[unit.key]} refresh={refresh} />}
          {pending.length > 0 ? <button className="learning-secondary-button" onClick={() => setQueue(pending)}>Repasar · {pending.length}</button> : count > 0 && <span>Al día</span>}
          <details><summary>Ver tarjetas</summary>
            {cards.map(card => <article key={card.id}><strong>{card.front}</strong>{saved.has(card.id) && <small> · Añadida</small>}<p>{card.back}</p></article>)}
          </details>
        </div>;
      })}
    </section>
    <section><h2>Fuentes</h2>
      {!guides.length && <p>No hay guías relacionadas.</p>}
      {guides.map(item => enrollmentId ? <Link key={item.key} href={`/aprendizaje/rutas/${path.slug}/recursos/${item.key}?${new URLSearchParams({ returnTo: back })}`}>{item.title}</Link> : <p key={item.key}>{item.title}</p>)}
    </section>
    {!enrollmentId && <Link href={learningRouteHref(path.slug, { origin: returnTo })}>{path.access === "revoked" ? "Volver a la ruta" : "Comienza la ruta para guardar tarjetas y leer las guías"}</Link>}
  </div>;
}
