"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { createV2Launcher, createV2Reader } from "../learning/v2/client";
import type { V2Attempt, V2State } from "../learning/v2/model";
import { V2Player } from "../learning/v2/player";
import styles from "./flashcards.module.css";

export default function RouteReviews({ routes, onExit, onFinished }: { onFinished?: () => void;
  routes: { enrollmentId: string; count: number }[]; onExit: () => void;
}) {
  const [launcher] = useState(() => createV2Launcher());
  const [current, setCurrent] = useState<{ attempt: V2Attempt; state: V2State } | null>(null);
  const [error, setError] = useState(false);
  const [done, setDone] = useState(false);
  const index = useRef(0);
  const seen = useRef(new Set<string>());

  const next = useCallback(async (signal: AbortSignal, confirmed?: V2State) => {
    try {
      while (index.current < routes.length && !signal.aborted) {
        const id = routes[index.current]!.enrollmentId;
        const state = confirmed?.enrollmentId === id ? confirmed : await createV2Reader().state(id, signal);
        if (signal.aborted) return;
        const item = state.maintenance?.reviewBatch.find(row => !seen.current.has(id + row.objectiveKey));
        if (!state.openReviewId && !item) { index.current++; continue; }
        const { attempt } = state.openReviewId ? await launcher.resume(state.openReviewId)
          : await launcher.start(state, { kind: "review", key: item!.key });
        if (attempt.enrollmentId !== id || attempt.purpose !== "review" || attempt.status !== "open") throw new Error();
        if (signal.aborted) return;
        if (item && !state.openReviewId) seen.current.add(id + item.objectiveKey);
        setCurrent({ attempt, state });
        return;
      }
      if (!signal.aborted) setDone(true);
    } catch { if (!signal.aborted) setError(true); }
  }, [launcher, routes]);
  const controller = useRef<AbortController | null>(null);
  useEffect(() => {
    const active = new AbortController();
    controller.current = active;
    void next(active.signal);
    return () => active.abort();
  }, [next]);

  useEffect(() => { if (done) onFinished?.(); }, [done, onFinished]);
  if (current) return <V2Player key={current.attempt.attemptId} initialAttempt={current.attempt}
    initialState={current.state} onExit={onExit} onReviewed={state => { setCurrent(null); void next(controller.current!.signal, state); }} />;
  return <section className={styles.empty}>
    <h2 role="status">{error ? "No se pudo abrir el repaso" : done ? "Fin del repaso" : "Preparando repaso…"}</h2>
    {error && <button className={styles.primary} onClick={() => { setError(false); void next(controller.current!.signal); }}>Reintentar</button>}
    <button className={styles.link} onClick={onExit}>Volver a Flashcards</button>
  </section>;
}
