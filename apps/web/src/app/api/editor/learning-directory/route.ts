import { LearningDirectorySchema } from "@cediah/contracts";
import { z } from "zod";
import { forwardEditorContentRequest, noStoreContentJson, readContentJson } from "@/lib/server/editor-content-route";

const path = "/v1/editor/learning-directory";

export function GET(request: Request) {
  const query = new URL(request.url).searchParams;
  return forwardEditorContentRequest({ method: "GET", path: query.size ? path + "?" + query : path, responseSchema: LearningDirectorySchema });
}

export async function POST(request: Request) {
  const parsed = await readContentJson(request);
  if (parsed.status === "invalid") return noStoreContentJson({ error: "invalid_directory" }, 400);
  return forwardEditorContentRequest({ method: "POST", path, body: parsed.body, responseSchema: z.object({ id: z.uuid() }) });
}
