"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { Plus, X } from "@phosphor-icons/react";
import { BankAdminSchema, BankEditSchema, type BankAdmin, type BankEdit } from "@cediah/contracts";
import { normalizeSearchText } from "@/lib/content-search";
import { BankDialog } from "./question-bank-dashboard";
import s from "./question-bank.module.css";

const api = "/api/admin/question-bank";
const blank: BankEdit = {
  subject: null,
  topic: "",
  archived: false,
  question: { prompt: "", options: ["", ""], correctOptionIndex: 0, explanation: "" },
};

export function BankManager() {
  const [bank, setBank] = useState<BankAdmin>();
  const [edit, setEdit] = useState<BankEdit>();
  const [query, setQuery] = useState("");
  const [subject, setSubject] = useState("");
  const [status, setStatus] = useState("");
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [limit, setLimit] = useState(30);
  useEffect(() => {
    const controller = new AbortController();
    fetch(api, { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const result = BankAdminSchema.parse(await r.json());
        if (!controller.signal.aborted) setBank(result);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [retry]);
  if (failed)
    return (
      <p role="alert">
        No se pudo cargar el banco.{" "}
        <button
          onClick={() => {
            setFailed(false);
            setRetry(retry + 1);
          }}
        >
          Reintentar
        </button>
      </p>
    );
  if (!bank) return <p role="status">Cargando preguntas…</p>;
  const items = bank.items.filter(
    (q) =>
      (!subject || q.subjects.includes(subject)) &&
      (!status || status === (q.archived ? "archive" : q.guide ? "guide" : "own")) &&
      normalizeSearchText([q.question.prompt, q.topic, q.guide, ...q.subjects].join(" ")).includes(
        normalizeSearchText(query.trim()),
      ),
  );
  return (
    <div className={s.bank}>
      <div className={s.head}>
        <h1>Banco de preguntas</h1>
        <button className={s.primary} onClick={() => setEdit(blank)}>
          <Plus size={18} />
          Añadir pregunta
        </button>
      </div>
      <div className={s.filters}>
        <input
          type="search"
          aria-label="Buscar preguntas"
          placeholder="Buscar pregunta, tema o guía"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
        />
        <select aria-label="Materia" value={subject} onChange={(e) => setSubject(e.target.value)}>
          <option value="">Todas las materias</option>
          {bank.subjects.map((x) => (
            <option key={x}>{x}</option>
          ))}
        </select>
        <select aria-label="Origen y estado" value={status} onChange={(e) => setStatus(e.target.value)}>
          <option value="">Todas</option>
          <option value="guide">De guías</option>
          <option value="own">Independientes</option>
          <option value="archive">Archivadas</option>
        </select>
      </div>
      <p role="status">
        {items.length} de {bank.items.length} preguntas
      </p>
      <div className={s.list}>
        {items.slice(0, limit).map((row, i) => (
          <div className={s.record} key={row.id + i}>
            <span>
              {row.question.prompt}
              <small>
                {[...row.subjects, row.topic, row.guide || (row.archived ? "Archivada" : "Independiente")]
                  .filter(Boolean)
                  .join(" · ")}
              </small>
            </span>
            {row.guide ? (
              <a href={"/panel/contenido?id=" + row.id}>Editar en guía</a>
            ) : (
              <button
                onClick={() =>
                  setEdit({
                    id: row.id,
                    version: row.version,
                    subject: row.subject,
                    topic: row.topic,
                    question: row.question,
                    image: row.image,
                    archived: row.archived,
                  })
                }
              >
                Editar
              </button>
            )}
          </div>
        ))}
        {!items.length && <p>No hay preguntas con estos filtros.</p>}
      </div>
      {items.length > limit && <button onClick={() => setLimit(limit + 30)}>Mostrar más</button>}
      {edit && (
        <Editor
          initial={edit}
          subjects={bank.subjects}
          topics={[...new Set(bank.items.flatMap((x) => x.topic.split(", ")).filter(Boolean))]}
          close={() => setEdit(undefined)}
          saved={(result) => {
            setBank(result);
            setEdit(undefined);
          }}
        />
      )}
    </div>
  );
}

function Editor({
  initial,
  subjects,
  topics,
  close,
  saved,
}: {
  initial: BankEdit;
  subjects: string[];
  topics: string[];
  close: () => void;
  saved: (bank: BankAdmin) => void;
}) {
  const [draft, set] = useState(initial);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const q = draft.question;
  const change = (patch: Partial<typeof q>) => set({ ...draft, question: { ...q, ...patch } });
  async function upload(file: File) {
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
      set((current) => ({ ...current, image: src }));
    } catch {
      setError("No se pudo subir la imagen. Vuelve a intentarlo.");
    } finally {
      setBusy(false);
    }
  }
  function cancel() {
    if (!busy && (JSON.stringify(initial) === JSON.stringify(draft) || window.confirm("¿Descartar los cambios?")))
      close();
  }
  async function save() {
    if (busy) return;
    if (!draft.subject && !draft.topic.trim()) return setError("Elige una materia o escribe un tema.");
    const input = BankEditSchema.safeParse(draft);
    if (!input.success)
      return setError(
        "Revisa el enunciado, las opciones y la imagen. Marca la respuesta correcta y usa opciones distintas.",
      );
    setBusy(true);
    try {
      const response = await fetch(api, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(input.data),
        signal: AbortSignal.timeout(20000),
      });
      if (response.status === 409)
        return setError("La pregunta cambió. Conserva tus cambios y actualiza la página antes de editarla.");
      if (!response.ok) throw new Error();
      saved(BankAdminSchema.parse(await response.json()));
    } catch {
      setError("No se pudo confirmar el guardado. Revisa el banco antes de reenviar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <BankDialog title={initial.id ? "Editar pregunta" : "Nueva pregunta"} close={cancel}>
      <form
        className={s.form}
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        <fieldset disabled={busy} className={s.fields}>
          <label>
            Materia
            <select value={draft.subject ?? ""} onChange={(e) => set({ ...draft, subject: e.target.value || null })}>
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
          <label>
            Enunciado
            <textarea
              required
              rows={3}
              maxLength={2000}
              value={q.prompt}
              onChange={(e) => change({ prompt: e.target.value })}
            />
          </label>
          <strong>Opciones · marca la correcta</strong>
          {q.options.map((text, i) => (
            <div key={i} className={s.option}>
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
                      options: q.options.filter((_, j) => j !== i),
                      correctOptionIndex:
                        i === q.correctOptionIndex ? -1 : q.correctOptionIndex - Number(i < q.correctOptionIndex),
                    })
                  }
                >
                  <X />
                </button>
              )}
            </div>
          ))}
          {q.options.length < 8 && (
            <button type="button" onClick={() => change({ options: [...q.options, ""] })}>
              Añadir opción
            </button>
          )}
          <label>
            Explicación
            <textarea
              maxLength={4000}
              value={q.explanation}
              onChange={(e) => change({ explanation: e.target.value })}
            />
          </label>
          {draft.image && (
            <>
              <Image
                unoptimized
                src={draft.image}
                alt="Vista previa"
                width={240}
                height={150}
                style={{ objectFit: "contain" }}
              />
              <button disabled={busy} type="button" onClick={() => set({ ...draft, image: undefined })}>
                Quitar imagen
              </button>
            </>
          )}
          <label>
            Imagen opcional
            <input
              type="file"
              disabled={busy}
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) void upload(file);
                e.target.value = "";
              }}
            />
          </label>
          <label>
            <input
              type="checkbox"
              checked={draft.archived}
              onChange={(e) => set({ ...draft, archived: e.target.checked })}
            />
            Archivar y ocultar del banco
          </label>
        </fieldset>
        {error && <p role="alert">{error}</p>}
        <button disabled={busy} className={s.primary}>
          {busy ? "Guardando…" : "Guardar pregunta"}
        </button>
      </form>
    </BankDialog>
  );
}
