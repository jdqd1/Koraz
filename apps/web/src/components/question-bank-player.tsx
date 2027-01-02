import { Tabs } from "radix-ui";
import labs from "./question-bank-labs.json";
import Image from "next/image";
import { difficultyLabels } from "./question-bank-difficulty";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookmarkSimple,
  CheckCircle,
  BookBookmark,
  Check,
  FireSimple,
  X,
  Eye,
  Flag,
  Flask,
  List,
  SidebarSimple,
  MagnifyingGlassPlus,
  TextStrikethrough,
  Timer,
  CaretDown,
  XCircle,
} from "@phosphor-icons/react";
import type { BankExam, BankFeedback } from "@cediah/contracts";
import { BankDialog } from "./question-bank-report";
import s from "./question-bank-player.module.css";

type Step = {
  answer: number | null;
  solution?: BankFeedback;
  expanded?: number[];
  crossed: number[];
  reported?: boolean;
  skipped?: boolean;
  elapsed: number;
};
function time(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
}

function Laboratory() {
  return (
    <Tabs.Root defaultValue="Bioquímica" className={s.labs}>
      <Tabs.List aria-label="Grupo de parámetros">
        {Object.keys(labs).map(name => <Tabs.Trigger key={name} value={name}>{name}</Tabs.Trigger>)}
      </Tabs.List>
      {Object.entries(labs).map(([group, sections]) => (
        <Tabs.Content key={group} value={group}>
          <small>Adultos · H: hombres · M: mujeres</small>
          {Object.entries(sections).map(([title, rows]) => (
            <table key={title}>
              <caption>{title}</caption>
              <thead><tr><th scope="col">Parámetro</th><th scope="col">Convencional</th><th scope="col">SI</th></tr></thead>
              <tbody>{rows.map(([name, conventional, si], i) => (
                <tr key={i}><th scope="row">{name}</th><td>{conventional}</td><td>{si}</td></tr>
              ))}</tbody>
            </table>
          ))}
        </Tabs.Content>
      ))}
    </Tabs.Root>
  );
}

function Level({ value = 0 }: { value?: number }) {
  const label = value ? "Dificultad " + value + " de 5" : "Dificultad sin asignar";
  return (
    <span className={s.level} data-level={value} role="img" aria-label={label} title={label}>
      {value === 5 ? <FireSimple size={22} weight="fill" /> : [1, 2, 3, 4, 5].map(n => (
        <i key={n} style={{ height: 6 + 2 * n, background: n <= value ? "currentColor" : "#dce1ea" }} />
      ))}
    </span>
  );
}

function Clocks({ mobile, start, since, elapsed }: { mobile: boolean; start: number; since: number; elapsed: number }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className={s.clocks}>
      <span>
        <Timer size={18} />
        {mobile ? "Preg." : "Pregunta"} <b>{time(elapsed + Math.max(0, now - since))}</b>
      </span>
      <span>
        <Timer size={18} />
        Total <b>{time(Math.max(0, now - start))}</b>
      </span>
    </div>
  );
}

export function BankPlayer({
  mobile,
  title,
  questions,
  study,
  marked,
  mark,
  check,
  finish,
  report,
}: {
  mobile: boolean;
  title: string;
  questions: BankExam["questions"];
  study: boolean;
  marked: Set<string>;
  mark: (key: string) => Promise<void>;
  check: (key: string, answer: number | null) => Promise<BankFeedback>;
  finish: (answers: (number | null)[]) => Promise<void>;
  report: (key: string) => Promise<void>;
}) {
  const [steps, setSteps] = useState<Step[]>(() => questions.map(() => ({ answer: null, crossed: [], elapsed: 0 })));
  const [index, setIndex] = useState(0);
  const [start] = useState(Date.now);
  const [since, setSince] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [image, setImage] = useState("");
  const [questionsOpen, setQuestionsOpen] = useState(true);
  const [referenceOpen, setReferenceOpen] = useState(false);
  const [panel, setPanel] = useState("labs");
  const [reading, setReading] = useState("question");
  const [showLabs, setShowLabs] = useState(false);
  const [menu, setMenu] = useState(false);
  const [retry, setRetry] = useState<"finish" | "check">();
  const main = useRef<HTMLElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const reveal = useRef<number | null>(null);
  const current = useRef<HTMLButtonElement>(null);
  const q = questions[index]!;
  const topic = q.topics?.filter(Boolean).join(" · ") || "Sin tema";
  const step = steps[index]!;
  const { answer, solution, crossed, expanded = [] } = step;
  const [summary, points] = solution?.explanation
    .replace(/^\s*síntesis conceptual[ \t]*:?[ \t]*\r?\n/i, "")
    .split(/^[ \t]*puntos clave[ \t]*:?[ \t]*\r?\n(?=[\s\S]*\S)/im) ?? [];
  const answered = (t: Step) => study ? !!t.solution : t.answer !== null;
  const count = steps.filter(answered).length;
  const pending = steps.flatMap((t, i) => answered(t) ? [] : [i]);
  const next = pending.find(i => i > index) ?? pending.find(i => i < index);
  const forwardLabel = next === undefined
    ? answered(step) ? "Ver resultado" : "Saltar y terminar"
    : next < index ? "Ir a pendiente" : answered(step) ? "Siguiente" : "Saltar pregunta";
  const locked = busy || !!retry;
  useEffect(() => {
    const siblings = Array.from(document.body.children).filter(
      (el): el is HTMLElement => el instanceof HTMLElement && el !== main.current && !el.inert,
    );
    siblings.forEach((el) => (el.inert = true));
    return () => siblings.forEach((el) => (el.inert = false));
  }, []);
  useEffect(() => {
    scroll.current?.scrollTo(0, 0);
    scroll.current?.parentElement?.scrollTo(0, 0);
    heading.current?.focus({ preventScroll: true });
  }, [index]);
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest" });
  }, [index, menu, questionsOpen]);
  useEffect(() => {
    if (reveal.current === null) return;
    const el = scroll.current?.querySelector<HTMLElement>("#explanation-" + reveal.current + ", #verdict-" + reveal.current),
      box = scroll.current?.parentElement?.clientHeight ? scroll.current.parentElement : scroll.current;
    reveal.current = null;
    if (!el || !box) return;
    el.focus({ preventScroll: true });
    const bounds = el.getBoundingClientRect(),
      view = box.getBoundingClientRect();
    if (bounds.bottom > view.bottom || bounds.top < view.top)
      el.scrollIntoView({
        block: bounds.height >= view.height ? "start" : "nearest",
        behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth",
      });
  }, [step.expanded]);

  function update(changes: Partial<Step>) {
    setSteps((prev) => prev.map((t, i) => (i === index ? { ...t, ...changes } : t)));
  }
  function go(i: number) {
    if (locked) return;
    setMenu(false);
    setReading("question");
    if (i === index) return;
    reveal.current = null;
    const now = new Date().getTime();
    update({ elapsed: step.elapsed + now - since, skipped: !answered(step) });
    setSince(now);
    setIndex(i);
    setPanel(study && steps[i]?.solution ? "why" : "labs");
    setError("");
  }
  async function run(fn: () => Promise<void>, action?: "finish" | "check") {
    if (busy) return;
    setBusy(true);
    setError("");
    setRetry(undefined);
    try {
      await fn();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Vuelve a intentarlo.");
      setRetry(action);
    } finally {
      setBusy(false);
    }
  }
  function choose(value: number | null) {
    if (busy || solution) return;
    update({ answer: value, skipped: false });
    if (!study) return;
    void run(async () => {
      const result = await check(q.key, value);
      setPanel("why");
      if (!mobile) setReferenceOpen(true);
      reveal.current = value ?? result.correctOptionIndex;
      const expanded = study
        ? q.options.flatMap((_, i) => result.rationales?.[i] && result.rationales[i] !== result.explanation ? [i] : [])
        : [];
      update({ solution: result, skipped: false, expanded });
    }, "check");
  }
  function end() {
    if (
      !retry &&
      pending.length > 0 &&
      !window.confirm(
        pending.length === 1
          ? "Queda una pregunta sin responder. Se guardará como omitida. ¿Terminar el examen?"
          : "Quedan " + pending.length + " sin responder. Se guardarán como omitidas. ¿Terminar el examen?",
      )
    )
      return;
    void run(() => finish(steps.map((t) => t.answer)), "finish");
  }
  const list = (
    <nav className={s.list} aria-label="Preguntas">
      {questions.map((item, i) => {
        const t = steps[i]!;
        const reviewed = !!t.solution;
        const ok = reviewed && t.answer === t.solution?.correctOptionIndex;
        const label = answered(t)
          ? t.answer === null ? "Respuesta consultada" : item.prompt
          : t.skipped ? "Saltada" : i === index ? "En curso" : "";
        return (
          <button
            key={item.key}
            ref={i === index ? current : null}
            aria-current={i === index ? "step" : undefined}
            className={t.skipped ? s.skipped : undefined}
            disabled={locked}
            onClick={() => go(i)}
          >
            <b>{i + 1}</b>
            {reviewed && (ok ? (
              <CheckCircle aria-label="Correcta" weight="fill" color="#087354" />
            ) : (
              <XCircle aria-label="Incorrecta" weight="fill" color="#ec505b" />
            ))}
            {label && <span>{label}</span>}
            <Level value={item.difficulty} />
          </button>
        );
      })}
    </nav>
  );
  const clocks = <Clocks mobile={mobile} start={start} since={since} elapsed={step.elapsed} />;
  const progress = <progress value={count} max={questions.length} aria-label="Respondidas" />;
  return (
    <main ref={main} aria-label={title} className={s.player} data-questions={questionsOpen} data-reference={referenceOpen}>
      <header className={s.head}>
        <button className={s.end + " " + s.finish} aria-label="Terminar examen" disabled={locked} onClick={end}>
          <Flag size={16} />{!mobile && "Terminar examen"}
        </button>
        {mobile && <BookBookmark size={24} aria-hidden />}
        <div className={s.identity}>
          <h1 title={title}>{title}</h1>
          <span title={topic}>{topic}</span>
        </div>
        {!mobile && <>
          {clocks}
          <button className={s.end} aria-expanded={referenceOpen} onClick={() => setReferenceOpen(!referenceOpen)}>
            <Flask size={18} /> {study && solution ? "Consulta" : "Valores de laboratorio"}
          </button>
        </>}
        {mobile && (
          <>
            <button className={s.end} aria-label="Valores de laboratorio" onClick={() => setShowLabs(true)}>
              <Flask size={16} /> Valores de lab.
            </button>
            {progress}
          </>
        )}
      </header>
      {!mobile && <aside>
        <strong>
          {questionsOpen && <>Preguntas <span>{count} / {questions.length}</span></>}
          <button aria-expanded={questionsOpen} onClick={() => setQuestionsOpen(!questionsOpen)}
            aria-label={questionsOpen ? "Colapsar preguntas" : "Desplegar preguntas"}>
            <SidebarSimple size={22} weight={questionsOpen ? "fill" : "regular"} />
          </button>
        </strong>
        {questionsOpen && <>{progress}{!menu && list}</>}
      </aside>}
      <Tabs.Root className={s.workspace} value={mobile ? reading : panel} onValueChange={mobile ? setReading : setPanel}>
        {mobile && (
          <div className={s.mobileBar}>
            <Tabs.List aria-label="Consulta">
              <Tabs.Trigger id="question-tab" value="question">Pregunta</Tabs.Trigger>
              {study && <Tabs.Trigger value="why" disabled={!solution}>Explicación</Tabs.Trigger>}
            </Tabs.List>
            {clocks}
          </div>
        )}
        <Tabs.Content value="question" forceMount hidden={mobile && reading !== "question"}
          role={mobile ? "tabpanel" : "region"} aria-labelledby={mobile ? "question-tab" : "question-heading"}
          className={s.scroll} ref={scroll}>
          <article>
            <div className={s.toolbar}>
              <span>Dificultad:</span>
              <Level value={q.difficulty} />
              {difficultyLabels[q.difficulty ?? 0]}
              <button
                aria-label="Marcar pregunta"
                aria-pressed={marked.has(q.key)}
                disabled={locked}
                onClick={() => run(() => mark(q.key))}
              >
                <BookmarkSimple size={22} weight={marked.has(q.key) ? "fill" : "regular"} />
              </button>
            </div>
            <h2 id="question-heading" tabIndex={-1} ref={heading}>
              {q.prompt}
            </h2>
            {[q.image, ...(q.moreImages ?? [])].map(
              (src, i) =>
                src && (
                  <button key={i} className={s.picture} onClick={() => setImage(src)}>
                    <Image unoptimized width={640} height={400} src={src} alt={"Ampliar imagen " + (i + 1)} />
                    <MagnifyingGlassPlus size={26} />
                  </button>
                ),
            )}
            <div role="group" aria-label="Opciones de respuesta">
              {q.options.map((option, i) => {
                const letter = String.fromCharCode(65 + i);
                const right = solution?.correctOptionIndex === i,
                  wrong = !!solution && !right && answer === i;
                const struck = crossed.includes(i);
                const open = expanded.includes(i);
                const rationale = study ? solution?.rationales?.[i] : undefined;
                const expandable = !!rationale && rationale !== solution?.explanation;
                const tip = struck ? "Quitar el tachado" : "Tachar para descartar esta opción sin responder";
                return (
                  <div
                    key={i}
                    className={s.option}
                    data-state={right ? "right" : wrong ? "wrong" : answer === i ? "pending" : undefined}
                  >
                    <button
                      aria-pressed={answer === i}
                      aria-expanded={expandable ? open : undefined}
                      aria-controls={open ? "explanation-" + i : undefined}
                      disabled={locked || (solution ? !expandable : struck)}
                      onClick={() => {
                        if (!solution) return choose(i);
                        reveal.current = open ? null : i;
                        update({ expanded: open ? expanded.filter(n => n !== i) : [...expanded, i] });
                      }}
                    >
                      <b>{letter}</b>
                      <span style={{ textDecoration: struck && !solution ? "line-through" : undefined }}>{option}</span>
                      {solution && (
                        <small className={s.verdict} id={expandable ? undefined : "verdict-" + i} tabIndex={-1}>
                          {right ? <Check aria-hidden /> : wrong ? <X aria-hidden /> : null}
                          {answer === i && "Tu respuesta · "}
                          {right ? "Respuesta correcta" : "Incorrecta"}
                        </small>
                      )}
                      {expandable && <CaretDown className={s.caret} size={16} aria-hidden />}
                    </button>
                    {!solution && (
                      <button
                        aria-label={"Tachar respuesta " + letter}
                        aria-describedby={"tip-" + i}
                        aria-pressed={struck}
                        disabled={locked || answer === i}
                        onClick={() => update({ crossed: struck ? crossed.filter((n) => n !== i) : [...crossed, i] })}
                      >
                        <TextStrikethrough size={20} />
                        <span role="tooltip" id={"tip-" + i} className={s.tip}>{tip}</span>
                      </button>
                    )}
                    {solution && open && (
                      <div
                        id={"explanation-" + i}
                        className={s.feedback}
                        tabIndex={-1}
                        role="status"
                      >
                        <p>{rationale}</p>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className={s.tools}>
              {study && !solution && (
                <button disabled={locked} onClick={() => choose(null)}>
                  <Eye size={18} />
                  <span>Mostrar respuesta<small>Cuenta como incorrecta</small></span>
                </button>
              )}
              <button
                disabled={locked || step.reported}
                onClick={() => {
                  if (window.confirm("¿Reportar esta pregunta para revisión editorial?"))
                    void run(async () => {
                      await report(q.key);
                      update({ reported: true });
                    });
                }}
              >
                <Flag size={17} />
                {step.reported ? "Error reportado" : "Reportar error"}
              </button>
            </div>
          </article>
        </Tabs.Content>
        <div className={s.reference} hidden={mobile ? reading === "question" : !referenceOpen}>
          {!mobile && <Tabs.List aria-label="Consulta">
            {study && <Tabs.Trigger value="why" disabled={!solution}>Explicación</Tabs.Trigger>}
            <Tabs.Trigger value="labs">Valores de laboratorio</Tabs.Trigger>
          </Tabs.List>}
          {study && solution && (
            <Tabs.Content key={q.key} value="why" className={s.explanation}>
              {summary?.trim() && <><h3>Síntesis conceptual</h3><p>{summary.trim()}</p></>}
              {!solution.explanation && !solution.explanationImages?.length && <p>Esta pregunta no tiene explicación general.</p>}
              {solution.explanationImages?.map((src, i) => (
                <button key={i} className={s.picture} onClick={() => setImage(src)}>
                  <Image unoptimized width={640} height={400} src={src} alt={"Ampliar imagen de la explicación " + (i + 1)} />
                  <MagnifyingGlassPlus size={26} />
                </button>
              ))}
              {points?.trim() && (
                <>
                  <h3>Puntos clave</h3>
                  <ul>{points.trim().split(/\n\s*(?:[-•*]|\d+[.)])\s+/).map((point, i) => (
                    <li key={i}>{point.replace(/^(?:[-•*]|\d+[.)])\s+/, "")}</li>
                  ))}</ul>
                </>
              )}
            </Tabs.Content>
          )}
          {!mobile && <Tabs.Content value="labs"><Laboratory /></Tabs.Content>}
        </div>
      </Tabs.Root>
      <footer>
        {error && <span role="alert">{error}</span>}
        {retry ? (
          <button className={s.primary} disabled={busy} onClick={() => (retry === "check" ? choose(answer) : end())}>
            Reintentar
          </button>
        ) : (
          <>
            {mobile ? (
              <button className={s.menu} onClick={() => setMenu(true)}>
                <List size={17} /> Preguntas
              </button>
            ) : index > 0 && (
              <button disabled={busy} onClick={() => go(index - 1)}>
                <ArrowLeft />
                Volver
              </button>
            )}
            <button className={s.primary} disabled={busy} onClick={() => (next === undefined ? end() : go(next))}>
              {busy ? "Guardando…" : forwardLabel}
              <ArrowRight />
            </button>
          </>
        )}
      </footer>
      {image && (
        <BankDialog wide title="Imagen de la pregunta" close={() => setImage("")}>
          <Image className={s.zoom} unoptimized width={1400} height={900} src={image} alt="Imagen ampliada" />
        </BankDialog>
      )}
      {showLabs && (
        <BankDialog title="Valores de laboratorio" close={() => setShowLabs(false)}>
          <div className={s.reference}><Laboratory /></div>
        </BankDialog>
      )}
      {menu && (
        <BankDialog title="Preguntas" close={() => setMenu(false)}>
          {index > 0 && <button disabled={locked} onClick={() => go(index - 1)}><ArrowLeft /> Volver</button>}
          {list}
        </BankDialog>
      )}
    </main>
  );
}
