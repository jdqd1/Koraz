import { createServer } from "node:http";
import { once } from "node:events";
import { expect, it, vi } from "vitest";
import { POST } from "../app/api/guide-images/route";
import { GET } from "../app/api/guide-images/[id]/route";

const api = vi.hoisted(() => ({ API_BASE_URL: "" }));
vi.mock("@/lib/server/env", () => ({ getServerEnvironment: () => api }));
vi.mock("@/lib/server/api-session", () => ({
  getApiRequestCookie: async () => ({ status: "ready", cookie: "session=fixture" }),
}));

it("forwards binary images and preserves private caching for drafts", async () => {
  const id = "7927c987-fd60-427b-826e-2ff05571b91e";
  const bytes = new Uint8Array([255, 216, 0, 255, 217]);
  const server = createServer(async (req, res) => {
    if (req.headers.cookie !== "session=fixture") return res.writeHead(403).end();
    if (req.url === "/v1/guide-images" && req.method === "POST") {
      const chunks = [];
      for await (const chunk of req) chunks.push(chunk);
      if (Buffer.concat(chunks).equals(bytes)) return res.writeHead(201).end("{}");
    }
    if (req.url === "/v1/guide-images/" + id + "?size=small") {
      return res.writeHead(200, { "Content-Type": "image/webp", "Cache-Control": "private, no-store" }).end(bytes);
    }
    res.writeHead(400).end();
  });
  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Missing test port");
    api.API_BASE_URL = "http://127.0.0.1:" + address.port;
    const url = "https://koraz.example/api/guide-images";
    const headers = { "Content-Type": "image/jpeg", "Content-Length": String(bytes.length) };
    const result = await POST(new Request(url, { method: "POST", headers, body: bytes }));
    expect(result.status).toBe(201);
    await result.text();
    const image = await GET(new Request(url + "/" + id + "?size=small"), { params: Promise.resolve({ id }) });
    expect(image.headers.get("cache-control")).toBe("private, no-store");
    expect(new Uint8Array(await image.arrayBuffer())).toEqual(bytes);
  } finally {
    server.close();
  }
});
