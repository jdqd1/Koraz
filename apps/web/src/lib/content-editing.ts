import type { ContentDraft } from "@cediah/contracts";

export function isPublishedPermittedDraftUpdate(
  current: ContentDraft,
  baseline: ContentDraft,
) {
  if (current.kind === "guide" && baseline.kind === "guide") {
    return current.slug === baseline.slug;
  }

  const permittedFieldChanged =
    current.requiresSubscription !== baseline.requiresSubscription ||
    current.title !== baseline.title ||
    JSON.stringify(current.subjectIds) !== JSON.stringify(baseline.subjectIds) ||
    current.topic !== baseline.topic ||
    JSON.stringify(current.content.regions) !== JSON.stringify(baseline.content.regions);
  if (!permittedFieldChanged) return false;

  const currentWithoutPermittedFields = {
    ...current,
    requiresSubscription: false,
    subjectIds: [],
    title: "",
    topic: "",
    content: {
      ...current.content,
      regions: [],
    },
  };
  const baselineWithoutPermittedFields = {
    ...baseline,
    requiresSubscription: false,
    subjectIds: [],
    title: "",
    topic: "",
    content: {
      ...baseline.content,
      regions: [],
    },
  };
  return JSON.stringify(currentWithoutPermittedFields) === JSON.stringify(baselineWithoutPermittedFields);
}
