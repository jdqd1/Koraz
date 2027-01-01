import { Tabs } from "radix-ui";
import labs from "./question-bank-labs.json";
import Image from "next/image";
import { Difficulty } from "./question-bank-difficulty";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookmarkSimple,
  CheckCircle,
  Clock,
  Eye,
  Flag,
  List,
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

function Clocks({ study, start, since, elapsed }: { study: boolean; start: number; since: number; elapsed: number }) {
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 500);
    return () => clearInterval(timer);
  }, []);
  return (
    <div className={s.clocks}>
      <span>
        <Timer size={18} />
        Pregunta <b>{time(elapsed + Math.max(0, now - since))}</b>
      </span>
      {!study && (
        <span>
          <Clock size={18} />
          Total <b>{time(now - start)}</b>
        </span>
      )}
    </div>
  );
}

export function BankPlayer({
  title,
  questions,
  study,
  marked,
  mark,
  check,
  finish,
  report,
}: {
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
  const [panel, setPanel] = useState("labs");
  const [menu, setMenu] = useState(false);
  const [retry, setRetry] = useState<"finish" | "check">();
  const main = useRef<HTMLElement>(null);
  const scroll = useRef<HTMLDivElement>(null);
  const heading = useRef<HTMLHeadingElement>(null);
  const reveal = useRef(false);
  const feedback = useRef<HTMLDivElement>(null);
  const current = useRef<HTMLButtonElement>(null);
  const q = questions[index]!;
  const step = steps[index]!;
  const { answer, solution, crossed, expanded = [] } = step;
  const count = steps.filter((t) => t.solution).length;
  const pending = steps.flatMap((t, i) => t.solution ? [] : [i]);
  const next = pending.find(i => i > index) ?? pending.find(i => i < index);
  const forwardLabel = next === undefined
    ? solution ? "Ver resultado" : "Saltar y terminar"
    : next < index ? "Ir a pendiente" : solution ? "Siguiente" : "Saltar pregunta";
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
  }, [index, menu]);
  useEffect(() => {
    const el = feedback.current,
      box = scroll.current?.parentElement?.clientHeight ? scroll.current.parentElement : scroll.current;
    if (!el || !box || !reveal.current) return;
    reveal.current = false;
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
    if (i === index) return;
    reveal.current = false;
    const now = new Date().getTime();
    update({ elapsed: step.elapsed + now - since, skipped: !step.solution });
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
    reveal.current = true;
    update({ answer: value });
    void run(async () => {
      const result = await check(q.key, value);
      if (study) setPanel("why");
      update({ solution: result, skipped: false, expanded: [value ?? result.correctOptionIndex] });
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
        const answered = !!t.solution;
        const ok = answered && t.answer === t.solution?.correctOptionIndex;
        const label = t.solution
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
            {label && <span>{label}</span>}
            {answered && <Difficulty value={item.difficulty} />}
            {answered && (
              <>
                {ok ? (
                  <CheckCircle aria-label="Correcta" weight="fill" color="#087354" />
                ) : (
                  <XCircle aria-label="Incorrecta" weight="fill" color="#b52c39" />
                )}
              </>
            )}
          </button>
        );
      })}
    </nav>
  );
  return (
    <main ref={main} aria-label={title} className={s.player}>
      <header className={s.head}>
        <h1>{title}</h1>
        <Clocks study={study} start={start} since={since} elapsed={step.elapsed} />
        <button className={s.end} disabled={locked} onClick={end}>
          Terminar examen
        </button>
      </header>
      <aside>
        <strong>
          Preguntas{" "}
          <span>
            {count} / {questions.length}
          </span>
        </strong>
        <progress value={count} max={questions.length} aria-label="Respondidas" />
        {!menu && list}
      </aside>
      <div className={s.workspace}>
        <div className={s.scroll} ref={scroll}>
          <article>
            <div className={s.toolbar}>
              <button className={s.menu} aria-label="Preguntas" onClick={() => setMenu(true)}>
                <List size={22} />
              </button>
              <strong>
                Pregunta {index + 1} de {questions.length}
              </strong>
              <Difficulty value={q.difficulty} />
              <button
                aria-label="Marcar pregunta"
                aria-pressed={marked.has(q.key)}
                disabled={locked}
                onClick={() => run(() => mark(q.key))}
              >
                <BookmarkSimple size={22} weight={marked.has(q.key) ? "fill" : "regular"} />
              </button>
            </div>
            <h2 tabIndex={-1} ref={heading}>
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
                const tip = struck ? "Quitar el tachado" : "Tachar para descartar esta opción sin responder";
                return (
                  <div
                    key={i}
                    className={s.option}
                    data-state={right ? "right" : wrong ? "wrong" : answer === i ? "pending" : undefined}
                  >
                    <button
                      aria-pressed={answer === i}
                      aria-expanded={solution ? open : undefined}
                      aria-controls={open ? "explanation-" + i : undefined}
                      disabled={locked || (!solution && struck)}
                      onClick={() => {
                        if (!solution) return choose(i);
                        reveal.current = !open;
                        update({ expanded: open ? expanded.filter(n => n !== i) : [...expanded, i] });
                      }}
                    >
                      <b>{letter}</b>
                      <span style={{ textDecoration: struck && !solution ? "line-through" : undefined }}>{option}</span>
                      {right ? (
                        <CheckCircle size={23} weight="fill" aria-label="Correcta" />
                      ) : wrong ? (
                        <XCircle size={23} weight="fill" aria-label="Incorrecta" />
                      ) : null}
                      {solution && <CaretDown className={s.caret} size={16} aria-hidden />}
                    </button>
                    {!solution && (
                      <button
                        aria-label={"Tachar respuesta " + letter}
                        aria-describedby={"tip-" + i}
                        aria-pressed={struck}
                        disabled={locked}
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
                        ref={expanded.at(-1) === i ? feedback : undefined}
                        role="status"
                      >
                        <strong>{right ? "Respuesta correcta" : "Respuesta incorrecta"}</strong>
                        {rationale && rationale !== solution.explanation && <p>{rationale}</p>}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
            <div className={s.tools}>
              {!solution && (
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
        </div>
        <Tabs.Root className={s.reference} value={panel} onValueChange={setPanel}>
          <Tabs.List aria-label="Consulta">
            {study && <Tabs.Trigger value="why" disabled={!solution}>Explicación</Tabs.Trigger>}
            <Tabs.Trigger value="labs">Valores de laboratorio</Tabs.Trigger>
          </Tabs.List>
          {study && solution && (
            <Tabs.Content key={q.key} value="why" className={s.explanation}>
              {(solution.explanation || !solution.explanationImages?.length) && <p>{solution.explanation || "Esta pregunta no tiene explicación general."}</p>}
              {solution.explanationImages?.map((src, i) => (
                <button key={i} className={s.picture} onClick={() => setImage(src)}>
                  <Image unoptimized width={640} height={400} src={src} alt={"Ampliar imagen de la explicación " + (i + 1)} />
                  <MagnifyingGlassPlus size={26} />
                </button>
              ))}
            </Tabs.Content>
          )}
          <Tabs.Content value="labs"><Laboratory /></Tabs.Content>
        </Tabs.Root>
      </div>
      <footer>
        {error && <span role="alert">{error}</span>}
        {retry ? (
          <button className={s.primary} disabled={busy} onClick={() => (retry === "check" ? choose(answer) : end())}>
            Reintentar
          </button>
        ) : (
          <>
            {(study || index > 0) && (
              <button disabled={!index || busy} onClick={() => go(index - 1)}>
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
      {menu && (
        <BankDialog title="Preguntas" close={() => setMenu(false)}>
          {list}
        </BankDialog>
      )}
    </main>
  );
}
