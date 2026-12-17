import type { ContentItem } from "@cediah/contracts";

export function getGuideCatalog(items: readonly ContentItem[]) {
  return items.filter(item => item.kind === "guide" && item.status === "published");
}
