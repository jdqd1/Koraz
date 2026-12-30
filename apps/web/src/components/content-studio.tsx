"use client";
import { GuideStorage } from "./guide-storage";

import type { FormEvent } from "react";
import { useEffect, useEffectEvent, useMemo, useRef, useState } from "react";
import {
  Archive,
  ArrowsDownUp,
  CheckCircle,
  DotsThree,
  Tag,
  CaretDown,
  CaretLeft,
  CaretRight,
  CardsThree,
  Compass,
  GraduationCap,
  MagnifyingGlass,
  NotePencil,
  Notebook,
  PlayCircle,
  Plus,
  Question,
  Trash,
  TrayArrowUp,
  X,
} from "@phosphor-icons/react";
import dynamic from "next/dynamic";
import {
  ContentItemSchema,
  ensureFlashcardIdentity,
  ensureQuestionIdentity,
  normalizeContentLearningIdentity,
  SubjectSchema,
  type ContentDraft,
  type ContentItem,
  type ContentKind,
  type RichTextDocument,
  type RichTextNode,
  type Subject,
  type ContentStatus,
  type ContentTopic,
  type ContentWorkspaceResponse,
} from "@cediah/contracts";
import { AppShell, useCollapsedSidebar } from "./app-shell";
import { isPublishedPermittedDraftUpdate } from "@/lib/content-editing";
import { uniqueRegions } from "@/lib/content-regions";
import { useEditorPublicationIndex } from "@/lib/use-editor-publication-index";
import { QuizPanel } from "./quiz-panel";
import { quizFieldIssue, type QuizFieldIssue } from "@/lib/question-answer";
import { TopicSelector } from "./topic-selector";
import { StudioConfirmDialog } from "./studio-confirm-dialog";
import { StudioNameDialog } from "./studio-name-dialog";
import { PlatformToast, type PlatformNotice } from "./platform-toast";

const GuideEditorScreen = dynamic(
  () => import("./guide-editor-screen").then((module) => module.GuideEditorScreen),
  {
    loading: () => (
      <div className="guide-editor-module-loading" role="status">
        <span className="route-loading-indicator" aria-hidden="true" />
        Preparando el editor de guía…
      </div>
    ),
    ssr: false,
  },
);

type Props = { initialWorkspace: ContentWorkspaceResponse; requestedId?: string };
type GuideItem = Extract<ContentItem, { kind: "guide" }>;
type QuizFocusRequest = { issue: QuizFieldIssue; sequence: number };
type TargetStatus = Exclude<ContentStatus, "draft">;
type Base = Pick<
  ContentDraft,
  "estimatedMinutes" | "featured" | "slug" | "subjectIds" | "summary" | "title" | "topic"
  | "catalogVisibility" | "requiresSubscription"
>;

const kinds: { label: string; value: ContentKind }[] = [
  { label: "Guía", value: "guide" },
  { label: "Cuestionario", value: "quiz" },
  { label: "Flashcards", value: "flashcards" },
  { label: "Tema", value: "topic" },
];

const kindIcons: Record<ContentKind, typeof PlayCircle> = {
  flashcards: CardsThree,
  guide: Notebook,
  quiz: Question,
  topic: Compass,
};

const statuses: { label: string; value: ContentStatus }[] = [
  { label: "Borrador", value: "draft" },
  { label: "En revisión", value: "in_review" },
  { label: "Cambios solicitados", value: "changes_requested" },
  { label: "Aprobado", value: "approved" },
  { label: "Publicado", value: "published" },
  { label: "Archivado", value: "archived" },
];

const errors: Record<string, string> = {
  content_conflict: "No se completó la acción porque el contenido cambió o el enlace ya está en uso. Actualiza la página y, si persiste, cambia el título o el slug antes de guardar.",
  content_not_publishable: "El contenido todavía no cumple los requisitos de publicación. Completa los elementos pendientes indicados en la preparación del contenido y vuelve a intentarlo.",
  content_unavailable: "El servicio editorial no respondió correctamente. Comprueba tu conexión, actualiza la página y vuelve a intentarlo.",
  forbidden: "Tu cuenta no tiene permiso para realizar esta acción. Solicita acceso a coordinación o administración.",
  identity_unavailable: "No pudimos validar tu sesión. Vuelve a iniciar sesión y repite la acción.",
  invalid_content: "Hay campos obligatorios vacíos o con un formato no válido. Revisa los campos señalados y sus límites antes de guardar.",
  invalid_content_asset: "El archivo no cumple los requisitos de formato o tamaño. Selecciona un archivo compatible y vuelve a intentarlo.",
  invalid_content_transition: "No se puede aplicar ese cambio desde el estado actual. Guarda primero y sigue el orden de revisión, aprobación y publicación.",
  not_found: "El contenido ya no existe o no está disponible para tu cuenta. Actualiza la página o solicita acceso a administración.",
  unauthorized: "Tu sesión terminó. Inicia sesión de nuevo para continuar.",
  invalid_subject: "El nombre de la materia está vacío o no es válido. Escribe un nombre más corto y vuelve a intentarlo.",
  subject_conflict: "Ya existe una materia con ese nombre. Selecciona la existente o utiliza un nombre distinto.",
};

function labelOf<T extends string>(options: { label: string; value: T }[], value: T) {
  return options.find((option) => option.value === value)?.label ?? value;
}

function slugify(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

function normalizeSearch(value: string) {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase("es");
}

function topicsForSubjects(
  items: ContentItem[],
  taxonomyTopics: ContentTopic[],
  subjectIds: readonly string[],
  requireEverySubject: boolean,
) {
  if (subjectIds.length === 0) return [];
  const selected = new Set(subjectIds);
  const matchesSubjects = (candidateSubjectIds: readonly string[]) =>
    requireEverySubject
      ? subjectIds.every((id) => candidateSubjectIds.includes(id))
      : candidateSubjectIds.some((id) => selected.has(id));
  return uniqueRegions([
    ...taxonomyTopics
      .filter((topic) => matchesSubjects(topic.subjectIds))
      .map((topic) => topic.name),
    ...items
      .filter((current) => matchesSubjects(current.subjectIds))
      .flatMap((current) => current.content.regions.length > 0
        ? current.content.regions
        : [current.topic]),
  ])
    .sort((left, right) => left.localeCompare(right, "es"));
}

function summaryFromText(value: string) {
  const compact = value.replace(/\s+/g, " ").trim();
  return compact.length > 280 ? compact.slice(0, 277).trimEnd() + "…" : compact;
}

function richTextNodeHasBody(node: RichTextNode, insideHeading = false): boolean {
  const nextInsideHeading = insideHeading || node.type === "heading";
  if (node.type === "text") return !nextInsideHeading && node.text.trim().length > 0;
  if ("content" in node && node.content) {
    return node.content.some((child) => richTextNodeHasBody(child, nextInsideHeading));
  }
  return false;
}

function richTextDocumentHasBody(document: RichTextDocument | null): boolean {
  return Boolean(document?.content.some((node) => richTextNodeHasBody(node)));
}

function prepareDraft(draft: ContentDraft): ContentDraft {
  const slug = draft.slug || slugify(draft.title) || `contenido-${Date.now().toString(36)}`;
  const regions = uniqueRegions(
    draft.content.regions.length > 0 ? draft.content.regions : [draft.topic],
  );
  const topic = regions[0] ?? draft.topic;

  return {
    ...draft,
    slug,
    subjectIds: Array.from(new Set(draft.subjectIds)),
    topic,
    content: { ...draft.content, regions },
  } as ContentDraft;
}

function emptyDraft(kind: ContentKind, seed: Partial<Base> = {}): ContentDraft {
  const base: Base = {
    requiresSubscription: kind !== "topic",
    catalogVisibility: "catalog",
    estimatedMinutes: null,
    featured: false,
    slug: "",
    summary: "",
    subjectIds: [],
    title: "",
    topic: "",
    ...seed,
  };

  if (kind === "guide") {
    return {
      ...base,
      kind,
      content: {
        document: null,
        keyPoints: [],
        quiz: { questions: [] },
        regions: [],
        sections: [],
      },
    };
  }
  if (kind === "quiz") {
    const question = ensureQuestionIdentity(
      { correctOptionIndex: 0, explanation: "", options: ["", ""], prompt: "" },
      () => crypto.randomUUID(),
    ).value;
    return {
      ...base,
      kind,
      content: {
        questions: [question],
        regions: [],
      },
    };
  }
  if (kind === "flashcards") {
    const card = ensureFlashcardIdentity(
      { back: "", front: "" },
      () => crypto.randomUUID(),
    ).value;
    return { ...base, kind, content: { cards: [card], regions: [] } };
  }
  return { ...base, kind: "topic", content: { introduction: "", objectives: [], regions: [] } };
}

function itemDraft(item: ContentItem): ContentDraft {
  const draft = structuredClone(item) as unknown as Record<string, unknown>;
  for (const key of [
    "asset",
    "authorUserId",
    "createdAt",
    "id",
    "publishedAt",
    "status",
    "updatedAt",
  ]) {
    delete draft[key];
  }
  return normalizeContentLearningIdentity(
    draft as ContentDraft,
    () => crypto.randomUUID(),
  ).value;
}

async function json<T>(url: string, init: RequestInit = {}) {
  const headers = new Headers(init.headers);
  if (init.body !== undefined) headers.set("Content-Type", "application/json");
  const response = await fetch(url, { ...init, cache: "no-store", headers });
  const body: unknown = await response
    .json()
    .catch(() => ({ error: "content_unavailable" }));

  if (!response.ok) {
    const code =
      body && typeof body === "object" && "error" in body && typeof body.error === "string"
        ? body.error
        : "content_unavailable";
    throw new Error(errors[code] ?? `No fue posible completar la acción (${response.status}).`);
  }
  return body as T;
}

async function contentItemJson(url: string, init: RequestInit = {}) {
  const parsed = ContentItemSchema.safeParse(await json<unknown>(url, init));
  if (!parsed.success) throw new Error(errors.content_unavailable);
  return parsed.data;
}

function onlySubjectAssignmentChanged(current: ContentDraft, baseline: ContentDraft) {
  if (JSON.stringify(current.subjectIds) === JSON.stringify(baseline.subjectIds)) return false;
  const currentWithoutSubjects = { ...current, subjectIds: [] };
  const baselineWithoutSubjects = { ...baseline, subjectIds: [] };
  return JSON.stringify(currentWithoutSubjects) === JSON.stringify(baselineWithoutSubjects);
}

function missingGuideContent(draft: ContentDraft) {
  if (draft.kind !== "guide") return [];
  const missing: string[] = [];
  const hasDocument = richTextDocumentHasBody(draft.content.document) ||
    (draft.content.sections.length > 0 && draft.content.sections.every(
      (section) => section.heading.trim() && section.body.trim(),
    ));
  const hasKeyPoints = draft.content.keyPoints.length > 0 &&
    draft.content.keyPoints.every((point) => point.trim());
  const validQuestions = draft.content.quiz.questions.every(
    (question, index) => !quizFieldIssue(question, index),
  );

  if (!hasDocument) missing.push("contenido de la guía");
  if (!hasKeyPoints) missing.push("puntos clave");
  if (!validQuestions) missing.push("preguntas completas");
  if (draft.content.cards?.some(card => !card.front.trim() || !card.back.trim())) missing.push("frente y reverso de las flashcards");
  return missing;
}
function workflow(
  item: ContentItem,
  capabilities: ContentWorkspaceResponse["capabilities"],
): { label: string; status: TargetStatus; tone: string }[] {
  if (item.status === "draft" || item.status === "changes_requested") {
    return capabilities.canCreate || capabilities.canEditAll
      ? [{ label: "Enviar a revisión", status: "in_review", tone: "primary" }]
      : [];
  }
  if (item.status === "in_review" && capabilities.canReview) {
    return [
      { label: "Solicitar cambios", status: "changes_requested", tone: "warning" },
      { label: "Aprobar", status: "approved", tone: "success" },
    ];
  }
  if (item.status === "approved" && capabilities.canPublish) {
    return [{ label: "Publicar", status: "published", tone: "success" }];
  }
  if (item.status === "published" && capabilities.canPublish) {
    return [{ label: "Archivar", status: "archived", tone: "danger" }];
  }
  if (item.status === "archived" && capabilities.canPublish) {
    return [{ label: "Desarchivar", status: "published", tone: "primary" }];
  }
  return [];
}

function StringList({
  label,
  max,
  showLabel = true,
  values,
  onChange,
}: {
  label: string;
  max: number;
  showLabel?: boolean;
  values: string[];
  onChange: (values: string[]) => void;
}) {
  return (
    <div className="studio-list-editor">
      {showLabel && <strong>{label}</strong>}
      {values.map((value, index) => (
        <div className="studio-inline-row" key={index}>
          <input
            aria-label={`${label} ${index + 1}`}
            maxLength={500}
            required
            value={value}
            onChange={(event) =>
              onChange(values.map((current, position) => (position === index ? event.target.value : current)))
            }
          />
          <button
            aria-label={`Eliminar ${label.toLowerCase()} ${index + 1}`}
            type="button"
            onClick={() => onChange(values.filter((_, position) => position !== index))}
          >
            <Trash size={16} />
          </button>
        </div>
      ))}
      <button
        className="studio-add"
        disabled={values.length >= max}
        type="button"
        onClick={() => onChange([...values, ""])}
      >
        <Plus size={16} /> Añadir
      </button>
    </div>
  );
}

function TypeEditor({
  focusRequest,
  draft,
  onChange,
}: {
  draft: ContentDraft;
  focusRequest: QuizFocusRequest | null;
  onChange: (draft: ContentDraft) => void;
}) {
  if (draft.kind === "guide") return null;
  if (draft.kind === "quiz") {
    return (
      <div className="studio-type-editor">
        <QuizPanel
          key={focusRequest?.sequence ?? 0}
          focusIssue={focusRequest?.issue}
          requireQuestion
          disabled={false}
          questions={draft.content.questions}
          onChange={(questions) => onChange({ ...draft, content: { ...draft.content, questions } })}
        />
      </div>
    );
  }

  if (draft.kind === "flashcards") {
    return (
      <section className="studio-type-editor">
        <h4>Tarjetas de estudio</h4>
        <div className="studio-card-grid">
          {draft.content.cards.map((card, index) => (
            <article className="studio-repeater" key={index}>
              <header>
                <strong>Tarjeta {index + 1}</strong>
                <button
                  aria-label={`Eliminar tarjeta ${index + 1}`}
                  disabled={draft.content.cards.length === 1}
                  type="button"
                  onClick={() =>
                    onChange({
                      ...draft,
                      content: { ...draft.content, cards: draft.content.cards.filter((_, position) => position !== index) },
                    })
                  }
                >
                  <Trash size={16} />
                </button>
              </header>
              {(["front", "back"] as const).map((side) => (
                <label className="studio-field" key={side}>
                  <span>{side === "front" ? "Frente" : "Reverso"}</span>
                  <textarea
                    required
                    maxLength={side === "front" ? 2000 : 4000}
                    rows={side === "front" ? 3 : 4}
                    value={card[side]}
                    onChange={(event) =>
                      onChange({
                        ...draft,
                        content: {
                          ...draft.content,
                          cards: draft.content.cards.map((current, position) =>
                            position === index ? { ...current, [side]: event.target.value } : current,
                          ),
                        },
                      })
                    }
                  />
                </label>
              ))}
            </article>
          ))}
        </div>
        <button
          className="studio-add"
          disabled={draft.content.cards.length >= 500}
          type="button"
          onClick={() =>
            onChange({
              ...draft,
              content: {
                ...draft.content,
                cards: [
                  ...draft.content.cards,
                  ensureFlashcardIdentity(
                    { back: "", front: "" },
                    () => crypto.randomUUID(),
                  ).value,
                ],
              },
            })
          }
        >
          <Plus size={16} /> Añadir tarjeta
        </button>
      </section>
    );
  }

  return (
    <section className="studio-type-editor">
      <h4>Contenido del tema</h4>
      <label className="studio-field">
        <span>Contenido</span>
        <textarea
          required
          maxLength={20000}
          rows={7}
          value={draft.content.introduction}
          onChange={(event) =>
            onChange({
              ...draft,
              summary: summaryFromText(event.target.value),
              content: { ...draft.content, introduction: event.target.value },
            })
          }
        />
      </label>
      <StringList
        label="Objetivos"
        max={30}
        values={draft.content.objectives}
        onChange={(objectives) =>
          onChange({ ...draft, content: { ...draft.content, objectives } })
        }
      />
    </section>
  );
}

function StudioSidebarPreference() {
  useCollapsedSidebar("publishing");
  return null;
}

export function ContentStudio({ initialWorkspace, requestedId }: Props) {
  const [items, setItems] = useState(initialWorkspace.items);
  const [subjects, setSubjects] = useState(initialWorkspace.subjects);
  const [draft, setDraft] = useState<ContentDraft | null>(null);
  const [newSubjectName, setNewSubjectName] = useState("");
  const [subjectCreateOpen, setSubjectCreateOpen] = useState(false);
  const [subjectRenameTarget, setSubjectRenameTarget] = useState<Subject | null>(null);
  const [subjectRenameName, setSubjectRenameName] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [isNew, setIsNew] = useState(false);
  const [query, setQuery] = useState("");
  const [kindFilter, setKindFilter] = useState<"all" | ContentKind>("all");
  const [order, setOrder] = useState("recent");
  const [subjectFilter, setSubjectFilter] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | ContentStatus>("all");
  const [busy, setBusy] = useState<string | null>(requestedId ? "open" : null);
  const [notice, setNotice] = useState<PlatformNotice | null>(null);
  const [quizFocus, setQuizFocus] = useState<QuizFocusRequest | null>(null);
  const [guideEditing, setGuideEditing] = useState(false);
  const [archiveTarget, setArchiveTarget] = useState<ContentItem | null>(null);
  const [quickId, setQuickId] = useState<string | null>(null);
  const [indexRevision, setIndexRevision] = useState(0);
  const [publicationsCollapsed, setPublicationsCollapsed] = useState(false);
  const guideEntryDraftRef = useRef<ContentDraft | null>(null);
  const capabilities = initialWorkspace.capabilities;
  const isAdministrator = initialWorkspace.roles.includes("administrator");
  const item = editingId ? items.find((current) => current.id === editingId) : undefined;
  const topicSuggestions = useMemo(
    () => topicsForSubjects(
      items,
      initialWorkspace.topics,
      draft?.subjectIds ?? [],
      !capabilities.canManageTaxonomy,
    ),
    [capabilities.canManageTaxonomy, draft?.subjectIds, initialWorkspace.topics, items],
  );
  const {
    hasMorePublications,
    loadMorePublications,
    publicationCount,
    publicationIndexBusy,
    publicationIndexError,
    visibleItems: publications,
  } = useEditorPublicationIndex({
    revision: indexRevision,
    loadAll: order !== "recent",
    initialWorkspace,
    items,
    kindFilter,
    query,
    statusFilter,
    subjectFilter,
  });

  const subjectNames = useMemo(() => {
    const names = new Map(subjects.map(({ id, name }) => [id, name]));
    return new Map(publications.map(({ id, subjectIds }) => [
      id,
      subjectIds.map((key) => names.get(key) ?? "").filter(Boolean).sort((a, b) => a.localeCompare(b, "es")).join(", "),
    ]));
  }, [publications, subjects]);

  const visibleItems = useMemo(() => {
    if (order === "recent") return publications;
    const compare = new Intl.Collator("es", { numeric: true, sensitivity: "base" }).compare;
    if (order === "asc" || order === "desc") {
      const direction = order === "asc" ? 1 : -1;
      return [...publications].sort((a, b) => direction * compare(a.title, b.title));
    }
    const key = (item: ContentItem) => order === "subject" ? subjectNames.get(item.id) || "" : item.topic;
    return [...publications].sort((a, b) =>
      Number(!key(a)) - Number(!key(b)) || compare(key(a), key(b)) || compare(a.title, b.title)
    );
  }, [publications, order, subjectNames]);

  const editable =
    Boolean(draft) &&
    (draft?.kind !== "topic" || capabilities.canManageTaxonomy) &&
    (isNew
      ? capabilities.canCreate
      : Boolean(
          item &&
            (capabilities.canEditAll ||
              (capabilities.canCreate &&
                (item.status === "draft" || item.status === "changes_requested"))),
        ));
  const draftBaseline = draft
    ? isNew
      ? emptyDraft(draft.kind)
      : item
        ? itemDraft(item)
        : null
    : null;
  const hasUnsavedChanges = Boolean(
    draft &&
      (!draftBaseline ||
        JSON.stringify(draft) !== JSON.stringify(draftBaseline)),
  );

  const subjectOnlyAssignment = Boolean(
    !isNew &&
    item &&
    draft &&
    draftBaseline &&
    (item.status === "published" || item.status === "archived") &&
    onlySubjectAssignmentChanged(draft, draftBaseline),
  );
  const publishedPermittedUpdate = Boolean(
    !isNew &&
    item?.status === "published" &&
    draft &&
    draftBaseline &&
    isPublishedPermittedDraftUpdate(draft, draftBaseline),
  );
  function confirmDiscard() {
    return (
      !hasUnsavedChanges ||
      window.confirm("Hay cambios sin guardar. ¿Quieres descartarlos?")
    );
  }

  function resetFeedback() {
    setQuizFocus(null);
    setNotice(null);
    setArchiveTarget(null);
    setNewSubjectName("");
    setSubjectCreateOpen(false);
    setSubjectRenameTarget(null);
    setSubjectRenameName("");
  }

  function upsert(current: ContentItem) {
    setItems((existing) => [current, ...existing.filter((value) => value.id !== current.id)]);
  }

  function showPublication(ready: ContentItem, direct: boolean) {
    const next = itemDraft(ready);
    upsert(ready);
    setDraft(next);
    setEditingId(ready.id);
    setIsNew(false);
    resetFeedback();
    if (ready.kind === "guide") {
      guideEntryDraftRef.current = structuredClone(next);
    }
    if (window.matchMedia("(max-width: 760px)").matches) {
      setPublicationsCollapsed(true);
    }
    setGuideEditing(direct);
  }

  async function open(current: ContentItem, editContent = false) {
    if (busy) return;
    if (!isNew && current.id === editingId) return;
    if (!confirmDiscard()) return;

    setBusy(editContent ? `edit-${current.id}` : "open");
    setNotice(null);
    try {
      const loaded = await contentItemJson(`/api/editor/content/${encodeURIComponent(current.id)}`);
      if (loaded.id !== current.id) throw new Error(errors.content_unavailable);
      const direct = editContent && loaded.kind === "guide";
      const ready = direct ? await archiveForEditing(loaded) : loaded;
      showPublication(ready, direct);
      if (direct && loaded.status === "published") {
        setNotice({ text: "Guía archivada automáticamente para editarla.", tone: "success" });
      }
    } catch (error) {
      setNotice({
        text: error instanceof Error
          ? error.message
          : "No se pudo cargar esta publicación. Comprueba tu conexión y vuelve a intentarlo.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  // Links from a route open the publication settings only. Going straight to
  // guide editing would archive the published material.
  const showRequested = useEffectEvent((item: ContentItem) => showPublication(item, false));
  useEffect(() => {
    if (!requestedId) return;
    const request = new AbortController();
    const { signal } = request;
    void contentItemJson(`/api/editor/content/${encodeURIComponent(requestedId)}`, { signal })
      .then(item => {
        if (signal.aborted) return;
        if (item.id !== requestedId) throw new Error(errors.content_unavailable);
        showRequested(item);
      })
      .catch(() => {
        if (!signal.aborted) setNotice({ text: "No se pudo abrir la publicación vinculada.", tone: "error" });
      })
      .finally(() => { if (!signal.aborted) setBusy(null); });
    return () => request.abort();
  }, [requestedId]);

  function create(kind: ContentKind = "guide") {
    if (busy) return;
    if (!confirmDiscard()) return;
    const next = emptyDraft(kind);
    setDraft(next);
    if (kind === "guide") {
      guideEntryDraftRef.current = structuredClone(next);
      setGuideEditing(true);
    }
    setEditingId(null);
    setIsNew(true);
    resetFeedback();
  }

  async function archiveForEditing(guide: GuideItem): Promise<GuideItem> {
    if (guide.status !== "published") return guide;
    if (!capabilities.canPublish) {
      throw new Error("No puedes editar esta guía publicada porque tu cuenta no tiene permiso para archivarla.");
    }
    const archived = await contentItemJson(
      `/api/editor/content/${encodeURIComponent(guide.id)}/transition`,
      { body: JSON.stringify({ status: "archived" }), method: "POST" },
    );
    if (archived.id !== guide.id || archived.kind !== "guide" || archived.status !== "archived") {
      throw new Error(errors.content_unavailable);
    }
    return archived;
  }

  async function openGuideEditor() {
    if (draft?.kind !== "guide" || busy) return;
    setNotice(null);
    if (item?.status === "published" && !(await prepareGuideEdit())) return;
    guideEntryDraftRef.current = structuredClone(draft);
    setGuideEditing(true);
  }

  function leaveGuideEditor(discard: boolean) {
    setQuizFocus(null);
    if (discard && isNew && draft?.kind === "guide") {
      setDraft(null);
      setEditingId(null);
      setIsNew(false);
      setGuideEditing(false);
      guideEntryDraftRef.current = null;
      resetFeedback();
      return;
    }
    if (discard && guideEntryDraftRef.current) {
      setDraft(structuredClone(guideEntryDraftRef.current));
    }
    setGuideEditing(false);
    guideEntryDraftRef.current = null;
  }

  function close() {
    if (busy || !confirmDiscard()) return;
    setDraft(null);
    setEditingId(null);
    setIsNew(false);
    setGuideEditing(false);
    resetFeedback();
  }

  async function createSubject() {
    const name = newSubjectName.trim();
    if (!name || !editable || !capabilities.canManageTaxonomy || busy) return;
    setBusy("subject");
    setNotice(null);
    try {
      const response = await json<{ subject: unknown }>("/api/editor/subjects", {
        body: JSON.stringify({ name }),
        method: "POST",
      });
      const parsed = SubjectSchema.safeParse(response.subject);
      if (!parsed.success) throw new Error(errors.content_unavailable);
      setSubjects((current) =>
        [...current.filter((subject) => subject.id !== parsed.data.id), parsed.data]
          .sort((left, right) => left.name.localeCompare(right.name, "es")),
      );
      setDraft((current) =>
        current
          ? { ...current, subjectIds: Array.from(new Set([...current.subjectIds, parsed.data.id])) }
          : current,
      );
      setNewSubjectName("");
      setSubjectCreateOpen(false);
      setNotice({ text: `Materia “${parsed.data.name}” creada y seleccionada.`, tone: "success" });
    } catch (error) {
      setNotice({
        text: error instanceof Error ? error.message : "No fue posible crear la materia.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  async function renameSubject() {
    const subject = subjectRenameTarget;
    const name = subjectRenameName.trim();
    if (!subject || !name || !capabilities.canManageTaxonomy || busy) return;
    if (name === subject.name) {
      setSubjectRenameTarget(null);
      setSubjectRenameName("");
      return;
    }

    setBusy("subject-rename");
    setNotice(null);
    try {
      const response = await json<{ subject: unknown }>(
        `/api/editor/subjects/${encodeURIComponent(subject.id)}`,
        {
          body: JSON.stringify({ name }),
          method: "PATCH",
        },
      );
      const parsed = SubjectSchema.safeParse(response.subject);
      if (!parsed.success) throw new Error(errors.content_unavailable);
      setSubjects((current) =>
        current
          .map((value) => value.id === parsed.data.id ? parsed.data : value)
          .sort((left, right) => left.name.localeCompare(right.name, "es")),
      );
      setSubjectRenameTarget(null);
      setSubjectRenameName("");
      setNotice({
        text: `Materia “${subject.name}” renombrada a “${parsed.data.name}”.`,
        tone: "success",
      });
    } catch (error) {
      setNotice({
        text: error instanceof Error ? error.message : "No fue posible editar el nombre de la materia.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  async function removeSubject(subject: Subject) {
    if (!capabilities.canManageTaxonomy || busy) return;
    const resourceLabel = subject.contentCount === 1
      ? "1 publicación dejará de estar clasificada en ella"
      : `${subject.contentCount} publicaciones dejarán de estar clasificadas en ella`;
    const confirmed = window.confirm(
      `¿Eliminar la materia “${subject.name}”?\n\n${resourceLabel}. Las publicaciones no se eliminarán. Esta acción no se puede deshacer.`,
    );
    if (!confirmed) return;

    setBusy(`subject-delete-${subject.id}`);
    setNotice(null);
    try {
      const deleted = await json<{ id: string }>(
        `/api/editor/subjects/${encodeURIComponent(subject.id)}`,
        { method: "DELETE" },
      );
      if (deleted.id !== subject.id) throw new Error(errors.content_unavailable);

      if (subjectFilter === subject.id) setSubjectFilter("");
      setSubjects((current) => current.filter((value) => value.id !== subject.id));
      setItems((current) => current.map((value) => ({
        ...value,
        subjectIds: value.subjectIds.filter((id) => id !== subject.id),
      })) as ContentItem[]);
      setDraft((current) => current
        ? { ...current, subjectIds: current.subjectIds.filter((id) => id !== subject.id) } as ContentDraft
        : current);
      setNotice({ text: `Materia “${subject.name}” eliminada. El contenido se conservó.`, tone: "success" });
    } catch (error) {
      setNotice({
        text: error instanceof Error ? error.message : "No fue posible eliminar la materia.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }
  async function save(event?: FormEvent): Promise<boolean> {
    event?.preventDefault();
    if (!draft || !editable || busy) return false;
    if (!hasUnsavedChanges) return true;
    if (
      item &&
      !isNew &&
      ((item.status === "published" &&
        (!isAdministrator && (!capabilities.canEditAll || !publishedPermittedUpdate))) ||
        (item.status === "archived" && !capabilities.canPublish)) &&
      !subjectOnlyAssignment
    ) {
      setNotice({
        text: item.status === "published"
          ? capabilities.canEditAll
            ? "No se guardaron los cambios editoriales porque el contenido está publicado. Archívalo para editar el documento; desde aquí sólo puedes cambiar título, materias y tema."
            : "No puedes reorganizar contenido publicado con tus permisos actuales. Solicita el cambio a coordinación o administración."
          : "No puedes editar contenido archivado con tus permisos actuales. Pide a coordinación o administración que lo restaure o realice el cambio.",
        tone: "error",
      });
      return false;
    }

    if (item && ["published", "archived"].includes(item.status) && !subjectOnlyAssignment && focusInvalidQuestion()) return false;
    setBusy("save");
    setNotice(null);

    try {
      const payload = prepareDraft(draft);
      const current = await contentItemJson(
        subjectOnlyAssignment
          ? `/api/editor/content/${encodeURIComponent(editingId!)}/subjects`
          : isNew
            ? "/api/editor/content"
            : `/api/editor/content/${encodeURIComponent(editingId!)}`,
        {
          body: JSON.stringify(subjectOnlyAssignment ? { subjectIds: payload.subjectIds } : payload),
          method: subjectOnlyAssignment || !isNew ? "PATCH" : "POST",
        },
      );
      upsert(current);
      setDraft(itemDraft(current));
      setEditingId(current.id);
      setIsNew(false);
      guideEntryDraftRef.current = itemDraft(current);
      const missing = missingGuideContent(payload);
      const savedMessage = "Contenido guardado.";
      setNotice(missing.length > 0
        ? {
            text: `${savedMessage} La guía aún está incompleta: añade ${missing.join(", ")} antes de enviarla a revisión.`,
            tone: "warning",
          }
        : { text: savedMessage, tone: "success" });
      return true;
    } catch (error) {
      setNotice({
        text: error instanceof Error
          ? error.message
          : "No se pudo guardar el contenido. Revisa los campos y tu conexión antes de intentarlo de nuevo.",
        tone: "error",
      });
      return false;
    } finally {
      setBusy(null);
    }
  }

  function focusInvalidQuestion() {
    if (!draft) return false;
    const questions = draft.kind === "quiz" ? draft.content.questions
      : draft.kind === "guide" ? draft.content.quiz.questions : [];
    for (const [index, question] of questions.entries()) {
      const issue = quizFieldIssue(question, index);
      if (!issue) continue;
      setQuizFocus(previous => ({ issue, sequence: (previous?.sequence ?? 0) + 1 }));
      if (draft.kind !== "quiz" && !guideEditing) {
        guideEntryDraftRef.current = structuredClone(draft);
        setGuideEditing(true);
      }
      setNotice({ text: `Pregunta ${index + 1}. ${issue.message}`, tone: "error" });
      return true;
    }
    return false;
  }

  async function transition(status: TargetStatus, target: ContentItem | null | undefined = item) {
    if (!target || busy) return;
    if (["in_review", "approved", "published"].includes(status) && focusInvalidQuestion()) return;
    if (hasUnsavedChanges) {
      if (status === "in_review") {
        const saved = await save();
        if (!saved) return;
      } else {
        setNotice({
          text: "No se cambió el estado porque hay cambios sin guardar. Guarda el contenido y vuelve a intentar la transición.",
          tone: "error",
        });
        return;
      }
    }
    if (
      target.status === "archived" &&
      status === "published" &&
      !window.confirm("¿Desarchivar y volver a publicar este contenido?")
    ) return;
    setBusy("transition");
    setNotice(null);

    try {
      const current = await contentItemJson(
        `/api/editor/content/${encodeURIComponent(target.id)}/transition`,
        { body: JSON.stringify({ status }), method: "POST" },
      );
      upsert(current);
      if (target.id === editingId) {
        setDraft(itemDraft(current));
        setEditingId(current.id);
        setIsNew(false);
      }
      setIndexRevision((value) => value + 1);
      if (status === "archived") setArchiveTarget(null);
      setNotice({
        text: `Estado actualizado a ${labelOf(statuses, current.status)}.`,
        tone: "success",
      });
    } catch (error) {
      setNotice({
        text: error instanceof Error
          ? error.message
          : "No se pudo actualizar el estado. Guarda el contenido, actualiza la página y vuelve a intentarlo.",
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  async function prepareGuideEdit(): Promise<boolean> {
    if (!item || item.kind !== "guide" || busy) return false;
    if (item.status !== "published") return true;
    setBusy("transition");
    setNotice(null);
    try {
      upsert(await archiveForEditing(item));
      setNotice({ text: "Guía archivada automáticamente para editarla.", tone: "success" });
      return true;
    } catch (error) {
      setNotice({
        text: error instanceof Error ? error.message : "No se pudo archivar la guía antes de editarla.",
        tone: "error",
      });
      return false;
    } finally {
      setBusy(null);
    }
  }

  async function removeContent(target = item) {
    if (!target || target.kind !== "guide" || !capabilities.canDeleteContent || busy) return;
    const confirmed = window.confirm(
      `¿Eliminar permanentemente la guía “${target.title}”?\n\nSe borrarán su contenido y sus archivos asociados. Esta acción no se puede deshacer.`,
    );
    if (!confirmed) return;

    setBusy("delete");
    setNotice(null);
    try {
      const deleted = await json<{ id: string }>(
        `/api/editor/content/${encodeURIComponent(target.id)}`,
        { method: "DELETE" },
      );
      if (deleted.id !== target.id) throw new Error(errors.content_unavailable);

      const remaining = items.filter((current) => current.id !== target.id);
      setItems(remaining);
      setIndexRevision((value) => value + 1);
      setDraft(null);
      setEditingId(null);
      setIsNew(false);
      setGuideEditing(false);
      guideEntryDraftRef.current = null;
      setNotice({ text: `Guía eliminada permanentemente.`, tone: "success" });
    } catch (error) {
      setNotice({
        text: error instanceof Error
          ? error.message
          : `No se pudo eliminar la guía. Actualiza la página, confirma tus permisos y vuelve a intentarlo.`,
        tone: "error",
      });
    } finally {
      setBusy(null);
    }
  }

  const actions = item ? workflow(item, capabilities) : [];

  if (guideEditing && draft && draft.kind === "guide") {
    return (
      <AppShell
        activeKey="editor"
        isAdministrator={initialWorkspace.roles.includes("administrator")}
        headerTitle="Editor de guía"
        mainClassName="guide-editor-main"
      >
        <GuideEditorScreen
          key={`${editingId ?? "new"}-${draft.kind}`}
          focusIssue={quizFocus?.issue}
          asset={item?.asset}
          busy={busy !== null}
          draft={draft}
          editable={editable && (item?.status !== "archived" || capabilities.canPublish)}
          hasUnsavedChanges={hasUnsavedChanges}
          isNew={isNew}
          notice={notice}
          onDismissNotice={() => setNotice(null)}
          status={item?.status}
          onChange={(next) => {
            setDraft(next);
            setNotice(null);
          }}
          onLeave={leaveGuideEditor}
          onPrepareEdit={prepareGuideEdit}
          onSave={() => save()}
        />
      </AppShell>
    );
  }

  return (
    <AppShell
      activeKey="editor"
      isAdministrator={initialWorkspace.roles.includes("administrator")}
      headerTitle="Contenido"
      mainClassName="studio-main"
    >
      <StudioSidebarPreference />
      <PlatformToast notice={notice} onDismiss={() => setNotice(null)} />
      <header className="studio-heading">
        <div>
          <h2>Publicar contenido</h2>
        </div>
        {capabilities.canEditAll && capabilities.canUpload && <GuideStorage />}
        {capabilities.canCreate && (
          <div className="studio-create-actions" aria-label="Crear contenido">
            {kinds.filter(option => option.value !== "topic").map((option) => {
              const CreateIcon = kindIcons[option.value];
              return (
                <button
                  aria-label={`Crear ${option.label.toLocaleLowerCase("es")}`}
                  className="studio-create-button"
                  disabled={busy !== null}
                  key={option.value}
                  title={`Crear ${option.label.toLocaleLowerCase("es")}`}
                  type="button"
                  onClick={() => create(option.value)}
                >
                  <CreateIcon aria-hidden="true" size={18} weight="bold" />
                  <span>{option.label}</span>
                </button>
              );
            })}
          </div>
        )}
      </header>

      <div className="studio-toolbar" role="search" onChange={() => setPublicationsCollapsed(false)}>
        <label className="studio-search">
          <MagnifyingGlass aria-hidden="true" size={18} />
          <input
            aria-label="Buscar contenido"
            placeholder="Buscar por título"
            type="search"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
          />
        </label>
        <small>{publicationCount} {publicationCount === 1 ? "publicación" : "publicaciones"}</small>
      </div>

      <div className="studio-active-filters">
        {kindFilter !== "all" && (
          <button type="button" onClick={() => setKindFilter("all")}>
            {labelOf(kinds, kindFilter)} <X size={13} />
          </button>
        )}
        {statusFilter !== "all" && (
          <button type="button" onClick={() => setStatusFilter("all")}>
            {labelOf(statuses, statusFilter)} <X size={13} />
          </button>
        )}
        {subjectFilter && (
          <button type="button" onClick={() => setSubjectFilter("")}>
            {subjects.find((subject) => subject.id === subjectFilter)?.name} <X size={13} />
          </button>
        )}
        {order !== "recent" && (
          <button type="button" onClick={() => setOrder("recent")}>
            {order === "subject" ? "Materia A–Z" : order === "topic" ? "Tema A–Z" : order === "asc" ? "Título A–Z" : "Título Z–A"} <X size={13} />
          </button>
        )}
      </div>

      <div className={`studio-workspace ${!draft ? "is-list" : publicationsCollapsed ? "publications-collapsed" : ""}`}>
        <aside className="studio-items" aria-label="Publicaciones" id="studio-publications">
          <header className="studio-publications-heading">

            <div className="studio-columns">
              <label className="studio-column" title="Filtrar por tipo" data-active={kindFilter !== "all"}>
                <Notebook size={16} aria-hidden="true" />
                <span>Tipo</span> <CaretDown size={13} aria-hidden="true" />
                <select
                  aria-label="Filtrar por tipo"
                  value={kindFilter}
                  onChange={(event) => setKindFilter(event.target.value as "all" | ContentKind)}
                >
                  <option value="all">Todos los tipos</option>
                  <option value="guide">Guías</option>
                  <option value="quiz">Cuestionarios</option>
                  <option value="flashcards">Flashcards</option>
                  <option value="topic">Temas</option>
                </select>
              </label>
              <label className="studio-column" data-active={order === "asc" || order === "desc"} title="Ordenar por título">
                <ArrowsDownUp size={15} aria-hidden="true" />
                <span>Título</span>
                <select aria-label="Ordenar por título" value={order === "asc" || order === "desc" ? order : "recent"}
                  onChange={(event) => setOrder(event.target.value)}>
                  <option value="recent">Más recientes</option>
                  <option value="asc">Título A–Z</option>
                  <option value="desc">Título Z–A</option>
                </select>
              </label>
              <label className="studio-column" title="Filtrar por estado" data-active={statusFilter !== "all"}>
                <CheckCircle size={16} aria-hidden="true" />
                <span>Estado</span> <CaretDown size={13} aria-hidden="true" />
                <select
                  aria-label="Filtrar por estado"
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value as "all" | ContentStatus)}
                >
                  <option value="all">Todos los estados</option>
                  {statuses.map((option) => (
                    <option key={option.value} value={option.value}>{option.label}</option>
                  ))}
                </select>
              </label>
              <label className="studio-column" title="Ordenar por tema o materia y filtrar por materia" data-active={Boolean(subjectFilter) || order === "topic" || order === "subject"}>
                <Tag size={16} aria-hidden="true" />
                <span>Tema</span> <CaretDown size={13} aria-hidden="true" />
                <select
                  aria-label="Filtrar por materia"
                  value={subjectFilter || (order === "topic" || order === "subject" ? order : "")}
                  onChange={(event) => {
                    const value = event.target.value;
                    if (["recent", "topic", "subject"].includes(value)) setOrder(value);
                    else setSubjectFilter(value);
                  }}
                >
                  <optgroup label="Ordenar por">
                    <option value="recent">Más recientes</option>
                    <option value="topic">Tema (A–Z)</option>
                    <option value="subject">Materia (A–Z)</option>
                  </optgroup>
                  <optgroup label="Filtrar por materia">
                    <option value="">Todas las materias</option>
                    {subjects.map((subject) => <option key={subject.id} value={subject.id}>{subject.name}</option>)}
                  </optgroup>
                </select>
              </label>
            </div>
            {draft && <button
              aria-controls="studio-publications"
              aria-expanded={!publicationsCollapsed}
              aria-label={publicationsCollapsed ? "Expandir publicaciones" : "Contraer publicaciones"}
              title={publicationsCollapsed ? "Expandir publicaciones" : "Contraer publicaciones"}
              type="button"
              onClick={() => setPublicationsCollapsed((value) => !value)}
            >
              {publicationsCollapsed ? <CaretRight size={17} /> : <CaretLeft size={17} />}
            </button>}
          </header>
          {visibleItems.map((current) => {
            const ItemIcon = kindIcons[current.kind];
            const opening = busy === `edit-${current.id}`;
            const canEdit = (current.kind !== "topic" || capabilities.canManageTaxonomy) &&
              (capabilities.canEditAll || (capabilities.canCreate && ["draft", "changes_requested"].includes(current.status))) &&
              (current.kind !== "guide" || !["published", "archived"].includes(current.status) || capabilities.canPublish);
            const canArchive = current.status === "published" && capabilities.canPublish;
            const canDelete = current.kind === "guide" && capabilities.canDeleteContent;
            return (
              <div className="studio-publication-row" key={current.id} aria-busy={opening}
                onBlur={(event) => {
                  if (!event.currentTarget.contains(event.relatedTarget)) setQuickId(null);
                }}
                onKeyDown={(event) => { if (event.key === "Escape") setQuickId(null); }}
              >
                <button
                  aria-label={`${labelOf(kinds, current.kind)}: ${current.title}. ${labelOf(statuses, current.status)}`}
                  aria-pressed={item?.id === current.id}
                  className={`studio-item ${item?.id === current.id ? "studio-item-active" : ""}`}
                  disabled={busy !== null}
                  title={current.title}
                  type="button"
                  onClick={() => void open(current)}
                >
                  <span className={`studio-kind studio-kind-${current.kind}`} title={labelOf(kinds, current.kind)}>
                    {opening
                      ? <span className="route-loading-indicator" role="status" aria-label="Abriendo editor" />
                      : <ItemIcon aria-hidden="true" size={18} />}
                  </span>
                  <strong>{current.title}</strong>
                  <span className={`studio-badge studio-badge-${current.status}`}>
                    {labelOf(statuses, current.status)}
                  </span>
                  <small>
                    {order === "subject" && <b>{subjectNames.get(current.id) || "Sin materia"}</b>}
                    {(order !== "subject" || subjectNames.get(current.id) !== current.topic) && current.topic}
                  </small>
                </button>
                {!draft && (canEdit || canArchive || canDelete) && (
                  <div className="studio-quick" data-open={quickId === current.id}>
                    <button type="button" className="studio-quick-toggle" aria-label={`Acciones de ${current.title}`}
                      aria-expanded={quickId === current.id} onClick={() => setQuickId(quickId === current.id ? null : current.id)}>
                      <DotsThree weight="bold" size={21} />
                    </button>
                    <div className="studio-quick-buttons">
                      {canEdit && <button type="button" disabled={!!busy} title="Editar contenido"
                        aria-label={`Editar contenido de ${current.title}`} onClick={() => void open(current, true)}>
                        <NotePencil size={18} />
                      </button>}
                      {canArchive && <button type="button" disabled={!!busy} title="Archivar"
                        aria-label={`Archivar ${current.title}`} onClick={() => setArchiveTarget(current)}>
                        <Archive size={18} />
                      </button>}
                      {canDelete && <button type="button" disabled={!!busy} title="Eliminar guía" className="studio-quick-delete"
                        aria-label={`Eliminar guía ${current.title}`} onClick={() => void removeContent(current)}>
                        <Trash size={18} />
                      </button>}
                    </div>
                  </div>
                )}
              </div>
            );
          })}
          {publicationIndexBusy && visibleItems.length === 0 && (
            <p className="studio-empty">Buscando publicaciones…</p>
          )}
          {!publicationIndexBusy && visibleItems.length === 0 && (
            <p className="studio-empty">No hay contenido con estos filtros.</p>
          )}
          {publicationIndexError && (
            <p className="studio-empty">{publicationIndexError}</p>
          )}
          {hasMorePublications && (
            <button
              className="studio-item"
              disabled={publicationIndexBusy || busy !== null}
              type="button"
              onClick={() => void loadMorePublications()}
            >
              <strong>{publicationIndexBusy ? "Cargando…" : "Cargar más publicaciones"}</strong>
              <small>Mostrar la siguiente página</small>
            </button>
          )}
        </aside>

        {draft && (
          <section className="studio-editor" aria-busy={busy !== null} aria-label="Editor de contenido">
            <header className="studio-editor-heading">
              <div className="studio-editor-title-block">
                <h3>{draft.title || `${labelOf(kinds, draft.kind)} sin título`}</h3>
                {item && (
                  <span className={`studio-badge studio-editor-status studio-badge-${item.status}`}>
                    {labelOf(statuses, item.status)}
                  </span>
                )}
              </div>
              <div className="studio-editor-heading-actions">
                {draft.kind === "guide" && (
                  <button className="studio-guide-launch" type="button" disabled={!!busy}
                    title={item?.status === "published" ? "Editar guía (se archivará automáticamente)" : "Editar guía"}
                    onClick={() => void openGuideEditor()}>
                    <NotePencil aria-hidden="true" size={17} />
                    Editar
                  </button>
                )}
                {actions.map((action) => (
                  <button
                    aria-label={action.label}
                    className={item?.status === "archived" && action.status === "published"
                      ? "studio-button studio-editor-action studio-restore is-icon-only"
                      : `studio-button studio-editor-action studio-button-${action.tone}${action.status === "archived" ? " is-icon-only" : ""}`}
                    disabled={busy !== null}
                    key={action.status}
                    title={action.label}
                    type="button"
                    onClick={() => action.status === "archived"
                      ? setArchiveTarget(item ?? null)
                      : void transition(action.status)}
                  >
                    {action.status === "archived"
                      ? <Archive aria-hidden="true" size={17} />
                      : item?.status === "archived" && action.status === "published"
                        ? <TrayArrowUp aria-hidden="true" size={18} />
                        : action.label}
                  </button>
                ))}
                {item && item.kind === "guide" && capabilities.canDeleteContent && (
                  <button
                    aria-label={`Eliminar guía ${item.title}`}
                    className="studio-button studio-editor-action studio-content-delete"
                    disabled={busy !== null}
                    title={`Eliminar guía permanentemente`}
                    type="button"
                    onClick={() => void removeContent()}
                  >
                    <Trash aria-hidden="true" size={16} />
                  </button>
                )}
                <button
                  className="studio-editor-close"
                  aria-label="Cerrar editor"
                  disabled={busy !== null}
                  type="button"
                  onClick={close}
                >
                  <X size={19} />
                </button>
              </div>
            </header>

            <form id="studio-content-form" onSubmit={save}>
              <fieldset disabled={!editable || busy !== null}>
                <section className="studio-form-section">
                  <div className="studio-form-grid">
                    <label className="studio-field studio-field-wide">
                      <span>Título</span>
                      <input
                        aria-label="Título"
                        autoFocus={isNew}
                        maxLength={200}
                        placeholder="Escribe el título de la publicación"
                        required
                        value={draft.title}
                        onChange={(event) => {
                          const title = event.target.value;
                          setDraft({
                            ...draft,
                            slug: isNew ? slugify(title) : draft.slug,
                            title,
                          } as ContentDraft);
                        }}
                      />
                    </label>
                    {draft.kind !== "topic" && (
                      <label className="studio-field studio-field-wide">
                        <span>Acceso</span>
                        <select value={draft.requiresSubscription ? "paid" : "free"}
                          onChange={event => setDraft({ ...draft, requiresSubscription: event.target.value === "paid" })}>
                          <option value="free">Gratis</option>
                          <option value="paid">Solo con suscripción</option>
                        </select>
                      </label>
                    )}
                    <section className="studio-subject-assignment studio-field-wide" aria-labelledby="studio-subject-title">
                      <div className="studio-subject-heading">
                        <div>
                          <h5 id="studio-subject-title">Materias</h5>
                        </div>
                      </div>
                      <div className="studio-subject-options" role="group" aria-label="Materias del contenido">
                        {subjects.map((subject) => (
                          <div className="studio-subject-option-row" key={subject.id}>
                            <label className={`studio-subject-option ${draft.subjectIds.includes(subject.id) ? "is-selected" : ""}`.trim()}>
                              <input
                                checked={draft.subjectIds.includes(subject.id)}
                                type="checkbox"
                                onChange={(event) => setDraft((current) => {
                                  if (!current) return current;
                                  const nextSubjectIds = event.target.checked
                                    ? Array.from(new Set([...current.subjectIds, subject.id]))
                                    : current.subjectIds.filter((id) => id !== subject.id);
                                  const currentTopics = uniqueRegions(
                                    current.content.regions.length > 0
                                      ? current.content.regions
                                      : [current.topic],
                                  );
                                  const previousTopics = topicsForSubjects(
                                    items,
                                    initialWorkspace.topics,
                                    current.subjectIds,
                                    !capabilities.canManageTaxonomy,
                                  );
                                  const nextTopics = topicsForSubjects(
                                    items,
                                    initialWorkspace.topics,
                                    nextSubjectIds,
                                    !capabilities.canManageTaxonomy,
                                  );
                                  const nextRegions = nextSubjectIds.length > 0
                                    ? currentTopics.filter((currentTopic) => {
                                        const topicWasExisting = previousTopics.some(
                                          (value) => normalizeSearch(value) === normalizeSearch(currentTopic),
                                        );
                                        const topicStillAvailable = nextTopics.some(
                                          (value) => normalizeSearch(value) === normalizeSearch(currentTopic),
                                        );
                                        return topicStillAvailable || !topicWasExisting;
                                      })
                                    : [];
                                  return {
                                    ...current,
                                    subjectIds: nextSubjectIds,
                                    topic: nextRegions[0] ?? "",
                                    content: { ...current.content, regions: nextRegions },
                                  } as ContentDraft;
                                })}
                              />
                              <span>
                                <strong>{subject.name}</strong>
                                <small>{subject.contentCount} recursos</small>
                              </span>
                            </label>
                            {capabilities.canManageTaxonomy && (
                              <>
                                <button
                                  aria-label={`Editar nombre de materia ${subject.name}`}
                                  className="studio-subject-action"
                                  disabled={busy !== null}
                                  title={`Editar nombre de ${subject.name}`}
                                  type="button"
                                  onClick={() => {
                                    setSubjectRenameTarget(subject);
                                    setSubjectRenameName(subject.name);
                                  }}
                                >
                                  <NotePencil aria-hidden="true" size={15} />
                                </button>
                                <button
                                  aria-label={`Eliminar materia ${subject.name}`}
                                  className="studio-subject-action studio-subject-action-danger"
                                  disabled={busy !== null}
                                  title={`Eliminar ${subject.name}`}
                                  type="button"
                                  onClick={() => void removeSubject(subject)}
                                >
                                  <Trash aria-hidden="true" size={15} />
                                </button>
                              </>
                            )}
                          </div>
                        ))}
                        {subjects.length === 0 && (
                          <p className="studio-subject-empty">
                            {capabilities.canManageTaxonomy
                              ? "Crea la primera materia para organizar el contenido."
                              : "Administración aún no ha creado materias disponibles."}
                          </p>
                        )}
                      </div>
                      {capabilities.canManageTaxonomy && (
                        <div className="studio-new-subject">
                          <button
                            className="studio-entity-create-button studio-entity-create-button-primary"
                            disabled={!editable || busy !== null}
                            type="button"
                            onClick={() => setSubjectCreateOpen(true)}
                          >
                            <Plus aria-hidden="true" size={16} /> Nueva materia
                          </button>
                        </div>
                      )}
                    </section>
                    <TopicSelector
                      partialIndex={Boolean(initialWorkspace.index?.nextCursor) || (!initialWorkspace.index && initialWorkspace.items.length >= 200)}
                      taxonomy={initialWorkspace.topics}
                      allowManage={capabilities.canManageTaxonomy}
                      disabled={!editable || busy !== null}
                      items={items}
                      subjectIds={draft.subjectIds}
                      subjectSelected={draft.subjectIds.length > 0}
                      suggestions={topicSuggestions}
                      values={draft.content.regions.length > 0
                        ? draft.content.regions
                        : draft.topic ? [draft.topic] : []}
                      onChange={(regions) =>
                        setDraft({
                          ...draft,
                          topic: regions[0] ?? "",
                          content: { ...draft.content, regions },
                        } as ContentDraft)
                      }
                    />
                  </div>
                </section>

                <TypeEditor
                  focusRequest={quizFocus}
                  draft={draft}
                  onChange={setDraft}
                />
              </fieldset>

              {editable && hasUnsavedChanges && (isNew || draft.kind === "quiz" || !actions.some(action => action.status === "in_review")) && (
                <footer className="studio-save">
                  <button
                    className="studio-button studio-button-primary"
                    disabled={busy !== null}
                    type="submit"
                  >
                    {busy === "save" ? "Guardando..." : isNew ? "Guardar borrador" : "Guardar cambios"}
                  </button>
                </footer>
              )}
            </form>
          </section>
        )}
      </div>

      <StudioNameDialog
        busy={busy === "subject"}
        description="La nueva materia quedará seleccionada automáticamente en este contenido."
        icon={<GraduationCap size={22} />}
        inputLabel="Nombre de la materia"
        maxLength={120}
        open={subjectCreateOpen}
        placeholder="Ej. Anatomía"
        submitLabel="Crear materia"
        title="Nueva materia"
        value={newSubjectName}
        onChange={setNewSubjectName}
        onClose={() => {
          setSubjectCreateOpen(false);
          setNewSubjectName("");
        }}
        onSubmit={createSubject}
      />

      <StudioNameDialog
        busy={busy === "subject-rename"}
        description="El nuevo nombre se aplicará a todas las publicaciones clasificadas en esta materia."
        icon={<NotePencil size={22} />}
        inputLabel="Nombre de la materia"
        maxLength={120}
        open={Boolean(subjectRenameTarget)}
        placeholder="Ej. Anatomía"
        submitLabel="Guardar nombre"
        title="Editar nombre de materia"
        value={subjectRenameName}
        onChange={setSubjectRenameName}
        onClose={() => {
          setSubjectRenameTarget(null);
          setSubjectRenameName("");
        }}
        onSubmit={renameSubject}
      />

      <StudioConfirmDialog
        busy={busy === "transition"}
        confirmLabel="Archivar"
        description={`“${archiveTarget?.title ?? "Esta publicación"}” dejará de estar visible para los estudiantes. Podrás volver a publicarla más adelante.`}
        icon={<Archive size={24} />}
        open={Boolean(archiveTarget)}
        title="¿Archivar esta publicación?"
        onClose={() => setArchiveTarget(null)}
        onConfirm={() => transition("archived", archiveTarget)}
      />

    </AppShell>
  );
}
