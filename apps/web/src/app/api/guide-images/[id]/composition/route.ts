import { getApiRequestCookie } from "@/lib/server/api-session";
import { getServerEnvironment } from "@/lib/server/env";
import { z } from "zod";

export async function GET(_: Request, context: { params: Promise<{ id: string }> }) {
  const { id } = await context.params;
  if (!z.uuid().safeParse(id).success) return new Response(null, { status: 404 });
  const session = await getApiRequestCookie();
  if (session.status !== "ready") return new Response(null, { status: 401 });
  const result = await fetch(new URL("/v1/guide-images/" + id + "/composition", getServerEnvironment().API_BASE_URL), {
    headers: { Cookie: session.cookie }, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15000),
  });
  return new Response(result.ok ? result.body : null, {
    status: result.status, headers: { "Content-Type": "application/json", "Cache-Control": "private, no-store" },
  });
}
