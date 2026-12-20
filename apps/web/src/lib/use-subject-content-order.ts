"use client";

import { useEffect, useState } from "react";
import { z } from "zod";
import { normalizeRegion } from "./content-regions";

const schema = z.object({
  topicOrder: z.array(z.string()).default([]),
  topics: z.array(z.object({ topic: z.string(), contentIds: z.array(z.string()) })),
});

export function useSubjectContentOrder(subjectId?: string, initial?: z.infer<typeof schema> | null) {
  const [result, setResult] = useState<{ id: string; order: z.infer<typeof schema> }>();
  useEffect(() => {
    if (!subjectId) return;
    const controller = new AbortController();
    void fetch(`/api/content-order?subjectId=${encodeURIComponent(subjectId)}`, {
      cache: "no-store", signal: controller.signal,
    }).then(async (response) => {
      if (!response.ok) return;
      const parsed = schema.safeParse(await response.json());
      if (!controller.signal.aborted && parsed.success) setResult({ id: subjectId, order: parsed.data });
    }).catch(() => undefined);
    return () => controller.abort();
  }, [subjectId]);
  return result && result.id === subjectId ? result.order : initial;
}

export function orderTopicGroups<T extends { name: string }>(groups: T[], names: string[] = []) {
  const ranks = new Map(names.map((name, index) => [normalizeRegion(name), index]));
  const rank = (name: string) => ranks.get(normalizeRegion(name)) ?? names.length;
  return groups.sort((a, b) => rank(a.name) - rank(b.name) || a.name.localeCompare(b.name, "es"));
}
