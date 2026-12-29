import { useEffect, useState } from "react";

export function usePendingFlashcards(account?: string) {
  const [pendingFor, setPendingFor] = useState<string>();

  useEffect(() => {
    if (!account) return;
    let request: AbortController | undefined;
    let timer: ReturnType<typeof setTimeout>;

    async function refresh() {
      clearTimeout(timer);
      request?.abort();
      request = new AbortController();
      const { signal } = request;
      try {
        const response = await fetch("/api/flashcards?view=status", { cache: "no-store", signal });
        if (!response.ok) throw new Error();
        const { now, nextDueAt } = await response.json();
        if (signal.aborted) return;
        const delay = nextDueAt ? Date.parse(nextDueAt) - Date.parse(now) : Infinity;
        setPendingFor(delay <= 0 ? account : undefined);
        if (delay > 0 && Number.isFinite(delay)) {
          timer = setTimeout(refresh, Math.min(delay + 100, 2_147_483_647));
        }
      } catch {
        if (!signal.aborted) timer = setTimeout(refresh, 60_000);
      }
    }

    void refresh();
    window.addEventListener("flashcards:changed", refresh);
    window.addEventListener("focus", refresh);
    return () => {
      clearTimeout(timer);
      request?.abort();
      window.removeEventListener("flashcards:changed", refresh);
      window.removeEventListener("focus", refresh);
    };
  }, [account]);

  return !!account && pendingFor === account;
}
