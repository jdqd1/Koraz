import { z } from "zod";
import { FlashcardCatalogSchema, FlashcardCollectionSchema, FlashcardResultSchema, FlashcardSelectionSchema } from "@cediah/contracts";
import { forwardGuidedLearningRequest } from "@/lib/server/guided-learning-route";

const apiPath = "/v1/me/flashcards";

export function GET(request: Request) {
  const params = new URL(request.url).searchParams;
  if (params.get("view") === "selection") {
    return forwardGuidedLearningRequest({
      apiPath: apiPath + "?view=selection", method: "GET", request, responseSchema: FlashcardSelectionSchema,
    });
  }
  if (params.get("view") === "status") {
    return forwardGuidedLearningRequest({
      apiPath: apiPath + "?view=status", method: "GET", request,
      responseSchema: z.object({ now: z.iso.datetime(), nextDueAt: z.iso.datetime().nullable() }),
    });
  }
  const sourceId = params.get("sourceId");
  if (params.get("view") === "catalog") {
    if (!sourceId) return forwardGuidedLearningRequest({
      apiPath: apiPath + "?view=catalog", method: "GET", request, responseSchema: FlashcardCatalogSchema,
    });
    return forwardGuidedLearningRequest({
      apiPath: apiPath + "?view=catalog&sourceId=" + encodeURIComponent(sourceId), method: "GET", request, responseSchema: FlashcardCollectionSchema,
    });
  }
  const enrollment = params.get("enrollmentId");
  const path = enrollment ? apiPath + "?enrollmentId=" + encodeURIComponent(enrollment) : sourceId === null ? apiPath : apiPath + "?sourceId=" + encodeURIComponent(sourceId);
  return forwardGuidedLearningRequest({ apiPath: path, method: "GET", request, responseSchema: FlashcardCollectionSchema });
}
export function POST(request: Request) {
  return forwardGuidedLearningRequest({ apiPath, method: "POST", request, responseSchema: FlashcardResultSchema });
}
