import "server-only";
import { z } from "zod";
import {
  ContentCatalogResponseSchema,
  ContentItemSchema,
  ContentWorkspaceResponseSchema,
  PracticeLibrarySchema,
  StudyCatalogResponseSchema,
  SubjectCatalogResponseSchema,
  SubjectDetailResponseSchema,
  SubjectStudyCatalogResponseSchema,
  type Subject,
  type SubjectDetailResponse,
  type ContentCatalogResponse,
  type ContentItem,
  type ContentKind,
  type ContentWorkspaceResponse,
  type StudyCatalogKind,
  type StudyCatalogResponse,
  type SubjectStudyCatalogResponse,
} from "@cediah/contracts";
import { summarizeContentItem } from "../study-catalog";
import { getServerEnvironment } from "./env";
import { getApiRequestCookie } from "./api-session";

type ContentApiRequest = {
  body?: unknown;
  cookie?: string;
  headers?: Record<string, string>;
  method: "DELETE" | "GET" | "PATCH" | "POST";
  path: string;
  cachePublic?: boolean;
  timeoutMs?: number;
};

type ContentApiResponse = {
  body: unknown;
  status: number;
  requestId?: string;
  transportError?: "timeout" | "connection";
};

export type PublishedContentResult =
  | { catalog: ContentCatalogResponse; status: "ready" }
  | { status: "unavailable" };

export type PublishedStudyCatalogResult =
  | { catalog: StudyCatalogResponse; status: "ready" }
  | { status: "unavailable" };

export type PublishedContentItemResult =
  | { item: ContentItem; status: "ready" }
  | { status: "not_found" | "unavailable" | "locked" };

export type LastReadGuideResult =
  | { guide: ContentItem | null; status: "ready" }
  | { status: "unavailable" };

export type ContentWorkspaceResult =
  | { status: "anonymous" }
  | { status: "forbidden" }
  | { status: "unavailable" }
  | { status: "ready"; workspace: ContentWorkspaceResponse };

export type SubjectsResult =
  | { status: "ready"; subjects: Subject[] }
  | { status: "unavailable" };

export type SubjectDetailResult =
  | { status: "not_found" | "unavailable" }
  | { status: "ready"; detail: SubjectDetailResponse };

export type SubjectStudyCatalogResult =
  | { status: "not_found" | "unavailable" }
  | { status: "ready"; detail: SubjectStudyCatalogResponse };

const ContentTopicOrderResponseSchema = z.object({
  topicOrder: z.array(z.string().trim().min(1).max(120)).default([]),
  topics: z.array(z.object({
    contentIds: z.array(z.string().uuid()),
    topic: z.string().trim().min(1).max(120),
  })),
});

export type ContentTopicOrderResult =
  | { status: "ready"; order: z.infer<typeof ContentTopicOrderResponseSchema> }
  | { status: "unavailable" };

export function getContentApiError(value: unknown) {
  if (
    value &&
    typeof value === "object" &&
    "error" in value &&
    typeof value.error === "string"
  ) {
    return value.error;
  }

  return "content_unavailable";
}

export function safeContentApiStatus(status: number) {
  return [400, 401, 403, 404, 409, 413, 503].includes(status) ? status : 503;
}

export async function requestContentApi(
  input: ContentApiRequest,
): Promise<ContentApiResponse> {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), input.timeoutMs ?? 6_000);

  try {
    const environment = getServerEnvironment();
    const headers = new Headers({ Accept: "application/json" });
    if (input.cookie) headers.set("Cookie", input.cookie);
    if (input.body !== undefined) headers.set("Content-Type", "application/json");
    for (const [name, value] of Object.entries(input.headers ?? {})) headers.set(name, value);

    const publicCache = input.cachePublic === true && input.method === "GET" && !input.cookie;
    const response = await fetch(new URL(input.path, environment.API_BASE_URL), {
      body: input.body === undefined ? undefined : JSON.stringify(input.body),
      cache: publicCache ? "force-cache" : "no-store",
      ...(publicCache ? { next: { revalidate: 30, tags: ["published-content"] } } : {}),
      headers,
      method: input.method,
      signal: controller.signal,
    });
    const body: unknown = await response
      .json()
      .catch(() => ({ error: "content_unavailable" }));
    const requestId = response.headers.get("x-request-id");
    return { body, status: response.status,
      ...(requestId && /^[a-zA-Z0-9_-]{1,64}$/.test(requestId) ? { requestId } : {}),
      ...(controller.signal.aborted ? { transportError: "timeout" as const } : {}),
    };
  } catch {
    return { body: { error: "content_unavailable" }, status: 503,
      transportError: controller.signal.aborted ? "timeout" : "connection" };
  } finally {
    clearTimeout(timeout);
  }
}

export async function getPublishedContent(input: {
  cachePublic?: boolean;
  kind?: ContentKind;
  limit?: number;
  subjectId?: string;
  sort?: "recent" | "views";
  timeoutMs?: number;
} = {}): Promise<PublishedContentResult> {
  const query = new URLSearchParams();
  if (input.kind) query.set("kind", input.kind);
  if (input.subjectId) query.set("subjectId", input.subjectId);
  if (input.sort) query.set("sort", input.sort);
  query.set("limit", String(input.limit ?? 40));
  const response = await requestContentApi({
    method: "GET",
    path: "/v1/content?" + query.toString(),
    cookie: await contentCookie(),
    timeoutMs: input.timeoutMs,
  });
  if (response.status !== 200) return { status: "unavailable" };

  const catalog = ContentCatalogResponseSchema.safeParse(response.body);
  return catalog.success
    ? { catalog: catalog.data, status: "ready" }
    : { status: "unavailable" };
}

/** Full metadata union for capability projection; errors never become truncated success. */
export async function getAllPublishedStudyCatalog(kind?: StudyCatalogKind): Promise<PublishedStudyCatalogResult> {
  const items = new Map<string, StudyCatalogResponse["items"][number]>();
  let offset = 0;
  while (true) {
    const result = await getPublishedStudyCatalog({ kind, limit: 1_000, offset });
    if (result.status !== "ready") return result;
    for (const item of result.catalog.items) items.set(item.id, item);
    const next = result.catalog.nextOffset;
    if (next === null) return { status: "ready", catalog: { items: [...items.values()], nextOffset: null } };
    // Older API cannot certify that the union is complete.
    if (next === undefined || next <= offset) return { status: "unavailable" };
    offset = next;
  }
}

export async function getPublishedStudyCatalog(input: {
  kind?: StudyCatalogKind;
  limit?: number;
  offset?: number;
  sort?: "recent" | "views";
  timeoutMs?: number;
} = {}): Promise<PublishedStudyCatalogResult> {
  const query = new URLSearchParams();
  if (input.kind) query.set("kind", input.kind);
  if (input.offset !== undefined) query.set("offset", String(input.offset));
  if (input.sort) query.set("sort", input.sort);
  query.set("limit", String(input.limit ?? 500));
  const response = await requestContentApi({
    method: "GET",
    path: "/v1/study/catalog?" + query.toString(),
    cachePublic: true,
    timeoutMs: input.timeoutMs ?? 8_000,
  });
  if (response.status === 200) {
    const catalog = StudyCatalogResponseSchema.safeParse(response.body);
    if (catalog.success) return { catalog: catalog.data, status: "ready" };
  }

  if (input.offset !== undefined) return { status: "unavailable" };
  // Keep the site usable while Render and Vercel roll out independently.
  // The legacy path is intentionally only a fallback because it carries full documents.
  const legacy = await getPublishedContent({
    kind: input.kind,
    limit: Math.min(input.limit ?? 100, 100),
    sort: input.sort,
    timeoutMs: 20_000,
  });
  return legacy.status === "ready"
    ? { catalog: { items: legacy.catalog.items.map(summarizeContentItem) }, status: "ready" }
    : { status: "unavailable" };
}

export async function getPracticeLibrary(query: URLSearchParams) {
  const response = await requestContentApi({ method: "GET", path: `/v1/study/practice?${query}`, cachePublic: true, timeoutMs: 8_000 });
  if (response.status === 404 && query.has("subject") && response.body && typeof response.body === "object" && "error" in response.body && response.body.error === "not_found") return { status: "not_found" } as const;
  const parsed = response.status === 200 ? PracticeLibrarySchema.safeParse(response.body) : null;
  return parsed?.success ? { status: "ready", data: parsed.data } as const : { status: "unavailable" } as const;
}

export async function getContentTopicOrder(subjectId: string): Promise<ContentTopicOrderResult> {
  for (let attempt = 0; attempt < 2; attempt += 1) {
    const response = await requestContentApi({
      cachePublic: false,
      method: "GET",
      path: "/v1/content/topic-order?subjectId=" + encodeURIComponent(subjectId),
      timeoutMs: 20_000,
    });
    if (response.status === 200) {
      const parsed = ContentTopicOrderResponseSchema.safeParse(response.body);
      if (parsed.success) return { status: "ready", order: parsed.data };
    }
    if (attempt === 0) await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return { status: "unavailable" };
}

export async function getSubjects(): Promise<SubjectsResult> {
  const response = await requestContentApi({ method: "GET", path: "/v1/subjects", cachePublic: true });
  if (response.status !== 200) return { status: "unavailable" };
  const parsed = SubjectCatalogResponseSchema.safeParse(response.body);
  return parsed.success ? { status: "ready", subjects: parsed.data.subjects } : { status: "unavailable" };
}

export async function getSubjectContent(slug: string): Promise<SubjectDetailResult> {
  const response = await requestContentApi({
    method: "GET",
    path: "/v1/subjects/" + encodeURIComponent(slug),
    cookie: await contentCookie(),
    // This legacy route still includes complete content documents. New list
    // screens use getSubjectStudyCatalog instead.
    timeoutMs: 20_000,
  });
  if (response.status === 404) return { status: "not_found" };
  if (response.status !== 200) return { status: "unavailable" };
  const detail = SubjectDetailResponseSchema.safeParse(response.body);
  return detail.success ? { status: "ready", detail: detail.data } : { status: "unavailable" };
}

export async function getSubjectStudyCatalog(slug: string): Promise<SubjectStudyCatalogResult> {
  const response = await requestContentApi({
    method: "GET",
    path: "/v1/study/subjects/" + encodeURIComponent(slug),
    cachePublic: true,
    timeoutMs: 8_000,
  });
  if (response.status === 404) return { status: "not_found" };
  if (response.status === 200) {
    const detail = SubjectStudyCatalogResponseSchema.safeParse(response.body);
    if (detail.success) return { status: "ready", detail: detail.data };
  }

  // Deployment-order fallback. Once the API route is live this path is not used.
  const legacySubject = await getSubjectContent(slug);
  if (legacySubject.status !== "ready") return legacySubject;

  const items = legacySubject.detail.items.map(summarizeContentItem);
  return {
    status: "ready",
    detail: {
      items,
      subject: legacySubject.detail.subject,
    },
  };
}

async function contentCookie() {
  const session = await getApiRequestCookie();
  return session.status === "ready" ? session.cookie : undefined;
}

export async function getPaidContentAccess() {
  const response = await requestContentApi({
    method: "GET",
    path: "/v1/me/content-access",
    cookie: await contentCookie(),
    timeoutMs: 2500,
  });
  const access = z.object({ canReadPaid: z.boolean() }).safeParse(response.body);
  return response.status === 200 && access.success ? access.data.canReadPaid : undefined;
}

export async function getPublishedContentItem(
  slug: string,
): Promise<PublishedContentItemResult> {
  const response = await requestContentApi({
    method: "GET",
    path: "/v1/content/" + encodeURIComponent(slug),
    cookie: await contentCookie(),
  });
  if (response.status === 402) return { status: "locked" };
  if (response.status === 404) return { status: "not_found" };
  if (response.status !== 200) return { status: "unavailable" };

  const item = ContentItemSchema.safeParse(response.body);
  return item.success
    ? { item: item.data, status: "ready" }
    : { status: "unavailable" };
}

export async function getLastReadGuide(): Promise<LastReadGuideResult> {
  const session = await getApiRequestCookie();
  if (session.status === "anonymous") return { guide: null, status: "ready" };
  const response = await requestContentApi({
    cookie: session.cookie,
    method: "GET",
    path: "/v1/me/last-read-guide",
  });
  if (response.status !== 200 || !response.body || typeof response.body !== "object" || !("guide" in response.body)) {
    return { status: "unavailable" };
  }
  const parsed = ContentItemSchema.nullable().safeParse(response.body.guide);
  return parsed.success && (parsed.data === null || parsed.data.kind === "guide")
    ? { guide: parsed.data, status: "ready" }
    : { status: "unavailable" };
}

function workspaceResult(response: ContentApiResponse): ContentWorkspaceResult | null {
  if (response.status === 401) return { status: "anonymous" };
  if (response.status === 403) return { status: "forbidden" };
  if (response.status !== 200) return null;
  const workspace = ContentWorkspaceResponseSchema.safeParse(response.body);
  return workspace.success
    ? { status: "ready", workspace: workspace.data }
    : null;
}

export async function getContentWorkspace(): Promise<ContentWorkspaceResult> {
  const session = await getApiRequestCookie();
  if (session.status === "anonymous") return { status: "anonymous" };

  // The index carries only the metadata needed by the publication list and taxonomy UI.
  // Full rich documents are fetched lazily when an editor item is opened.
  const indexed = await requestContentApi({
    cookie: session.cookie,
    method: "GET",
    path: "/v1/editor/content-index",
    timeoutMs: 8_000,
  });
  const indexedResult = workspaceResult(indexed);
  if (indexedResult) return indexedResult;

  // Deployment-order fallback: keep the editor functional while the API rollout catches up.
  const legacy = await requestContentApi({
    cookie: session.cookie,
    method: "GET",
    path: "/v1/editor/content",
    timeoutMs: 20_000,
  });
  return workspaceResult(legacy) ?? { status: "unavailable" };
}
