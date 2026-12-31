"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, CaretRight, MagnifyingGlass, Shuffle } from "@phosphor-icons/react";
import {
  BankExamSchema,
  BankFeedbackSchema,
  BankResultSchema,
  type BankExam,
  type BankResult,
  QuestionBankSchema,
  type QuestionBank,
} from "@cediah/contracts";
import { countEntries, groupBank, type Entry } from "@/lib/question-bank";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import { Difficulty, difficultyLabels } from "./question-bank-difficulty";
import { BankPlayer } from "./question-bank-player";
import { BankDashboard } from "./question-bank-dashboard";
import { ExamReport } from "./question-bank-report";
import styles from "./question-bank.module.css";

type Selection = Map<string, Entry>;

function GroupRow({
  name,
  entries,
  selected,
  toggle,
  children,
  expanded = false,
}: {
  name: string;
  entries: Selection;
  selected: Selection;
  toggle: (entries: Selection, checked: boolean) => void;
  children?: () => ReactNode;
  expanded?: boolean;
}) {
  const [open, setOpen] = useState(expanded);
  const total = countEntries(entries);
  let count = 0;
  for (const [key, item] of entries) if (selected.has(key)) count += item.count;
  const partial = count > 0 && count < total;
  return (
    <>
      <div className={styles.row}>
        <label>
          <input
            type="checkbox"
            aria-label={name}
            checked={count === total}
            ref={(node) => {
              if (node) node.indeterminate = partial;
            }}
            onChange={(event) => toggle(entries, event.target.checked)}
          />
          {name}
        </label>
        <span>
          {partial ? count + " / " : ""}
          {total}
        </span>
        {children && (
          <button aria-expanded={open} aria-label={name} onClick={() => setOpen(!open)}>
            <CaretRight size={17} weight="bold" />
          </button>
        )}
      </div>
      {open && children && <div className={styles.nested}>{children()}</div>}
    </>
  );
}

export function QuestionBankScreen() {
  const [bank, setBank] = useState<QuestionBank>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [creating, setCreating] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/question-bank", { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error();
      const data = QuestionBankSchema.parse(await response.json());
      if (!controller.signal.aborted) setBank(data);
    }
    load().catch(() => {
      if (!controller.signal.aborted) setFailed(true);
    });
    return () => controller.abort();
  }, [retry]);

  if (failed)
    return (
      <p role="alert">
        No pudimos cargar el banco.{" "}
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
  if (!bank) return <p role="status">Cargando banco…</p>;
  return (
    <div className={styles.bank}>
      {creating ? (
        <Creator
          bank={bank}
          leave={() => setCreating(false)}
          refresh={() => {
            setCreating(false);
            setBank(undefined);
            setRetry((n) => n + 1);
          }}
        />
      ) : (
        <BankDashboard history={bank.history} create={() => setCreating(true)} />
      )}
    </div>
  );
}

async function send(body: object) {
  const response = await fetch("/api/question-bank", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(20000),
  }).catch(() => null);
  if (!response?.ok)
    throw new Error(
      response?.status === 409
        ? "El examen cambió o caducó. Actualiza el banco."
        : "No se pudo guardar. Vuelve a intentarlo.",
    );
  return response.json();
}

function Creator({ bank, leave, refresh }: { bank: QuestionBank; leave: () => void; refresh: () => void }) {
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Selection>(new Map());
  const [limit, setLimit] = useState("");
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"study" | "exam">("exam");
  const [adaptive, setAdaptive] = useState(false);
  const [levels, setLevels] = useState<number[]>([]);
  const [states, setStates] = useState<string[]>([]);
  const [all, setAll] = useState(false);
  const [marked, setMarked] = useState(false);
  const [images, setImages] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [exam, setExam] = useState<BankExam>();
  const [saved, setSaved] = useState<BankResult>();
  const [marks, setMarks] = useState(
    () => new Set(bank.guides.flatMap((g) => g.questions.filter((q) => q.marked).map((q) => q.key))),
  );
  useBodyScrollLock(!!exam && !saved);
  const guides = useMemo(
    () =>
      bank.guides.map((g) => ({
        ...g,
        questions: g.questions.filter(
          (q) =>
            (!levels.length || levels.includes(q.difficulty ?? 0)) &&
            (!marked || q.marked) &&
            (!images || q.hasImage) &&
            (!states.length ||
              (states.includes("Sin responder") && q.last === null) ||
              (states.includes("Incorrectas") && (all ? q.incorrect : q.last === false)) ||
              (states.includes("Correctas") && (all ? q.correct : q.last === true))),
        ),
      })),
    [bank, marked, images, states, all, levels],
  );
  const { matches, subjects } = useMemo(() => groupBank(guides, query), [guides, query]);
  const eligible = useMemo(() => groupBank(guides, "").matches, [guides]);
  const selected = new Map([...chosen].filter(([key]) => eligible.has(key)));
  const searching = !!query.trim();
  function toggle(entries: Selection, checked: boolean) {
    const next = new Map(chosen);
    for (const [key, entry] of entries) {
      if (checked) next.set(key, entry);
      else next.delete(key);
    }
    setChosen(next);
  }
  const quantity = countEntries(selected);
  const max = Math.min(500, quantity);
  const size = limit ? Number(limit) : max;
  const valid = Number.isInteger(size) && size > 0 && size <= max;
  const name = title.trim() || "Examen " + (bank.history.length + 1);
  async function start() {
    if ((!exam && !valid) || busy) return;
    setBusy(true);
    setError("");
    try {
      const keys = exam?.questions.map((q) => q.key) ?? [...selected.keys()];
      const opened = BankExamSchema.parse(
        await send({ action: "start", title: name, mode, keys, count: size, adaptive, repeat: !!exam }),
      );
      setMarks(new Set(opened.questions.filter((q) => q.marked).map((q) => q.key)));
      setExam(opened);
      setSaved(undefined);
    } catch {
      setError("No se pudo iniciar. Reintenta o actualiza el banco.");
    } finally {
      setBusy(false);
    }
  }
  if (saved) return <ExamReport result={saved} close={refresh} repeat={start} busy={busy} error={error} />;
  if (exam)
    return createPortal(
      <BankPlayer
        key={exam.id}
        title={name}
        questions={exam.questions}
        study={mode === "study"}
        marked={marks}
        mark={async (key) => {
          await send({ action: "mark", id: exam.id, key, marked: !marks.has(key) });
          const next = new Set(marks);
          if (marks.has(key)) next.delete(key);
          else next.add(key);
          setMarks(next);
        }}
        check={async (key, answer) =>
          BankFeedbackSchema.parse(await send({ action: "check", id: exam.id, key, answer }))
        }
        report={async (key) => {
          await send({ action: "report", id: exam.id, key });
        }}
        finish={async (answers) =>
          setSaved(BankResultSchema.parse(await send({ action: "finish", id: exam.id, answers })))
        }
      />,
      document.body,
    );
  return (
    <>
      <div className={styles.heading}>
        <button disabled={busy} aria-label="Volver al banco" onClick={leave}>
          <ArrowLeft size={21} />
        </button>
        <h1>Nuevo examen</h1>
        <button
          disabled={busy}
          onClick={() => {
            setQuery("");
            setChosen(new Map());
            setLimit("");
            setTitle("");
            setMode("exam");
            setStates([]);
            setLevels([]);
            setAll(false);
            setAdaptive(false);
            setImages(false);
            setMarked(false);
            setError("");
          }}
        >
          Restablecer
        </button>
      </div>
      <div className={styles.layout} inert={busy}>
        <div>
          <section className={styles.list} aria-label="Selección de preguntas">
            <label className={styles.search}>
              <MagnifyingGlass size={20} />
              <input
                type="search"
                aria-label="Buscar en el banco"
                placeholder="Buscar materia, unidad, tema o guía"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
              />
            </label>
            {!matches.size ? (
              <p role="status">No hay coincidencias. Prueba con otro término.</p>
            ) : (
              <div key={String(searching)}>
                <GroupRow
                  name={searching ? "Todos los resultados" : "Todas las preguntas"}
                  entries={matches}
                  selected={selected}
                  toggle={toggle}
                />
                {subjects.map((subject) => (
                  <GroupRow key={subject.name} {...subject} expanded={searching} selected={selected} toggle={toggle}>
                    {() =>
                      subject.units.map((unit) => {
                        const topics = () => unit.topics.map((topic) => (
                          <GroupRow key={topic.name} {...topic} selected={selected} toggle={toggle} />
                        ));
                        if (!unit.name && subject.units.length === 1) return topics();
                        return (
                          <GroupRow key={unit.name} name={unit.name || "Sin unidad"} entries={unit.entries}
                            expanded={searching} selected={selected} toggle={toggle}>
                            {topics}
                          </GroupRow>
                        );
                      })
                    }
                  </GroupRow>
                ))}
              </div>
            )}
          </section>
        </div>
        <section className={styles.form}>
          <label>
            Nombre
            <input maxLength={100} value={title} placeholder={name} onChange={(e) => setTitle(e.target.value)} />
          </label>
          <div className={styles.segment}>
            <button aria-pressed={mode === "study"} onClick={() => setMode("study")}>
              Estudio
            </button>
            <button aria-pressed={mode === "exam"} onClick={() => setMode("exam")}>
              Examen
            </button>
          </div>
          <small>
            {mode === "exam" ? "Con cronómetro total y sin volver atrás." : "Corrección después de cada respuesta."}
          </small>
          <details>
            <summary>Dificultad · {levels.length ? levels.map(n => difficultyLabels[n]).join(", ") : "Todas"}</summary>
            {[1, 2, 3, 4, 5, 0].map(n => (
              <label key={n}>
                <input type="checkbox" aria-label={difficultyLabels[n]} checked={levels.includes(n)}
                  onChange={e => setLevels(e.target.checked ? [...levels, n] : levels.filter(x => x !== n))} />
                <Difficulty value={n} />
                {difficultyLabels[n]}
              </label>
            ))}
          </details>
          <strong>Estado de las preguntas</strong>
          {["Sin responder", "Incorrectas", "Correctas"].map((state) => (
            <label key={state}>
              <input
                type="checkbox"
                checked={states.includes(state)}
                onChange={(e) => setStates(e.target.checked ? [...states, state] : states.filter((x) => x !== state))}
              />
              {state}
            </label>
          ))}
          {states.some((x) => x !== "Sin responder") && (
            <select
              aria-label="Intentos"
              value={all ? "all" : "last"}
              onChange={(e) => setAll(e.target.value === "all")}
            >
              <option value="last">Último intento</option>
              <option value="all">Cualquier intento</option>
            </select>
          )}
          <label>
            <input type="checkbox" checked={adaptive} onChange={(e) => setAdaptive(e.target.checked)} />
            Selección adaptativa
          </label>
          {adaptive && <small>Primero los errores recientes, luego las nuevas.</small>}
          <details>
            <summary>Más filtros{marked || images ? " · activos" : ""}</summary>
            <label>
              <input type="checkbox" checked={marked} onChange={(e) => setMarked(e.target.checked)} />
              Solo marcadas
            </label>
            <label>
              <input type="checkbox" checked={images} onChange={(e) => setImages(e.target.checked)} />
              Solo con imagen
            </label>
          </details>
        </section>
      </div>
      <div className={styles.footer}>
        <div>
          <strong aria-live="polite">{quantity === 1 ? "1 seleccionada" : quantity + " seleccionadas"}</strong>
          <span>
            <Shuffle size={17} />
            {adaptive ? "Adaptativo" : "Orden aleatorio"}
          </span>
        </div>
        <label>
          Preguntas
          <input
            type="number"
            placeholder={quantity > 500 ? "500" : "Todas"}
            min={1}
            max={max || 1}
            disabled={!quantity}
            value={limit}
            onChange={(event) => setLimit(event.target.value)}
          />
        </label>
        <button disabled={!valid || busy} onClick={start}>
          {busy ? "Preparando…" : "Iniciar examen"} <ArrowRight size={19} weight="bold" />
        </button>
        {error && <span role="alert">{error}</span>}
        {!!quantity && !valid && <span role="alert">Elige entre 1 y {max} preguntas.</span>}
      </div>
    </>
  );
}
