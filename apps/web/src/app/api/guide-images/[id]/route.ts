import { getApiRequestCookie } from "@/lib/server/api-session";
import { getServerEnvironment } from "@/lib/server/env";
import { z } from "zod";

export async function GET(request: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
  const session = await getApiRequestCookie();
  const url = new URL("/v1/guide-images/" + id, getServerEnvironment().API_BASE_URL);
  if (new URL(request.url).searchParams.get("size") === "small") url.searchParams.set("size", "small");
  const result = await fetch(url, {
    headers: session.status === "ready" ? { Cookie: session.cookie } : {},
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!result.ok || result.headers.get("content-type") !== "image/webp") return new Response(null, { status: 404 });
  return new Response(result.body, { headers: {
    "Content-Type": "image/webp",
    "X-Content-Type-Options": "nosniff",
    "Cache-Control": result.headers.get("cache-control") ?? "private, no-store",
  } });
}
