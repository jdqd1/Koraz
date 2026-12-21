"use client";

import { useEffect, useRef, useState, type RefObject } from "react";
import type { GuideOutlineItem } from "./guide-document";

function headings(root: HTMLElement) {
  return Array.from(root.querySelectorAll<HTMLElement>("h1, h2, h3"))
    .filter((heading) => heading.textContent?.trim());
}

function readingLine(root: HTMLElement) {
  const bars = root.closest(".app-shell")?.querySelectorAll<HTMLElement>(
    ".app-topbar, .guide-editor-heading, .guide-format-toolbar, .published-reader-actionbar",
  );
  let bottom = 0;
  bars?.forEach((bar) => {
    const { position, top } = getComputedStyle(bar);
    if (bar.offsetHeight && top !== "auto" && (position === "sticky" || position === "fixed")) {
      bottom = Math.max(bottom, (parseFloat(top) || 0) + bar.offsetHeight);
    }
  });
  return bottom + 16;
}

export function useGuideOutline(
  rootRef: RefObject<HTMLElement | null>,
  outline: readonly GuideOutlineItem[],
  enabled = true,
) {
  const [active, setActive] = useState(0);
  const destination = useRef<number | null>(null);

  useEffect(() => {
    const root = rootRef.current;
    if (!enabled || !root || !outline.length) return;
    let nodes = headings(root);
    let frame = 0;
    let timer = 0;
    const update = () => {
      frame = 0;
      if (document.body.style.position === "fixed") return;
      if (destination.current !== null) {
        if (Math.abs(window.scrollY - destination.current) <= 1) {
          destination.current = null;
          return;
        }
        // Resume tracking if the user interrupted a smooth jump.
        window.clearTimeout(timer);
        timer = window.setTimeout(() => {
          destination.current = null;
          update();
        }, 150);
        return;
      }
      if (nodes.some((node) => !node.isConnected)) nodes = headings(root);
      const line = readingLine(root) + 1;
      const atEnd = window.scrollY > 0 && window.scrollY + window.innerHeight >= document.documentElement.scrollHeight - 1;
      const index = atEnd ? nodes.length - 1 : nodes.findLastIndex((node) => node.getBoundingClientRect().top <= line);
      setActive(Math.max(0, index));
    };
    const schedule = () => {
      window.clearTimeout(timer);
      if (!frame) frame = window.requestAnimationFrame(update);
    };
    const observer = new ResizeObserver(() => {
      nodes = headings(root);
      schedule();
    });
    observer.observe(root);
    window.addEventListener("scroll", schedule);
    window.addEventListener("resize", schedule);
    schedule();
    return () => {
      observer.disconnect();
      window.removeEventListener("scroll", schedule);
      window.removeEventListener("resize", schedule);
      window.cancelAnimationFrame(frame);
      window.clearTimeout(timer);
      destination.current = null;
    };
  }, [enabled, outline, rootRef]);

  function jump(index: number) {
    const root = rootRef.current;
    if (!root) return;
    const target = headings(root)[index];
    if (!target) return;
    const top = window.scrollY + target.getBoundingClientRect().top - readingLine(root);
    const limit = document.documentElement.scrollHeight - window.innerHeight;
    const offset = Math.max(0, Math.min(top, limit));
    destination.current = Math.abs(window.scrollY - offset) <= 1 ? null : offset;
    setActive(index);
    window.scrollTo({
      top: offset,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
    });
    return target;
  }

  return { active, jump };
}

export function useRevealOutlineEntry(
  list: RefObject<HTMLElement | null>,
  current: string | number | undefined,
  open: boolean,
  mobileOpen: boolean,
) {
  useEffect(() => {
    const container = list.current;
    const entry = container?.querySelector<HTMLElement>('[aria-current="location"]');
    if (!open || !container || !entry || !container.clientHeight) return;
    const bounds = container.getBoundingClientRect();
    const rect = entry.getBoundingClientRect();
    if (rect.top < bounds.top || rect.bottom > bounds.bottom) {
      container.scrollBy({ top: rect.top - bounds.top - (container.clientHeight - rect.height) / 2, behavior: "instant" });
    }
  }, [list, current, open, mobileOpen]);
}

