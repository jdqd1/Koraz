"use client";

import { useSearchParams } from "next/navigation";
import { DifficultyPicker } from "./question-bank-difficulty";
import { BankCatalog, BankUpload } from "./question-bank-catalog";
import { createPortal } from "react-dom";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import Image from "next/image";
import { useEffect, useState } from "react";
import {
  ArrowLeft,
  Eye,
  ImageSquare,
  Archive,
  ArrowCounterClockwise,
  MagnifyingGlass,
  PencilSimple,
  Plus,
  Trash,
  X,
} from "@phosphor-icons/react";
import { BankAdminSchema, BankSavedSchema, BankEditSchema, BankReviewImportSchema, type BankAdmin, type BankEdit } from "@cediah/contracts";

import { BankDialog, QuestionView } from "./question-bank-report";
import studio from "./learning/editor/v2/styles.module.css";
import s from "./question-bank.module.css";

const api = "/api/admin/question-bank";
function confirmDelete(count: number) {
  const target = count === 1 ? "esta pregunta" : `las ${count} preguntas seleccionadas`;
  return window.confirm(
    `¿Eliminar ${target} del banco? Las guías y los exámenes anteriores se conservarán. Esta acción no se puede deshacer.`,
  );
}
const blank: BankEdit = {
  subject: null,
  topic: "",
  archived: false,
  question: { card: { front: "", back: "" }, prompt: "", options: ["", ""], correctOptionIndex: 0, explanation: "" },
};

export function BankManager() {
  const params = useSearchParams();
  const subject = params.get("materia"),
    topic = params.get("tema");
  function navigate(subject = "", topic = "", unit = "") {
    const url = new URL(window.location.href);
    if (subject) url.searchParams.set("materia", subject);
    else url.searchParams.delete("materia");
    if (unit) url.searchParams.set("unidad", unit);
    else url.searchParams.delete("unidad");
    if (topic) url.searchParams.set("tema", topic);
    else url.searchParams.delete("tema");
    window.history.pushState(null, "", url);
    window.scrollTo(0, 0);
  }
  return subject && topic ? (
    <Topic unit={params.get("unidad")} key={JSON.stringify([subject, topic])} subject={subject} topic={topic} back={() => navigate(subject)} />
  ) : (
    <BankCatalog initial={subject} open={navigate} />
  );
}

function Topic({ subject, unit, topic, back }: { unit: string | null; subject: string; topic: string; back: () => void }) {
  const [bank, setBank] = useState<BankAdmin>();
  const [batch, setBatch] = useState<BankEdit[]>();
  const [notice, setNotice] = useState("");
  const [edit, setEdit] = useState<BankEdit>();
  const [preview, setPreview] = useState<BankAdmin["items"][number]>();
  const [filter, setFilter] = useState({
    q: "",
    subject,
    topic,
    status: "all",
    sort: "recent",
    page: 1,
  });
  const [filters, toggleFilters] = useState(false);
  const [chosen, select] = useState<NonNullable<BankAdmin["selection"]>>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  function refresh() {
    select([]);
    setLoading(true);
    setError("");
    setRetry((n) => n + 1);
  }
  function update(patch: Partial<typeof filter>) {
    if (patch.page) document.querySelector("." + s.toolbar)?.scrollIntoView({ block: "center" });
    if (patch.q !== undefined || patch.status !== undefined) select([]);
    setLoading(true);
    setError("");
    setFilter((current) => ({ ...current, page: 1, ...patch }));
  }
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(
      async () => {
        try {
          const params = new URLSearchParams({ ...filter, page: String(filter.page) });
          const response = await fetch(api + "?" + params, { cache: "no-store", signal: controller.signal });
          if (!response.ok) throw new Error();
          const result = BankAdminSchema.parse(await response.json());
          if (!controller.signal.aborted) setBank(result);
        } catch {
          if (!controller.signal.aborted) setError("No se pudo cargar el banco.");
        } finally {
          if (!controller.signal.aborted) setLoading(false);
        }
      },
      filter.q ? 240 : 0,
    );
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [filter, retry]);
  const items = bank?.items ?? [];
  const selected = new Set(chosen.map((x) => x.id));
  async function selectAll(checked: boolean) {
    if (!checked) return select([]);
    if (bank?.total === items.length) return select(items);
    setBusy(true);
    try {
      const params = new URLSearchParams({ ...filter, page: "1", view: "selection" });
      const response = await fetch(api + "?" + params, { cache: "no-store", signal: AbortSignal.timeout(20000) });
      if (!response.ok) throw new Error();
      const { selection } = BankAdminSchema.parse(await response.json());
      if (!selection || selection.length !== bank?.total) throw new Error();
      select(selection);
    } catch {
      setError("No se pudo seleccionar todo. Actualiza la lista e inténtalo de nuevo.");
    } finally {
      setBusy(false);
    }
  }
  async function bulk(change: { archived: boolean } | { action: "delete" }, targets = chosen) {
    if (busy || loading || error || !targets.length || ("action" in change && !confirmDelete(targets.length))) return;
    setBusy(true);
    try {
      const response = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          ...change,
          items: targets.map(({ id, version }) => ({ id, version })),
        }),
        signal: AbortSignal.timeout(20000),
      });
      if (!response.ok) throw new Error();
      refresh();
    } catch {
      setError("No se pudo confirmar el cambio. Revisa las preguntas seleccionadas antes de continuar.");
    } finally {
      setBusy(false);
    }
  }
  const open = (r: BankAdmin["items"][number]) => {
    setPreview(undefined);
    setEdit({
      id: r.id,
      version: r.version,
      subject: r.subject,
      topic: r.topic,
      question: r.question,
      image: r.image,
      archived: r.archived,
    });
  };
  if ((edit || batch) && bank)
    return (
      <Editor
        initial={edit ?? batch![0]!}
        batch={batch}
        subjects={bank.subjects}
        topics={bank.topics}
        close={() => { setEdit(undefined); setBatch(undefined); }}
        saved={() => {
          if (batch) setNotice("Preguntas importadas: " + batch.length);
          setBatch(undefined);
          if (edit?.id) refresh();
          else update({ q: "", status: "all", sort: "recent" });
          setEdit(undefined);
        }}
      />
    );
  const pages = Math.max(1, Math.ceil((bank?.total ?? 0) / 25));
  return (
    <div className={s.bank + " " + s.manager}>
      <button onClick={back} disabled={busy}>
        ← {subject} · {unit || "Sin unidad"}
      </button>
      <div className={s.head}>
        <h1>{topic}</h1>
        <button className={s.primary} disabled={!bank || busy} onClick={() => setEdit({ ...blank, subject, topic })}>
          <Plus size={18} />
          Añadir pregunta
        </button>
      </div>
      {notice && <p role="status">{notice}</p>}
      {bank && !busy && <BankUpload
        subject={subject}
        topic={topic}
        review={items => { setNotice(""); setBatch(items); }}
      />}
      <div className={s.list}>
        <fieldset className={s.toolbar} data-open={filters} disabled={busy}>
          <label className={s.search}>
            <MagnifyingGlass size={20} />
            <input
              type="search"
              value={filter.q}
              maxLength={160}
              aria-label="Buscar preguntas"
              placeholder="Buscar enunciado o guía"
              onChange={(e) => update({ q: e.target.value })}
            />
          </label>
          <button aria-expanded={filters} onClick={() => toggleFilters(!filters)}>
            Filtros{filter.status !== "all" || filter.sort !== "recent" ? " •" : ""}
          </button>
          <select aria-label="Orden" value={filter.sort} onChange={(e) => update({ sort: e.target.value })}>
            <option value="recent">Más recientes</option>
            <option value="old">Más antiguas</option>
            <option value="az">Enunciado A–Z</option>
          </select>
          <select aria-label="Estado" value={filter.status} onChange={(e) => update({ status: e.target.value })}>
            <option value="all">Estado</option>
            <option value="active">Publicadas</option>
            <option value="archive">Archivadas</option>
            <option value="reported">Reportadas</option>
            <option value="hidden">Restringidas</option>
          </select>
        </fieldset>
        <div className={s.batch}>
          <input
            type="checkbox"
            aria-label="Seleccionar todas las preguntas"
            title="Seleccionar todas las preguntas de todas las páginas"
            checked={!!chosen.length && chosen.length === bank?.total}
            disabled={loading || busy || !items.length || !!error}
            ref={(n) => {
              if (n) n.indeterminate = !!chosen.length && chosen.length !== bank?.total;
            }}
            onChange={(e) => selectAll(e.target.checked)}
          />
          <strong role="status">
            {loading
              ? "Buscando…"
              : chosen.length
                ? chosen.length + (chosen.length === 1 ? " seleccionada" : " seleccionadas")
                : (bank?.total ?? 0) + (bank?.total === 1 ? " pregunta" : " preguntas")}
          </strong>
          {!!chosen.length && !loading && !error && (
            <div className={s.batchActions}>
              {chosen.some((q) => !q.archived) && (
                <button disabled={busy} title="Archivar" aria-label="Archivar" onClick={() => bulk({ archived: true })}>
                  <Archive size={20} aria-hidden />
                </button>
              )}
              {chosen.some((q) => q.archived) && (
                <button disabled={busy} title="Restaurar" aria-label="Restaurar" onClick={() => bulk({ archived: false })}>
                  <ArrowCounterClockwise size={20} aria-hidden />
                </button>
              )}
              <button
                className={s.danger}
                disabled={busy}
                title="Eliminar"
                aria-label="Eliminar"
                onClick={() => bulk({ action: "delete" })}
              >
                <Trash size={20} aria-hidden />
              </button>
            </div>
          )}
          {!chosen.length && (filter.q || filter.status !== "all") && (
            <button disabled={busy} onClick={() => update({ q: "", status: "all" })}>
              Limpiar
            </button>
          )}
        </div>
        {error && (
          <p role="alert">
            {error} <button onClick={refresh}>Actualizar</button>
          </p>
        )}
        <div inert={busy || loading || !!error} aria-busy={loading}>
          {items.map((r, i) => (
            <div className={s.adminRow} key={r.id}>
              <input
                type="checkbox"
                aria-label={"Seleccionar pregunta " + (i + 1)}
                checked={selected.has(r.id)}
                onChange={(e) => select(e.target.checked ? [...chosen, r] : chosen.filter((x) => x.id !== r.id))}
              />
              <button onClick={() => setPreview(r)} className={s.previewLink}>
                <span>{r.question.prompt || "Sin enunciado"}</span>
                <small>
                  {[
                    r.reported && "Error reportado",
                    r.question.difficulty && "Dificultad " + r.question.difficulty + "/5",
                    r.question.card && "Flashcard",
                    r.guide && "Guía · " + r.guide,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </small>
              </button>
              <small data-active={!r.archived && !r.hidden}>
                {r.archived ? "Archivada" : r.hidden ? "Restringida" : "Publicada"}
              </small>
              <div className={s.rowActions}>
                <button title="Editar" aria-label="Editar pregunta" onClick={() => open(r)}>
                  <PencilSimple size={19} aria-hidden />
                </button>
                <button
                  title={r.archived ? "Restaurar" : "Archivar"}
                  aria-label={r.archived ? "Restaurar pregunta" : "Archivar pregunta"}
                  onClick={() => bulk({ archived: !r.archived }, [r])}
                >
                  {r.archived ? <ArrowCounterClockwise size={19} aria-hidden /> : <Archive size={19} aria-hidden />}
                </button>
                <button className={s.danger} title="Eliminar" aria-label="Eliminar pregunta"
                  onClick={() => bulk({ action: "delete" }, [r])}>
                  <Trash size={19} aria-hidden />
                </button>
              </div>
            </div>
          ))}
          {!items.length && !loading && !error && (
            <p>
              {filter.q || filter.status !== "all"
                ? "No hay preguntas con estos filtros."
                : "Este tema aún no tiene preguntas."}
            </p>
          )}
        </div>
        {bank && pages > 1 && (
          <div className={s.pages}>
            <button disabled={loading || busy || bank.page === 1} onClick={() => update({ page: bank.page - 1 })}>
              Anterior
            </button>
            <label>
              Página{" "}
              <select
                value={bank.page}
                disabled={loading || busy}
                onChange={(e) => update({ page: Number(e.target.value) })}
              >
                {Array.from({ length: pages }, (_, i) => (
                  <option key={i}>{i + 1}</option>
                ))}
              </select>{" "}
              de {pages}
            </label>
            <button disabled={loading || busy || bank.page >= pages} onClick={() => update({ page: bank.page + 1 })}>
              Siguiente
            </button>
          </div>
        )}
      </div>
      {preview && (
        <BankDialog title="Vista previa" wide close={() => setPreview(undefined)}>
          <QuestionView
            item={{
              ...preview.question,
              image: preview.image,
              subjects: preview.subjects,
              topics: [preview.topic],
              choice: null,
              peers: null,
            }}
          />
          <button className={s.primary} onClick={() => open(preview)}>
            Editar pregunta
          </button>
        </BankDialog>
      )}
    </div>
  );
}

function Editor({
  batch,
  initial,
  subjects,
  topics,
  close,
  saved,
}: {
  batch?: BankEdit[];
  initial: BankEdit;
  subjects: string[];
  topics: string[];
  close: () => void;
  saved: () => void;
}) {
  const [preview, setPreview] = useState(false);
  const [choice, setChoice] = useState<number | null>(null);
  useBodyScrollLock(true);
  const [items, setItems] = useState(batch ?? [initial]);
  const [index, selectIndex] = useState(0);
  const draft = items[index]!;
  useEffect(() => {
    document.querySelector<HTMLElement>("." + s.navigator + " [aria-current]")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  }, [index]);
  const set = (row: BankEdit) => setItems(rows => rows.map((item, i) => i === index ? row : item));
  function choose(i: number) {
    selectIndex(i);
    setChoice(null);
    setError("");
  }
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const q = draft.question;
  const change = (patch: Partial<typeof q>) => set({ ...draft, question: { ...q, ...patch } });
  const pictures = draft.image ? [draft.image, ...(q.moreImages ?? [])] : [];
  function setPictures([image, ...moreImages]: string[]) {
    set({ ...draft, image, question: { ...q, moreImages: moreImages.length ? moreImages : undefined } });
  }
  const explanationImages = q.explanationImages ?? [];
  function setExplanationImages(images: string[]) {
    change({ explanationImages: images.length ? images : undefined });
  }
  function attachments(pictures: string[], setPictures: (images: string[]) => void, label: string) {
    return <>
      {pictures.map((src, i) => (
        <div key={i}>
          <Image
            unoptimized
            src={src}
            alt={label + " · Vista previa " + (i + 1)}
            width={240}
            height={150}
            style={{ objectFit: "contain" }}
          />
          <button
            disabled={busy}
            type="button"
            onClick={() => setPictures(pictures.filter((_, j) => i !== j))}
          >
            Quitar imagen
          </button>
        </div>
      ))}
      {pictures.length < 8 && (
        <label className={s.attach}>
          <ImageSquare size={18} /> {label}
          <input
            type="file"
            disabled={busy}
            accept="image/jpeg,image/png,image/webp"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file, src => setPictures([...pictures, src]));
              e.target.value = "";
            }}
          />
        </label>
      )}
    </>;
  }
  async function upload(file: File, add: (src: string) => void) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 8 * 1024 ** 2)
      return setError("Usa JPG, PNG o WebP de hasta 8 MB.");
    setBusy(true);
    setError("");
    try {
      const r = await fetch("/api/guide-images", {
        method: "POST",
        headers: { "Content-Type": file.type },
        body: file,
        signal: AbortSignal.timeout(35000),
      });
      if (!r.ok) throw new Error();
      const { src } = await r.json();
      add(src);
    } catch {
      setError("No se pudo subir la imagen. Vuelve a intentarlo.");
    } finally {
      setBusy(false);
    }
  }
  function cancel() {
    if (!busy && ((!batch && JSON.stringify(initial) === JSON.stringify(draft)) || window.confirm("¿Descartar los cambios?")))
      close();
  }
  async function remove() {
    if (busy || !initial.id || !confirmDelete(1)) return;
    setBusy(true);
    try {
      const res = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "delete", id: initial.id, version: initial.version }),
      });
      if (!res.ok) throw new Error();
      saved();
    } catch {
      setError("No se pudo eliminar. Actualiza el tema y vuelve a intentarlo.");
    } finally {
      setBusy(false);
    }
  }
  const reasons = q.rationales ?? q.options.map(() => "");
  const links = q.links ?? [];
  async function save() {
    if (busy) return;
    setError("");
    if (!batch && (!initial.id || initial.question.card) && !q.card) return setError("Crea la flashcard antes de guardar.");
    if (!draft.subject && !draft.topic.trim()) return setError("Elige una materia o escribe un tema.");
    const input = batch ? BankReviewImportSchema.safeParse({ action: "importReviewed", items }) : BankEditSchema.safeParse(draft);
    if (!input.success && batch) {
      const issue = input.error.issues[0];
      const i = Number(issue?.path[1]);
      if (Number.isInteger(i)) choose(i);
      setPreview(false);
      return setError("Pregunta " + (Number.isInteger(i) ? i + 1 : index + 1) + " · " +
        (issue?.message === "Enunciado repetido" ? issue.message : "Revisa la materia, el tema, las opciones, la flashcard y los enlaces."));
    }
    if (!input.success)
      return setError(
        input.error.issues.some((i) => i.path.includes("links"))
          ? "Usa un título y un enlace de Koraz con formato /guias/identificador o /aprendizaje/rutas/identificador."
          : input.error.issues.some((i) => i.path.includes("card"))
            ? "Completa las dos caras de la flashcard."
            : "Revisa el enunciado, las opciones y la imagen. Marca la respuesta correcta y usa opciones distintas.",
      );
    const body = JSON.stringify(input.data);
    if (new Blob([body]).size > 9 * 1024 * 1024) return setError("El lote editado supera 9 MB. Reduce el contenido.");
    setBusy(true);
    try {
      const response = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body,
        signal: AbortSignal.timeout(20000),
      });
      if (batch && response.status === 409) return setError("No se importó el lote. Comprueba los temas de destino, imágenes y enunciados duplicados.");
      if (response.status === 409)
        return setError("La pregunta cambió. Conserva tus cambios y actualiza la página antes de editarla.");
      if (!response.ok) throw new Error();
      BankSavedSchema.parse(await response.json());
      saved();
    } catch {
      setError("No se pudo confirmar el guardado. Revisa el banco antes de reenviar.");
    } finally {
      setBusy(false);
    }
  }
  const title = batch ? "Revisar preguntas" : initial.id ? "Editar pregunta" : "Nueva pregunta";
  return createPortal(
    <section className={s.bank + " " + s.workspace} aria-label={title}>
      <form
        className={s.form + " " + s.editor}
        noValidate
        onKeyDown={(e) => {
          if (e.key === "Escape") cancel();
          if ((e.ctrlKey || e.metaKey) && e.key === "Enter") {
            e.preventDefault();
            e.currentTarget.requestSubmit();
          }
        }}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <div className={studio.activityToolbar}>
          <button type="button" aria-label="Volver al tema" disabled={busy} onClick={cancel}>
            <ArrowLeft size={20} /> Volver
          </button>
          <h1>{title}</h1>
          <div className={studio.modeSwitch} role="group" aria-label="Modo de pregunta">
            <button type="button" aria-pressed={!preview} onClick={() => setPreview(false)}>
              <PencilSimple size={16} /> Editar
            </button>
            <button
              type="button"
              aria-pressed={preview}
              onClick={() => {
                setChoice(null);
                setPreview(true);
              }}
            >
              <Eye size={17} /> Vista previa
            </button>
          </div>
          <button title="Ctrl + Enter" disabled={busy} className={s.primary}>
            {busy ? "Guardando…" : batch ? "Guardar lote (" + items.length + ")" : "Guardar pregunta"}
          </button>
        </div>
        {error && <p role="alert">{error}</p>}
        <div className={s.desk}>
          <nav className={s.navigator} aria-label="Preguntas del editor">
            <strong>Preguntas · {index + 1} de {items.length}</strong>
            {items.map((item, i) => (
              <button type="button" key={i} aria-label={"Pregunta " + (i + 1)} aria-current={i === index ? "step" : undefined}
                disabled={busy} onClick={() => choose(i)}>
                <b>{i + 1}</b><span>{item.question.prompt || "Nueva pregunta"}</span>
              </button>
            ))}
          </nav>
        <div key={index} className={studio.activityColumns} data-preview={preview}>
          <div className={studio.activityCanvas}>
            <div className={studio.studentPreview}>
              <div className={studio.studentCard}>
                <QuestionView
                  onChoose={preview && choice === null ? setChoice : undefined}
                  item={{
                    ...q,
                    prompt: q.prompt.trim() || "Enunciado de la pregunta",
                    options: q.options.map((text, i) => text.trim() || "Opción " + (i + 1)),
                    links: links.filter(
                      (link) => /^\/(guias|aprendizaje\/rutas)\/[\w-]+$/.test(link.href) && link.title.trim(),
                    ),
                    image: draft.image,
                    topics: [draft.topic],
                    subjects: draft.subject ? [draft.subject] : [],
                    choice: preview ? choice : null,
                    peers: null,
                  }}
                />
                {preview && choice !== null && (
                  <button type="button" onClick={() => setChoice(null)}>
                    Reintentar
                  </button>
                )}
              </div>
            </div>
          </div>
          <aside hidden={preview} className={studio.activityInspector} aria-label="Configuración de la pregunta">
            <fieldset disabled={busy} className={s.fields}>
              <div className={s.writing}>
                <strong>Pregunta</strong>
                <label>
                  Enunciado
                  <textarea
                    required
                    placeholder="Escribe el enunciado"
                    rows={3}
                    maxLength={2000}
                    value={q.prompt}
                    onChange={(e) => change({ prompt: e.target.value })}
                  />
                </label>
                {attachments(pictures, setPictures, "Añadir imagen")}
                <strong>Respuestas · marca la correcta</strong>
                {q.options.map((text, i) => (
                  <div key={i} className={s.alternative} data-correct={q.correctOptionIndex === i}>
                    <div className={s.option}>
                      <b>{"ABCDEFGH"[i]}</b>
                      <input
                        type="radio"
                        aria-label={"Correcta " + (i + 1)}
                        name="correct"
                        checked={q.correctOptionIndex === i}
                        onChange={() => change({ correctOptionIndex: i })}
                      />
                      <input
                        required
                        aria-label={"Opción " + (i + 1)}
                        placeholder={"Opción " + (i + 1)}
                        maxLength={500}
                        value={text}
                        onChange={(e) => change({ options: q.options.map((x, j) => (i === j ? e.target.value : x)) })}
                      />
                      {q.options.length > 2 && (
                        <button
                          type="button"
                          aria-label={"Quitar opción " + (i + 1)}
                          onClick={() =>
                            change({
                              rationales: reasons.filter((_, j) => j !== i),
                              options: q.options.filter((_, j) => j !== i),
                              correctOptionIndex:
                                i === q.correctOptionIndex
                                  ? -1
                                  : q.correctOptionIndex - Number(i < q.correctOptionIndex),
                            })
                          }
                        >
                          <X />
                        </button>
                      )}
                    </div>
                    <textarea
                      rows={2}
                      aria-label={"Justificación " + (i + 1)}
                      placeholder="Justifica esta respuesta"
                      maxLength={4000}
                      value={reasons[i] ?? ""}
                      onChange={(e) => change({ rationales: reasons.map((x, j) => (i === j ? e.target.value : x)) })}
                    />
                  </div>
                ))}
                {q.options.length < 8 && (
                  <button
                    type="button"
                    onClick={() => change({ options: [...q.options, ""], rationales: [...reasons, ""] })}
                  >
                    Añadir opción
                  </button>
                )}
                <label>
                  Explicación general
                  <textarea
                    maxLength={4000}
                    value={q.explanation}
                    onChange={(e) => change({ explanation: e.target.value })}
                  />
                </label>
                {attachments(explanationImages, setExplanationImages, "Subir imagen a la explicación")}
                {explanationImages.length < 8 && (
                  <ImageLibrary key={index} selected={explanationImages} add={src => setExplanationImages([...explanationImages, src])} />
                )}
                <div className={s.writing}>
                  <strong>Flashcard</strong>
                  {q.card ? (
                    <div className={s.writing}>
                      <label>
                        Anverso
                        <textarea
                          required
                          maxLength={2000}
                          aria-label="Anverso"
                          value={q.card.front}
                          onChange={(e) => change({ card: { ...q.card!, front: e.target.value } })}
                        />
                      </label>
                      <label>
                        Reverso
                        <textarea
                          required
                          maxLength={4000}
                          aria-label="Reverso"
                          value={q.card.back}
                          onChange={(e) => change({ card: { ...q.card!, back: e.target.value } })}
                        />
                      </label>
                      <button type="button" onClick={() => change({ card: undefined })}>
                        Quitar flashcard
                      </button>
                    </div>
                  ) : (
                    <button type="button" onClick={() => change({ card: { front: "", back: "" } })}>
                      Crear flashcard
                    </button>
                  )}
                </div>
                <details open={!!q.links?.length}>
                  <summary>Adicionales · guías y rutas</summary>
                  {links.map((link, i) => (
                    <div className={s.writing} key={i}>
                      <label>
                        Título del material
                        <input
                          required
                          maxLength={160}
                          value={link.title}
                          onChange={(e) =>
                            change({ links: links.map((l, j) => (j === i ? { ...l, title: e.target.value } : l)) })
                          }
                        />
                      </label>
                      <label>
                        Enlace de Koraz
                        <input
                          required
                          placeholder="/guias/… o /aprendizaje/rutas/…"
                          maxLength={400}
                          value={link.href}
                          onChange={(e) => {
                            let href = e.target.value;
                            try {
                              const u = new URL(href);
                              if (u.origin === location.origin) href = u.pathname;
                            } catch {}
                            change({ links: links.map((l, j) => (j === i ? { ...l, href } : l)) });
                          }}
                        />
                      </label>
                      <button type="button" onClick={() => change({ links: links.filter((_, j) => j !== i) })}>
                        Quitar enlace
                      </button>
                    </div>
                  ))}
                  {links.length < 20 && (
                    <button type="button" onClick={() => change({ links: [...links, { title: "", href: "" }] })}>
                      Añadir material
                    </button>
                  )}
                </details>
              </div>
              <div className={s.classify}>
                <strong>Clasificación y visibilidad</strong>
                <DifficultyPicker value={q.difficulty} onChange={difficulty => change({ difficulty })} />
                {(initial.id || batch) && (
                  <>
                    <label>
                      Materia
                      <select
                        value={draft.subject ?? ""}
                        onChange={(e) => set({ ...draft, subject: e.target.value || null })}
                      >
                        <option value="">Sin materia</option>
                        {subjects.map((x) => (
                          <option key={x}>{x}</option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Tema
                      <input
                        list="bank-topics"
                        maxLength={120}
                        placeholder="Selecciona o escribe un tema"
                        value={draft.topic}
                        onChange={(e) => set({ ...draft, topic: e.target.value })}
                      />
                    </label>
                    <datalist id="bank-topics">
                      {topics.map((x) => (
                        <option key={x}>{x}</option>
                      ))}
                    </datalist>
                  </>
                )}

                <label>
                  <input
                    type="checkbox"
                    checked={draft.archived}
                    onChange={(e) => set({ ...draft, archived: e.target.checked })}
                  />
                  Archivar y ocultar del banco
                </label>
              </div>
            </fieldset>
            {initial.id && (
              <button type="button" className={s.danger} disabled={busy} onClick={remove}>
                Eliminar pregunta
              </button>
            )}
          </aside>
        </div>
        </div>
      </form>
    </section>, document.body
  );
}

function ImageLibrary({ selected, add }: { selected: string[]; add: (src: string) => void }) {
  const [images, setImages] = useState<{ src: string; guides: string[] }[]>();
  const [error, setError] = useState(false);
  const [query, setQuery] = useState("");
  const [limit, setLimit] = useState(24);
  async function open() {
    setError(false);
    try {
      const response = await fetch("/api/guide-images/storage", { cache: "no-store" });
      if (!response.ok) throw new Error();
      setImages((await response.json()).images);
    } catch {
      setError(true);
    }
  }
  const matches = images?.filter(row => !selected.includes(row.src) &&
    row.guides.join(" ").toLowerCase().includes(query.trim().toLowerCase()));
  return (
    <details onToggle={e => { if (e.currentTarget.open && !images) void open(); }}>
      <summary>Imágenes de la plataforma</summary>
      {error ? <p role="alert">No se pudo cargar la biblioteca. <button type="button" onClick={open}>Reintentar</button></p>
        : !matches ? <p role="status">Cargando imágenes…</p> : <>
          <input type="search" aria-label="Buscar por guía" placeholder="Buscar por guía" value={query}
            onChange={e => { setQuery(e.target.value); setLimit(24); }} />
          {!matches.length && <p>Sin imágenes disponibles.</p>}
          <div className={s.library}>
            {matches.slice(0, limit).map(({ src, guides }, i) => (
              <button key={src} type="button" onClick={() => add(src)} title={guides.join(" · ")}>
                <Image unoptimized src={src + "?size=small"} width={110} height={88}
                  alt={"Añadir imagen " + (i + 1) + " a la explicación · " + (guides[0] ?? "Sin referencia")} />
              </button>
            ))}
          </div>
          {matches.length > limit && <button type="button" onClick={() => setLimit(limit + 24)}>Ver más</button>}
        </>}
    </details>
  );
}
