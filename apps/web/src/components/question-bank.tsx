"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import {
  ArrowLeft,
  ArrowRight,
  CaretRight,
  MagnifyingGlass,
  ArrowCounterClockwise,
  CheckCircle,
  MinusCircle,
  XCircle,
  Minus,
  Plus,
  PencilSimple,
  Timer,
  X,
} from "@phosphor-icons/react";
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
import { difficultyLabels } from "./question-bank-difficulty";
import { BankPlayer } from "./question-bank-player";
import { BankDashboard } from "./question-bank-dashboard";
import { ExamReport } from "./question-bank-report";
import bankStyles from "./question-bank.module.css";
import styles from "./question-bank-creator.module.css";

type Selection = Map<string, Entry>;

function GroupRow({
  name,
  entries,
  selected,
  toggle,
  children,
  expanded = false,
  root,
}: {
  name: string;
  entries: Selection;
  selected: Selection;
  toggle: (entries: Selection, checked: boolean) => void;
  children?: () => ReactNode;
  expanded?: boolean;
  root?: boolean;
}) {
  const [open, setOpen] = useState(expanded);
  const total = countEntries(entries);
  let count = 0;
  for (const [key, item] of entries) if (selected.has(key)) count += item.count;
  const partial = count > 0 && count < total;
  return (
    <>
      <div className={styles.row}>
        {children && (
          <button aria-expanded={open} aria-label={name} onClick={() => setOpen(!open)}>
            <CaretRight size={12} weight="fill" />
          </button>
        )}
        <label>
          <input
            type="checkbox"
            aria-label={name}
            disabled={!total}
            checked={total > 0 && count === total}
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
          {root && (total === 1 ? " pregunta" : " preguntas")}
        </span>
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
    <div className={bankStyles.bank}>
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

const difficulties = [1, 2, 3, 4, 5, 0];
const statuses = ["Sin responder", "Incorrectas", "Correctas"];
const icons = [MinusCircle, XCircle, CheckCircle];

function matchesState(q: Entry, state: string, all: boolean) {
  if (state === "Sin responder") return q.last === null;
  if (state === "Incorrectas") return all ? q.incorrect : q.last === false;
  return all ? q.correct : q.last === true;
}

function Creator({ bank, leave, refresh }: { bank: QuestionBank; leave: () => void; refresh: () => void }) {
  const [tab, setTab] = useState(0);
  const [mobile, setMobile] = useState(() => window.matchMedia("(max-width: 800px)").matches);
  useEffect(() => {
    const media = window.matchMedia("(max-width: 800px)");
    const update = () => setMobile(media.matches);
    media.addEventListener("change", update);
    return () => media.removeEventListener("change", update);
  }, []);
  const [query, setQuery] = useState("");
  const [chosen, setChosen] = useState<Selection>(new Map());
  const [limit, setLimit] = useState("");
  const [title, setTitle] = useState("");
  const [mode, setMode] = useState<"study" | "exam">("exam");
  const [adaptive, setAdaptive] = useState(false);
  const [levels, setLevels] = useState(difficulties);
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
  const unassigned = useMemo(() => bank.guides.some((g) => g.questions.some((q) => !q.difficulty)), [bank]);
  const guides = useMemo(
    () =>
      bank.guides.map((g) => ({
        ...g,
        questions: g.questions.filter(
          (q) =>
            levels.includes(q.difficulty ?? 0) &&
            (!marked || q.marked) &&
            (!images || q.hasImage) &&
            (!states.length || states.some((state) => matchesState(q, state, all))),
        ),
      })),
    [bank, marked, images, states, all, levels],
  );
  const pool = useMemo(() => groupBank(bank.guides, "").matches, [bank]);
  const { counts, totals } = useMemo(() => {
    const counts = difficulties.map(() => 0);
    const totals = statuses.map(() => 0);
    for (const q of (chosen.size ? chosen : pool).values()) {
      if ((marked && !q.marked) || (images && !q.hasImage)) continue;
      const level = q.difficulty ?? 0;
      if (!states.length || states.some((state) => matchesState(q, state, all))) {
        counts[level] = (counts[level] ?? 0) + q.count;
      }
      if (levels.includes(level))
        statuses.forEach((state, i) => {
          if (matchesState(q, state, all)) totals[i] = (totals[i] ?? 0) + q.count;
        });
    }
    return { counts, totals };
  }, [pool, chosen, marked, images, states, all, levels]);
  const available = useMemo(() => groupBank(guides, ""), [guides]);
  const { matches: eligible } = available;
  const { matches, subjects } = useMemo(
    () => (query.trim() ? groupBank(guides, query) : available),
    [available, guides, query],
  );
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
        mobile={mobile}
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
    <section className={styles.creator} aria-labelledby="exam-heading">
      <header className={styles.heading}>
        <button disabled={busy} aria-label="Volver al banco" onClick={leave}>
          <ArrowLeft size={21} />
        </button>
        <h1 id="exam-heading">Nuevo examen</h1>
        <button
          disabled={busy}
          onClick={() => {
            setQuery("");
            setChosen(new Map());
            setLimit("");
            setTitle("");
            setMode("exam");
            setStates([]);
            setLevels(difficulties);
            setAll(false);
            setAdaptive(false);
            setImages(false);
            setMarked(false);
            setError("");
          }}
        >
          <ArrowCounterClockwise size={16} /> Restablecer
        </button>
      </header>
      {mobile && (
        <div className={styles.tabs} role="tablist" aria-label="Nuevo examen">
          {["Banco de preguntas", "Configuración"].map((label, i) => (
            <button
              key={label}
              role="tab"
              id={"tab-" + i}
              aria-controls={"panel-" + i}
              aria-selected={tab === i}
              tabIndex={tab === i ? 0 : -1}
              onClick={() => setTab(i)}
              onKeyDown={(event) => {
                if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                  setTab(1 - i);
                  document.getElementById("tab-" + (1 - i))?.focus();
                }
              }}
            >
              {label}
            </button>
          ))}
        </div>
      )}
      <div className={styles.layout} inert={busy}>
        <section
          id="panel-0"
          role={mobile ? "tabpanel" : undefined}
          aria-labelledby={mobile ? "tab-0" : "bank-heading"}
          hidden={mobile && tab !== 0}
          className={styles.list}
        >
          {!mobile && <h2 id="bank-heading">Banco de preguntas</h2>}
          <div className={styles.search}>
            <MagnifyingGlass size={16} />
            <input
              type="search"
              aria-label="Buscar en el banco"
              placeholder="Buscar materia, unidad, tema o guía…"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
            />
            {query && (
              <button aria-label="Limpiar búsqueda" onClick={() => setQuery("")}>
                <X size={15} />
              </button>
            )}
          </div>
          {!matches.size && (
            <p role="status">No hay coincidencias. Revisa la búsqueda o los filtros.</p>
          )}
          {subjects.length > 0 && (
            <div key={String(searching)}>
              <GroupRow
                root
                name={searching ? "Todos los resultados" : "Todas las preguntas"}
                entries={matches}
                selected={selected}
                toggle={toggle}
              />
              {subjects.map((subject) => (
                <GroupRow key={subject.name} {...subject} expanded={searching} selected={selected} toggle={toggle}>
                  {() =>
                    subject.units.map((unit) => {
                      const topics = () =>
                        unit.topics.map((topic) => (
                          <GroupRow key={topic.name} {...topic} selected={selected} toggle={toggle} />
                        ));
                      if (!unit.name && subject.units.length === 1) return topics();
                      return (
                        <GroupRow
                          key={unit.name}
                          name={unit.name || "Sin unidad"}
                          entries={unit.entries}
                          expanded={searching}
                          selected={selected}
                          toggle={toggle}
                        >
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
        <section
          id="panel-1"
          role={mobile ? "tabpanel" : undefined}
          aria-labelledby={mobile ? "tab-1" : "config-heading"}
          hidden={mobile && tab !== 1}
          className={styles.form}
        >
          <h2 id="config-heading">Configuración del examen</h2>
          <label className={styles.name}>
            Nombre de la evaluación
            <span>
              <input maxLength={100} value={title} placeholder={name} onChange={(e) => setTitle(e.target.value)} />
              <PencilSimple size={16} />
            </span>
          </label>
          <div>
            <strong>Modo de sesión</strong>
            <div className={styles.segment}>
              <button aria-pressed={mode === "study"} onClick={() => setMode("study")}>
                Estudio
              </button>
              <button aria-pressed={mode === "exam"} onClick={() => setMode("exam")}>
                Examen
              </button>
            </div>
            <small>
              <Timer size={14} />
              {mode === "exam"
                ? "Con cronómetro global y navegación estricta (sin retroceso)."
                : "Corrección después de cada respuesta."}
            </small>
          </div>
          <div>
            <strong>Dificultad</strong>
            {difficulties
              .filter((n) => n || unassigned)
              .map((n) => (
                <label key={n} className={styles.level}>
                  <input
                    type="checkbox"
                    aria-label={difficultyLabels[n]}
                    checked={levels.includes(n)}
                    onChange={(e) => setLevels(e.target.checked ? [...levels, n] : levels.filter((x) => x !== n))}
                  />
                  {difficultyLabels[n]}
                  {!!n && (
                    <span className={styles.dots} aria-hidden="true">
                      {[1, 2, 3, 4, 5].map((i) => (
                        <i key={i} data-filled={i <= n} />
                      ))}
                    </span>
                  )}
                  <span className={styles.line} />
                  <span>{counts[n]}</span>
                </label>
              ))}
          </div>
          <div className={styles.states}>
            <strong>Estado de las preguntas</strong>
            {statuses.map((state, i) => {
              const Icon = icons[i] ?? MinusCircle;
              return (
                <label key={state}>
                  <input
                    type="checkbox"
                    aria-label={state}
                    checked={states.includes(state)}
                    onChange={(e) =>
                      setStates(e.target.checked ? [...states, state] : states.filter((x) => x !== state))
                    }
                  />
                  <Icon size={16} color={["#516079", "#c73531", "#218553"][i]} />
                  {state}
                  <span>{totals[i]}</span>
                </label>
              );
            })}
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
          </div>
          <details open>
            <summary>
              <CaretRight size={12} weight="fill" />
              Filtros adicionales{marked || images || adaptive ? " · activos" : ""}
            </summary>
            <label>
              Solo preguntas con imágenes
              <input type="checkbox" checked={images} onChange={(e) => setImages(e.target.checked)} />
            </label>
            {marks.size > 0 && (
              <label>
                Solo marcadas
                <input type="checkbox" checked={marked} onChange={(e) => setMarked(e.target.checked)} />
              </label>
            )}
            <label>
              Selección adaptativa
              <input type="checkbox" checked={adaptive} onChange={(e) => setAdaptive(e.target.checked)} />
            </label>
            {adaptive && <small>Primero los errores recientes, luego las nuevas.</small>}
          </details>
        </section>
      </div>
      <footer className={styles.footer}>
        <label htmlFor="exam-size">Preguntas</label>
        <div className={styles.stepper}>
          <button
            aria-label="Quitar una pregunta"
            disabled={busy || !max || size <= 1}
            onClick={() => setLimit(String(Math.min(size - 1, max)))}
          >
            <Minus />
          </button>
          <input
            id="exam-size"
            type="number"
            inputMode="numeric"
            min={1}
            max={max || 1}
            disabled={!quantity || busy}
            placeholder={String(max)}
            value={limit}
            onChange={(event) => setLimit(event.target.value)}
          />
          <button
            aria-label="Añadir una pregunta"
            disabled={busy || size >= max}
            onClick={() => setLimit(String(Math.max(1, size + 1)))}
          >
            <Plus />
          </button>
        </div>
        <span aria-live="polite">/ {quantity}</span>
        <button disabled={!valid || busy} onClick={start}>
          {busy ? "Preparando…" : "Iniciar examen"} <ArrowRight size={16} />
        </button>
        {error && <span role="alert">{error}</span>}
        {!!quantity && !valid && <span role="alert">Elige entre 1 y {max} preguntas.</span>}
      </footer>
    </section>
  );
}
