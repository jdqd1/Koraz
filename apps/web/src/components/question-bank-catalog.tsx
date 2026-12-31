import { useEffect, useState, useRef } from "react";
import { BookOpen, CaretRight, CloudArrowUp, FolderOpen, MagnifyingGlass, PencilSimple, Plus, Trash } from "@phosphor-icons/react";
import { BankAdminSchema, BankImportSchema, BankSavedSchema, type BankAdmin, type BankEdit } from "@cediah/contracts";
import { BankDialog } from "./question-bank-report";
import s from "./question-bank.module.css";

const api = "/api/admin/question-bank";
async function post(body: unknown) {
  const res = await fetch(api, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(45000),
  });
  if (res.status === 409) return false;
  if (!res.ok) throw new Error();
  return BankSavedSchema.parse(await res.json()).saved;
}
type Folder = NonNullable<BankAdmin["folders"]>[number];
type Change = { action: "create" | "rename" | "remove"; subject: string; topic: string; unit?: string; kind: "materia" | "unidad" | "tema" };
const normalize = (x: string) =>
  x
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();

export function BankCatalog({
  initial,
  open,
}: {
  initial: string | null;
  open: (subject: string, topic: string, unit: string) => void;
}) {
  const [units, setUnits] = useState<NonNullable<BankAdmin["units"]>>([]);
  const [rows, setRows] = useState<Folder[]>(),
    [error, setError] = useState(""),
    [retry, reload] = useState(0);
  const [search, find] = useState(""),
    [expanded, expand] = useState<string[]>(initial ? [initial] : []);
  const [edit, change] = useState<Change>(),
    [problem, report] = useState(""),
    [busy, setBusy] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    fetch(api + "?view=catalog", { cache: "no-store", signal: controller.signal })
      .then(async (r) => {
        if (!r.ok) throw new Error();
        const data = BankAdminSchema.parse(await r.json());
        if (!controller.signal.aborted) { setRows(data.folders ?? []); setUnits(data.units ?? []); }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("No se pudieron cargar las materias.");
      });
    return () => controller.abort();
  }, [retry]);
  const groups = new Map<string, Folder[]>();
  for (const row of rows ?? []) {
    if (!groups.has(row.subject)) groups.set(row.subject, []);
    if (row.topic) groups.get(row.subject)!.push(row);
  }
  const names = (subject: string) => units.filter(u => u.subject === subject).map(u => u.name);
  const term = normalize(search);
  const visible = [...groups].filter(
    ([name, topics]) => normalize(name).includes(term) || names(name).some(u => normalize(u).includes(term)) || topics.some((t) => normalize(t.topic).includes(term)),
  );
  function start(value: Change) {
    report("");
    change(value);
  }
  const branch = edit?.action === "remove" && edit.kind !== "materia"
    ? groups.get(edit.subject)?.filter(t => edit.topic ? t.topic === edit.topic : t.unit === edit.unit)
    : undefined;
  const count = branch?.reduce((sum, t) => sum + t.count, 0);
  function actions(subject: string, unit?: string, topic = "") {
    const kind = topic ? "tema" : unit !== undefined ? "unidad" : "materia",
      label = kind + " " + (topic || unit || subject);
    const occupied = kind === "materia" && (!!groups.get(subject)?.length || !!names(subject).length);
    const add = kind === "materia" ? "Nueva unidad en " + subject : "Nuevo tema en " + (unit || "Sin unidad") + " · " + subject;
    return (
      <div className={s.tools}>
        {!topic && (
          <button className={s.add} aria-label={add} title={add}
            onClick={() => start({ action: "create", kind: kind === "materia" ? "unidad" : "tema", subject, topic, unit })}>
            <Plus size={19} weight="bold" />
          </button>
        )}
        {(unit !== "" || topic) && <>
          <button
            aria-label={"Editar " + label}
            title="Cambiar nombre"
            onClick={() => start({ action: "rename", subject, topic, unit, kind })}
          >
            <PencilSimple size={18} />
          </button>
          <button
            aria-label={"Eliminar " + label}
            disabled={occupied}
            title={occupied ? "La materia debe estar vacía" : "Eliminar " + label}
            onClick={() => start({ action: "remove", subject, topic, unit, kind })}
          >
            <Trash size={18} />
          </button>
        </>}
      </div>
    );
  }
  async function submit(name: string, unit: string) {
    if (!edit || busy) return;
    const { action, kind, subject, topic } = edit;
    const target =
      branch ? { action: "removeBranch", subject, unit: edit.unit || null, topic: topic || null,
        confirmed: branch.map(({ topic, count }) => ({ topic, count })) }
      : kind === "unidad" ? { action: action + "Unit", subject, unit: edit.unit, name }
      : action === "create"
        ? { action, subject: subject || name, topic: subject ? name : "", unit: unit || undefined }
        : { action, subject, topic, name: action === "rename" ? name : undefined };
    setBusy(true);
    try {
      if (action === "rename" && kind === "tema" && unit !== (edit.unit ?? "") && name !== topic) {
        // A single request keeps a rename and a move atomic.
        Object.assign(target, { unit: unit || null });
      }
      const moving = action === "rename" && kind === "tema" && name === topic;
      if (!(await post(moving ? { action: "assignUnit", subject, topic, unit: unit || null } : target)))
        return report(
          action === "remove" ? "El contenido cambió. Actualiza el banco y revisa la selección antes de eliminar."
          : "Comprueba que el nombre sea único. Los temas compartidos entre materias se editan por pregunta.",
        );
      change(undefined);
      find("");
      setError("");
      reload((n) => n + 1);
      if (action !== "remove") expand((prev) => [...prev, kind === "materia" ? name : subject]);
    } catch {
      report("No se confirmó el cambio. Revisa el banco antes de reintentar.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={s.bank}>
      <div className={s.head}>
        <h1>Banco de preguntas</h1>
        <button
          className={s.primary}
          onClick={() => start({ action: "create", subject: "", topic: "", kind: "materia" })}
        >
          <Plus size={18} />
          Nueva materia
        </button>
      </div>
      <div className={s.list}>
        <label className={s.search}>
          <MagnifyingGlass size={20} />
          <input
            type="search"
            aria-label="Buscar materia, unidad o tema"
            placeholder="Buscar materia, unidad o tema"
            value={search}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        {error ? (
          <p role="alert">
            {error}{" "}
            <button
              onClick={() => {
                setError("");
                reload((n) => n + 1);
              }}
            >
              Reintentar
            </button>
          </p>
        ) : !rows ? (
          <p>Cargando materias…</p>
        ) : !visible.length ? (
          <p>{term ? "No se encontraron materias ni temas." : "Crea una materia para empezar."}</p>
        ) : null}
        {visible.map(([subject, topics]) => {
          const show = expanded.includes(subject) || !!term;
          return (
            <section className={s.folder} key={subject}>
              <div>
                <button
                  className={s.disclosure}
                  aria-expanded={show}
                  onClick={() => {
                    find("");
                    expand(show ? expanded.filter((x) => x !== subject) : [...expanded, subject]);
                  }}
                >
                  <BookOpen size={22} weight="duotone" />
                  <span>
                    {subject}
                    <small>
                      {topics.length} {topics.length === 1 ? "tema" : "temas"}
                    </small>
                  </span>
                  <CaretRight size={17} />
                </button>
                {actions(subject)}
              </div>
              {show && (
                <div className={s.children}>
                  {[...names(subject), ""].map(unit => {
                    const matches = normalize(subject).includes(term) || normalize(unit || "Sin unidad").includes(term);
                    const children = topics.filter(t => (t.unit ?? "") === unit && (matches || normalize(t.topic).includes(term)));
                    if (!matches && !children.length) return null;
                    return <section key={unit} className={s.unit}>
                      <header><FolderOpen size={19} weight="duotone" />
                        <strong>{unit || "Sin unidad"}</strong>
                        {actions(subject, unit)}
                      </header>
                      <div className={s.children}>
                        {children.map(({ topic, count }) => (
                          <div key={topic}>
                            <button onClick={() => open(subject, topic, unit)}>
                              <span>{topic}</span>
                              <small>{count} {count === 1 ? "pregunta" : "preguntas"}</small>
                              <CaretRight />
                            </button>
                            {actions(subject, unit, topic)}
                          </div>
                        ))}
                      </div>
                    </section>;
                  })}
                </div>
              )}
            </section>
          );
        })}
      </div>
      {edit && (
        <BankDialog
          title={
            (edit.action === "remove"
              ? "Eliminar "
              : edit.action === "rename"
                ? "Editar "
                : edit.kind === "tema"
                  ? "Nuevo "
                  : "Nueva ") + edit.kind
          }
          close={() => {
            if (!busy) change(undefined);
          }}
        >
          <form
            className={s.form}
            tabIndex={-1}
            onSubmit={(e) => {
              e.preventDefault();
              e.currentTarget.focus();
              const values = new FormData(e.currentTarget);
              void submit(String(values.get("name") ?? "").trim(), String(values.get("unit") ?? ""));
            }}
          >
            {edit.kind === "tema" && edit.action !== "remove" && <label>Unidad
              <select name="unit" defaultValue={edit.unit ?? ""}>
                <option value="">Sin unidad</option>
                {names(edit.subject).map(u => <option key={u}>{u}</option>)}
              </select>
            </label>}
            {edit.action === "remove" ? (
              <div>
                <p>¿Eliminar «{edit.topic || edit.unit || edit.subject}»{branch ? " de «" + edit.subject + "»" : " del banco"}?</p>
                {!!branch?.length && <p>
                  {edit.kind === "unidad" && <>Temas que se eliminarán: {branch.length}. </>}
                  {!!count && <>Preguntas en esta ubicación: {count}. Se eliminarán de aquí y se conservarán las copias compartidas en otras ubicaciones. </>}
                  Esta acción no se puede deshacer.
                </p>}
              </div>
            ) : (
              <label>
                Nombre{edit.kind === "tema" ? " · " + edit.subject : ""}
                <input
                  name="name"
                  required
                  pattern=".*\S.*"
                  maxLength={120}
                  defaultValue={edit.action === "rename" ? edit.topic || edit.unit || edit.subject : ""}
                />
              </label>
            )}
            {problem && <p role="alert">{problem}</p>}
            <div className={s.save}>
              <button type="button" disabled={busy} onClick={() => change(undefined)}>
                Cancelar
              </button>
              <button disabled={busy} className={edit.action === "remove" ? s.danger : s.primary}>
                {edit.action === "remove" ? "Eliminar" : "Guardar"}
              </button>
            </div>
          </form>
        </BankDialog>
      )}
    </div>
  );
}

export function BankUpload({ subject, topic, review }: { subject: string; topic: string; review: (items: BankEdit[]) => void }) {
  const input = useRef<HTMLInputElement>(null);
  const [drag, setDrag] = useState(false),
    [busy, setBusy] = useState(false),
    [message, notify] = useState("");
  const [files, setFiles] = useState<{ bank?: unknown; cards?: unknown }>({});
  async function load(list: File[]) {
    if (!list.length || busy) return;
    setBusy(true);
    notify("");
    try {
      const next = list.length === 2 ? ({} as typeof files) : { ...files };
      const seen = new Set();
      for (const file of list) {
        if (file.size > 8 * 1024 * 1024) throw new Error();
        const doc = JSON.parse(await file.text());
        const key =
          doc.formato === "koraz-editorial-1" ? "bank" : doc.formato === "koraz-flashcards-1" ? "cards" : null;
        if (!key || seen.has(key)) throw new Error();
        seen.add(key);
        if (key === "bank" && doc.preguntas?.some((q: { flashcard?: unknown }) => q.flashcard) && list.length === 1)
          delete next.cards;
        next[key] = doc;
      }
      if (new Blob([JSON.stringify(next)]).size > 9 * 1024 * 1024) throw new Error();
      const result = BankImportSchema.safeParse({ action: "import", subject, topic, ...next });
      if (result.success && result.data.questions.every(q => q.card)) {
        review(result.data.questions.map(question => ({ subject, topic, archived: false, question })));
        return;
      }
      const bank = next.bank as { preguntas?: { flashcard?: unknown }[] } | undefined;
      if (list.length === 1 && (!bank || (!next.cards && bank.preguntas?.length && bank.preguntas.every(q => !q.flashcard)))) {
        setFiles(next);
        notify(bank ? "Añade el JSON de flashcards del mismo lote antiguo o selecciona el JSON unificado." : "Falta el JSON de preguntas del lote antiguo.");
        return;
      }
      setFiles({});
      notify("Revisa las preguntas y sus flashcards. " + (result.success ? "" : result.error.issues[0]?.path.join(" · ")));
    } catch {
      setFiles({});
      notify("Usa un JSON de Koraz con una flashcard por pregunta. Máximo 8 MB por archivo.");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={s.importer}>
      <input
        hidden
        ref={input}
        type="file"
        multiple
        accept=".json,application/json"
        onChange={(e) => {
          void load(Array.from(e.target.files ?? []));
          e.target.value = "";
        }}
      />
      <button
        className={s.drop}
        data-drag={drag}
        disabled={busy}
        onClick={() => input.current?.click()}
        onDragOver={(e) => {
          e.preventDefault();
          setDrag(true);
        }}
        onDragLeave={() => setDrag(false)}
        onDrop={(e) => {
          e.preventDefault();
          setDrag(false);
          void load(Array.from(e.dataTransfer.files));
        }}
      >
        <CloudArrowUp size={26} />
        Suelta aquí el JSON de preguntas o selecciónalo para revisarlo
      </button>
      {(!!files.bank || !!files.cards) && (
        <button disabled={busy} onClick={() => { setFiles({}); notify(""); }}>Cancelar</button>
      )}
      {message && <p role="status">{message}</p>}
    </div>
  );
}
