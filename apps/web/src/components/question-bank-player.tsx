import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  BookmarkSimple,
  CheckCircle,
  Clock,
  Eye,
  Flag,
  Flame,
  List,
  MagnifyingGlassPlus,
  TextStrikethrough,
  Timer,
  X,
  XCircle,
} from "@phosphor-icons/react";
import type { BankExam } from "@cediah/contracts";
import { BankDialog } from "./question-bank-report";
import s from "./question-bank-player.module.css";

type Solution = { correctOptionIndex: number; explanation: string };
type Step = { answer: number | null; solution?: Solution; crossed: number[]; reported?: boolean; elapsed: number };
function time(ms: number) {
  const seconds = Math.floor(ms / 1000);
  return [Math.floor(seconds / 60), seconds % 60].map((n) => String(n).padStart(2, "0")).join(":");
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
  exit,
}: {
  title: string;
  questions: BankExam["questions"];
  study: boolean;
  marked: Set<string>;
  mark: (key: string) => Promise<void>;
  check: (key: string, answer: number | null) => Promise<Solution>;
  finish: (answers: (number | null)[]) => Promise<void>;
  report: (key: string) => Promise<void>;
  exit: () => void;
}) {
  const [steps, setSteps] = useState<Step[]>(() => questions.map(() => ({ answer: null, crossed: [], elapsed: 0 })));
  const [index, setIndex] = useState(0);
  const [start] = useState(Date.now);
  const [since, setSince] = useState(start);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [image, setImage] = useState("");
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
  const { answer, solution, crossed } = step;
  const correct = solution?.correctOptionIndex === answer;
  const count = steps.filter((t) => t.answer !== null && t.solution).length;
  const last = index === questions.length - 1;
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
    heading.current?.focus({ preventScroll: true });
  }, [index]);
  useEffect(() => {
    current.current?.scrollIntoView({ block: "nearest" });
  }, [index, menu]);
  useEffect(() => {
    const el = feedback.current,
      box = scroll.current;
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
  }, [solution]);

  function update(changes: Partial<Step>) {
    setSteps((prev) => prev.map((t, i) => (i === index ? { ...t, ...changes } : t)));
  }
  function go(i: number) {
    if (locked) return;
    setMenu(false);
    if (i === index) return;
    reveal.current = false;
    const now = new Date().getTime();
    update({ elapsed: step.elapsed + now - since });
    setSince(now);
    setIndex(i);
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
    void run(async () => update({ solution: await check(q.key, value) }), "check");
  }
  function end() {
    if (
      !retry &&
      count < steps.length &&
      !window.confirm(
        "Quedan " + (steps.length - count) + " sin responder. Se guardarán como omitidas. ¿Terminar el examen?",
      )
    )
      return;
    void run(() => finish(steps.map((t) => t.answer)), "finish");
  }
  const list = (
    <nav className={s.list} aria-label="Preguntas">
      {questions.map((item, i) => {
        const t = steps[i]!;
        const answered = t.solution && t.answer !== null;
        const ok = answered && t.answer === t.solution?.correctOptionIndex;
        return (
          <button
            key={item.key}
            ref={i === index ? current : null}
            aria-current={i === index ? "step" : undefined}
            disabled={!study || locked}
            onClick={() => go(i)}
          >
            <b>{i + 1}</b>
            {answered && (
              <>
                <span>{item.prompt}</span>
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
        <button
          aria-label="Salir del examen"
          disabled={busy}
          onClick={() => {
            if (window.confirm("¿Salir sin guardar las respuestas?")) exit();
          }}
        >
          <X size={21} />
        </button>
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
      <div className={s.scroll} ref={scroll}>
        <article>
          <div className={s.toolbar}>
            <button className={s.menu} aria-label="Preguntas" onClick={() => setMenu(true)}>
              <List size={22} />
            </button>
            <strong>
              Pregunta {index + 1} de {questions.length}
            </strong>
            {q.difficulty && (
              <span
                className={s.level}
                role="img"
                aria-label={`Dificultad ${q.difficulty} de 5`}
                title={`Dificultad ${q.difficulty} de 5`}
              >
                {Array.from({ length: q.difficulty }, (_, i) => (
                  <Flame key={i} weight="fill" />
                ))}
              </span>
            )}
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
              return (
                <div
                  key={i}
                  className={s.option}
                  data-state={right ? "right" : wrong ? "wrong" : answer === i ? "pending" : undefined}
                >
                  <button
                    aria-pressed={answer === i}
                    disabled={locked || !!solution || struck}
                    onClick={() => choose(i)}
                  >
                    <b>{letter}</b>
                    <span style={{ textDecoration: struck && !solution ? "line-through" : undefined }}>{option}</span>
                    {right ? (
                      <CheckCircle size={23} weight="fill" aria-label="Correcta" />
                    ) : wrong ? (
                      <XCircle size={23} weight="fill" aria-label="Incorrecta" />
                    ) : null}
                  </button>
                  {!solution && (
                    <button
                      aria-label={"Tachar respuesta " + letter}
                      aria-pressed={struck}
                      disabled={locked}
                      onClick={() => update({ crossed: struck ? crossed.filter((n) => n !== i) : [...crossed, i] })}
                    >
                      <TextStrikethrough size={20} />
                    </button>
                  )}
                </div>
              );
            })}
          </div>
          {solution && (
            <div className={s.feedback} tabIndex={-1} ref={feedback} role="status">
              <strong>
                {answer === null
                  ? "Respuesta correcta · " + String.fromCharCode(65 + solution.correctOptionIndex)
                  : correct
                    ? "Respuesta correcta"
                    : "Respuesta incorrecta"}
              </strong>
              <p>{solution.explanation}</p>
            </div>
          )}
          <div className={s.tools}>
            {!solution && (
              <button
                disabled={locked}
                onClick={() => {
                  if (window.confirm("Mostrar la solución dejará esta pregunta como omitida. ¿Continuar?"))
                    choose(null);
                }}
              >
                <Eye size={18} />
                Mostrar respuesta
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
      <footer>
        {error && <span role="alert">{error}</span>}
        {retry ? (
          <button className={s.primary} disabled={busy} onClick={() => (retry === "check" ? choose(answer) : end())}>
            Reintentar
          </button>
        ) : (
          <>
            {study && (
              <button disabled={!index || busy} onClick={() => go(index - 1)}>
                <ArrowLeft />
                Volver
              </button>
            )}
            <button className={s.primary} disabled={busy} onClick={() => (last ? end() : go(index + 1))}>
              {busy
                ? "Guardando…"
                : last
                  ? solution
                    ? "Ver resultado"
                    : "Saltar y terminar"
                  : solution
                    ? "Siguiente"
                    : "Saltar pregunta"}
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
