"use client";

import { useEffect } from "react";
import { createContentViewTracker } from "./content-view-tracker";

export function useContentView(contentId: string | null, { delayMs = 4_000 } = {}) {
  useEffect(() => {
    if (!contentId) return;
    const tracker = createContentViewTracker(contentId);
    let timer: ReturnType<typeof setTimeout> | undefined;
    function schedule() {
      clearTimeout(timer);
      tracker.resume();
      if (document.visibilityState === "visible") {
        if (delayMs <= 0) tracker.record();
        else timer = setTimeout(tracker.record, delayMs);
      }
    }
    schedule();
    document.addEventListener("visibilitychange", schedule);
    window.addEventListener("online", schedule);
    return () => {
      clearTimeout(timer);
      tracker.dispose();
      document.removeEventListener("visibilitychange", schedule);
      window.removeEventListener("online", schedule);
    };
  }, [contentId, delayMs]);
}
