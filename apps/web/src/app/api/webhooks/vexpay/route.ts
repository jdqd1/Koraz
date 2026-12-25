export async function POST(request: Request) {
  const base = process.env.API_BASE_URL;
  const signature = request.headers.get("vexpay-signature");
  const id = request.headers.get("vexpay-event-id");
  if (!base) return new Response(null,{status:503});
  if (!signature || !id) return new Response(null,{status:400});
  try {
    const reader = request.body?.getReader();
    if (!reader) return new Response(null,{status:400});
    const body = new Uint8Array(65536);
    let length = 0;
    while (true) {
      const part = await reader.read();
      if (part.done) break;
      if (length + part.value.length > body.length) {
        await reader.cancel();
        return new Response(null,{status:413});
      }
      body.set(part.value,length);
      length += part.value.length;
    }
    const upstream = await fetch(new URL("/v1/vexpay/webhook",base),{
      method:"POST",redirect:"error",signal:AbortSignal.timeout(12000),
      headers:{"content-type":"application/json","vexpay-signature":signature,"vexpay-event-id":id},
      body:body.slice(0,length)
    });
    return new Response(null,{status:upstream.status});
  } catch { return new Response(null,{status:503}); }
}
