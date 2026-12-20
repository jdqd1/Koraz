import { getApiRequestCookie } from "@/lib/server/api-session";
import { getServerEnvironment } from "@/lib/server/env";

export async function POST(request: Request) {
  const session = await getApiRequestCookie();
  if (session.status !== "ready") return new Response(null, { status: 401 });
  const type = request.headers.get("content-type") ?? "";
  if (type !== "application/json" && !/^image\/(jpeg|webp|png)$/.test(type)) return new Response(null, { status: 415 });
  const length = Number(request.headers.get("content-length"));
  if (!length || length > (type === "application/json" ? 12 : 8) * 1024 ** 2) return new Response(null, { status: 413 });
  if (request.headers.get("sec-fetch-site") === "cross-site") return new Response(null, { status: 403 });
  const result = await fetch(new URL("/v1/guide-images", getServerEnvironment().API_BASE_URL), {
    method: "POST",
    body: request.body,
    duplex: "half",
    headers: { Cookie: session.cookie, "Content-Type": type, "Content-Length": String(length) },
    cache: "no-store",
    redirect: "error",
    signal: AbortSignal.timeout(30000),
  } as RequestInit);
  return new Response(result.ok ? result.body : null, {
    status: result.status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" },
  });
}
