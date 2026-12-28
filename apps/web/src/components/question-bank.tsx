"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowRight, CaretRight, CheckCircle, Exam, ListChecks, MagnifyingGlass, Shuffle, Target } from "@phosphor-icons/react";
import { BankStatsSchema, QuestionBankSchema, type QuestionBank } from "@cediah/contracts";
import { drawExam, groupBank, type Entry } from "@/lib/question-bank";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import { GuideQuizModal } from "./guide-quiz-modal";
import styles from "./question-bank.module.css";

type Selection = Map<string, Entry>;

function GroupRow({ name, entries, selected, toggle, children, expanded = false }: {
  name: string; entries: Selection; selected: Selection;
  toggle: (entries: Selection, checked: boolean) => void;
  children?: () => ReactNode; expanded?: boolean;
}) {
  const [open, setOpen] = useState(expanded);
  let count = 0;
  for (const key of entries.keys()) if (selected.has(key)) count++;
  const partial = count > 0 && count < entries.size;
  return <>
    <div className={styles.row}>
      <label>
        <input type="checkbox" aria-label={name} checked={count === entries.size}
          ref={node => { if (node) node.indeterminate = partial; }}
          onChange={event => toggle(entries, event.target.checked)} />
        {name}
      </label>
      <span>{partial ? count + " / " : ""}{entries.size}</span>
      {children && <button aria-expanded={open} aria-label={name} onClick={() => setOpen(!open)}>
        <CaretRight size={17} weight="bold" />
      </button>}
    </div>
    {open && children && <div className={styles.nested}>{children()}</div>}
  </>;
}

export function QuestionBankScreen() {
  const [bank, setBank] = useState<QuestionBank>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  const [query, setQuery] = useState("");
  const [selected, setSelected] = useState<Selection>(new Map());
  const [limit, setLimit] = useState("");
  const [exam, setExam] = useState<{ id: string; entries: Entry[] }>();
  useBodyScrollLock(!!exam);
  useEffect(() => {
    const controller = new AbortController();
    async function load() {
      const response = await fetch("/api/question-bank", { cache: "no-store", signal: controller.signal });
      if (!response.ok) throw new Error();
      const data = QuestionBankSchema.parse(await response.json());
      if (!controller.signal.aborted) setBank(data);
    }
    load().catch(() => { if (!controller.signal.aborted) setFailed(true); });
    return () => controller.abort();
  }, [retry]);

  const { matches, subjects } = useMemo(() => groupBank(bank?.guides ?? [], query), [bank, query]);
  const searching = !!query.trim();
  function toggle(entries: Selection, checked: boolean) {
    const next = new Map(selected);
    for (const [key, entry] of entries) {
      if (checked) next.set(key, entry);
      else next.delete(key);
    }
    setSelected(next);
    if (Number(limit) > next.size) setLimit("");
  }
  const size = limit ? Number(limit) : selected.size;
  const valid = Number.isInteger(size) && size > 0 && size <= selected.size;
  function start() {
    if (valid) setExam({ id: crypto.randomUUID(), entries: drawExam(selected, size) });
  }

  async function save(indices: number[]) {
    if (!exam) return;
    const answers = Object.fromEntries(exam.entries.map((entry, i) => [entry.key, indices[i]]));
    const response = await fetch("/api/question-bank", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: exam.id, answers }),
      signal: AbortSignal.timeout(20000),
    }).catch(() => null);
    if (!response?.ok) throw new Error(response?.status === 409
      ? "Una pregunta cambió o dejó de estar disponible. Actualiza la página para crear otro examen."
      : "No pudimos guardar el resultado. Tus respuestas siguen aquí.");
    const result = BankStatsSchema.safeParse(await response.json().catch(() => null));
    if (!result.success) throw new Error("No pudimos confirmar el resultado. Vuelve a intentarlo.");
    const stats = result.data;
    setBank(current => current && { ...current, stats });
  }

  const stats = bank?.stats;
  return <div className={styles.bank}>
    <h1>Banco de preguntas</h1>
    {failed ? <p role="alert">No pudimos cargar el banco. <button onClick={() => {
      setFailed(false); setRetry(retry + 1);
    }}>Reintentar</button></p> : !stats ? <p role="status">Cargando preguntas…</p> : <>
      <dl className={styles.stats} aria-label="Historial de exámenes terminados">
        <div><dt><Exam />Exámenes</dt><dd>{stats.exams}</dd></div>
        <div><dt><ListChecks />Respuestas</dt><dd>{stats.answered}</dd></div>
        <div><dt><CheckCircle />Correctas</dt><dd>{stats.correct}</dd></div>
        <div><dt><Target />Acierto</dt><dd>{stats.answered ? Math.round(stats.correct * 100 / stats.answered) + "%" : "—"}</dd></div>
      </dl>
      {!bank.guides.length ? <p role="status">Todavía no tienes preguntas disponibles en las guías.</p> : <>
        <div className={styles.heading}>
          <h2>Nuevo examen</h2>
          {selected.size > 0 && <button onClick={() => toggle(selected, false)}>Limpiar selección</button>}
        </div>
        <section className={styles.list} aria-label="Selección de preguntas">
          <label className={styles.search}>
            <MagnifyingGlass size={20} />
            <input type="search" aria-label="Buscar en el banco" placeholder="Buscar materia, tema o pregunta" value={query}
              onChange={event => setQuery(event.target.value)} />
          </label>
          {!matches.size ? <p role="status">No hay coincidencias. Prueba con otro término.</p> :
            <div key={String(searching)}>
              <GroupRow name={searching ? "Todos los resultados" : "Todas las preguntas"} entries={matches} selected={selected} toggle={toggle} />
              {subjects.map(subject => <GroupRow key={subject.name} {...subject} expanded={searching} selected={selected} toggle={toggle}>
                {() => subject.topics.map(topic => <GroupRow key={topic.name} {...topic} expanded={searching} selected={selected} toggle={toggle}>
                  {() => Array.from(topic.entries.values(), entry => <label className={styles.prompt} key={entry.key}>
                    <input type="checkbox" checked={selected.has(entry.key)}
                      onChange={event => toggle(new Map([[entry.key, entry]]), event.target.checked)} />
                    {entry.question.prompt}
                  </label>)}
                </GroupRow>)}
              </GroupRow>)}
            </div>}
        </section>
        <div className={styles.footer}>
          <div>
            <strong aria-live="polite">{selected.size === 1 ? "1 seleccionada" : selected.size + " seleccionadas"}</strong>
            <span><Shuffle size={17} /> Orden aleatorio</span>
          </div>
          <label>Preguntas
            <input type="number" placeholder="Todas" min={1} max={selected.size || 1} disabled={!selected.size}
              value={limit} onChange={event => setLimit(event.target.value)} />
          </label>
          <button disabled={!valid} onClick={start}>Iniciar examen <ArrowRight size={19} weight="bold" /></button>
          {!!selected.size && !valid && <span role="alert">Elige entre 1 y {selected.size} preguntas.</span>}
        </div>
      </>}
    </>}
    {exam && createPortal(<GuideQuizModal key={exam.id} title="Examen" returnLabel="Volver al banco"
      questions={exam.entries.map(entry => entry.question)} exam={{ save, restart: start }}
      onClose={() => setExam(undefined)} />, document.body)}
  </div>;
}
