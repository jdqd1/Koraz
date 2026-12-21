import { getCanonicalSiteUrl } from "@/lib/site-url";

export async function POST(request: Request) {
  const origin = request.headers.get("origin");
  if (origin !== getCanonicalSiteUrl().origin || request.headers.get("x-koraz-checkout") !== "1")
    return new Response(null,{status:403});
  const cookie = request.headers.get("cookie");
  if (!cookie) return new Response(null,{status:401});
  const base = process.env.API_BASE_URL;
  if (!base) return new Response(null,{status:503});
  try {
    const reader = request.body?.getReader();
    if (!reader) return new Response(null,{status:400});
    const payload = new Uint8Array(1024);
    let length = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (length + part.value.length > payload.length) {
        await reader.cancel();
        return new Response(null,{status:413});
      }
      payload.set(part.value,length);
      length += part.value.length;
    }
    const result = await fetch(new URL("/v1/vexpay",base),{
      method:"POST", cache:"no-store", redirect:"error", signal:AbortSignal.timeout(12000),
      headers:{cookie,"content-type":"application/json","x-koraz-checkout":"1"},
      body:payload.slice(0,length)
    });
    return new Response(result.ok ? result.body : null,{status:result.status,
      headers:{"Content-Type":"application/json","Cache-Control":"private, no-store"}});
  } catch { return new Response(null,{status:503}); }
}
