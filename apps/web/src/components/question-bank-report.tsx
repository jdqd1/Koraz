import { Difficulty } from "./question-bank-difficulty";
import { useState, useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, ArrowRight, Cards, FireSimple, ListBullets, CaretRight, X, CheckCircle, XCircle, MinusCircle } from "@phosphor-icons/react";
import Image from "next/image";
import { BankReviewSchema, type BankReview, type BankResult } from "@cediah/contracts";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import s from "./question-bank.module.css";

export function BankDialog({
  title,
  close,
  children,
  wide,
}: {
  wide?: boolean;
  title: string;
  close: () => void;
  children: ReactNode;
}) {
  const ref = useDialogFocus();
  useBodyScrollLock(true);
  return createPortal(
    <div
      className={s.backdrop}
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <section
        className={s.bank + " " + s.dialog + (wide ? " " + s.wide : "")}
        ref={ref}
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        aria-labelledby="bank-dialog"
        onKeyDown={(e) => {
          if (e.key === "Escape") close();
        }}
      >
        <div className={s.heading}>
          <h2 id="bank-dialog">{title}</h2>
          <button onClick={close} aria-label="Cerrar">
            <X size={20} />
          </button>
        </div>
        {children}
      </section>
    </div>,
    document.body,
  );
}

export const percent = ({ correct, answered }: Pick<BankResult, "correct" | "answered">) =>
  Math.round((100 * correct) / answered);
export const date = (r: BankResult) =>
  r.date
    ? new Date(r.date).toLocaleString("es", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      })
    : "Sin fecha";
const duration = (seconds: number | null) =>
  seconds === null ? "Sin registro" : Math.floor(seconds / 60) + " min " + (seconds % 60) + " s";

export function Score({
  correct,
  answered,
  omitted,
  totalLabel = "Preguntas",
}: { totalLabel?: string } & Pick<BankResult, "correct" | "answered" | "omitted">) {
  const value = percent({ correct, answered });
  return (
    <div className={s.score}>
      <div
        className={s.ring}
        style={{
          background:
            "conic-gradient(#087d70 " +
            (100 * correct) / answered +
            "%, #ee8791 0 " +
            (100 * (answered - omitted)) / answered +
            "%, #dce5f2 0)",
        }}
      >
        <strong>
          {value}%<small>Aciertos</small>
        </strong>
      </div>
      <dl>
        <div>
          <dt>Correctas</dt>
          <dd>{correct}</dd>
        </div>
        <div>
          <dt>Incorrectas</dt>
          <dd>{answered - correct - omitted}</dd>
        </div>
        <div>
          <dt>Sin responder</dt>
          <dd>{omitted}</dd>
        </div>
        <div>
          <dt>{totalLabel}</dt>
          <dd>{answered}</dd>
        </div>
      </dl>
    </div>
  );
}

type Item = BankReview["items"][number];
const hit = (q: Item) => q.choice === q.correctOptionIndex;

function OptionExplanation({ letter, text }: { letter: string; text: string }) {
  const [open, setOpen] = useState(false);
  const label = (open ? "Ocultar" : "Ver") + " explicación de la opción " + letter;
  return (
    <>
      <button
        type="button"
        className={s.reasonToggle}
        aria-label={label}
        title={label}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        <CaretRight size={17} aria-hidden />
      </button>
      {open && <span className={s.reason}><span>Explicación</span>{text}</span>}
    </>
  );
}

export function QuestionView({
  item,
  onChoose,
  explain = true,
  report = false,
}: {
  report?: boolean;
  item: Item;
  explain?: boolean;
  onChoose?: (index: number) => void;
}) {
  return (
    <div className={s.review}>
      {!report && <small>{[...item.subjects, ...item.topics].filter(Boolean).join(" · ")}</small>}
      <h3>{item.prompt}</h3>
      {[item.image, ...(item.moreImages ?? [])].map(
        (src, i) =>
          src && (
            <Image key={i} unoptimized width={640} height={400} src={src} alt={"Imagen de la pregunta " + (i + 1)} />
          ),
      )}
      {onChoose
        ? item.options.map((option, i) => (
            <button type="button" className={s.answer} key={i} onClick={() => onChoose(i)}>
              <b>{String.fromCharCode(65 + i)}</b>
              <span>{option}</span>
            </button>
          ))
        : item.options.map((option, i) => (
            <div
              key={i}
              className={s.answer}
              data-tone={i === item.correctOptionIndex ? "good" : i === item.choice ? "bad" : ""}
            >
              <b>{String.fromCharCode(65 + i)}</b>
              <span>
                {option}

                {i === item.choice && <strong>Tu respuesta</strong>}
                {i === item.correctOptionIndex && <strong>Respuesta correcta</strong>}
                {!report && explain && item.rationales?.[i] && <span className={s.reason}>{item.rationales[i]}</span>}
              </span>
              {report && item.rationales?.[i]?.trim() && (
                <OptionExplanation letter={String.fromCharCode(65 + i)} text={item.rationales[i]!} />
              )}
            </div>
          ))}
      {!report && <Difficulty value={item.difficulty} />}
      {!onChoose &&
        item.links?.map(({ href, title }, i) => (
          <p key={i}>
            <a href={href} target="_blank" rel="noopener noreferrer">
              {title} ↗
            </a>
          </p>
        ))}
      {explain && !onChoose && (item.explanation || !!item.explanationImages?.length) && (
        <div className={s.explain}>
          <strong>Explicación</strong>
          {item.explanation && <p>{item.explanation}</p>}
          {item.explanationImages?.map((src, i) => (
            <Image key={i} unoptimized width={640} height={400} src={src} alt={"Imagen de la explicación " + (i + 1)} />
          ))}
        </div>
      )}
    </div>
  );
}

function Breakdown({ data, study }: { data: BankReview; study: boolean }) {
  const [filter, setFilter] = useState("Todas");
  const [index, setIndex] = useState<number | undefined>(0);
  const ref = useRef<HTMLDivElement>(null);
  const { items } = data;
  const groups = items.map((item) =>
    item.correctOptionIndex === undefined ? "Sin responder" : hit(item) ? "Correctas" : "Incorrectas",
  );
  const shown = items.map((_, i) => i).filter((i) => filter === "Todas" || groups[i] === filter);
  const sequence = study ? shown.filter((i) => i === index || items[i]!.correctOptionIndex !== undefined) : shown;
  function go(i: number | undefined) {
    if (i === undefined) return;
    setIndex(i);
    requestAnimationFrame(() => {
      const target = ref.current?.querySelector<HTMLElement>('[aria-expanded="true"]');
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: "start" });
    });
  }

  return (
    <div ref={ref}>
      {data.average !== null && (
        <p className={s.compare}>
          Promedio de otros estudiantes en este examen <strong>{data.average}%</strong>
        </p>
      )}
      <div className={s.questionHeader}>
        <h2>Preguntas</h2>
        <div role="group" aria-label="Filtrar preguntas" className={s.outcomes}>
          {["Todas", "Correctas", "Incorrectas", "Sin responder"].map((label, index) => {
            const Icon = [ListBullets, CheckCircle, XCircle, MinusCircle][index]!;
            const count = label === "Todas" ? items.length : groups.filter((g) => g === label).length;
            return (
              <button
                key={label}
                aria-pressed={filter === label}
                disabled={!count}
                onClick={() => {
                  setFilter(label);
                  setIndex(undefined);
                }}
              >
                <Icon size={16} weight="bold" aria-hidden /> {label} <span>{count}</span>
              </button>
            );
          })}
        </div>
      </div>
      {shown.map((i) => {
        const item = items[i]!,
          open = index === i;
        const pos = open ? sequence.indexOf(i) : -1;
        const state = hit(item)
          ? "Correcta"
          : item.correctOptionIndex === undefined
            ? "Sin responder"
            : item.choice === null
              ? "Incorrecta · Respuesta consultada"
              : "Incorrecta";
        const Icon = hit(item) ? CheckCircle : item.correctOptionIndex === undefined ? MinusCircle : XCircle;
        const difficulty = item.difficulty;
        const tone = hit(item) ? "good" : item.correctOptionIndex === undefined ? "" : "bad";
        return (
          <div className={s.breakdown} key={i}>
            <button
              className={s.questionRow}
              title={[...item.subjects, ...item.topics].filter(Boolean).join(" · ") || undefined}
              aria-expanded={open}
              onClick={() => (open ? setIndex(undefined) : go(i))}
            >
              <Icon size={20} weight="fill" data-tone={tone} />
              <b>{open ? "Pregunta " + (i + 1) : i + 1 + ". " + item.prompt}</b>
              <small data-tone={tone}>{state}</small>
              {open && !!difficulty && (
                <span className={s.level}>
                  Dificultad:
                  <span role="img" aria-label={difficulty + " de 5"}>
                    {difficulty === 5 ? <FireSimple size={20} weight="fill" /> : [1, 2, 3, 4, 5].map((n) => (
                      <i key={n} data-active={n <= difficulty} />
                    ))}
                  </span>
                </span>
              )}
              {item.peers !== null && (
                <span className={s.peers}>
                  Aciertos de otros <strong>{item.peers}%</strong>
                </span>
              )}
              <CaretRight />
            </button>
            {open && (
              <>
                <QuestionView item={item} explain={study} report />
                <div className={s.controls}>
                  <button disabled={pos <= 0} onClick={() => go(sequence[pos - 1])}>
                    <ArrowLeft /> Anterior
                  </button>
                  <button disabled={pos < 0 || pos === sequence.length - 1} onClick={() => go(sequence[pos + 1])}>
                    Siguiente <ArrowRight />
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}

function SaveCards({ id, count, decks = [] }: { id: string; count: number; decks?: string[] }) {
  const [open, setOpen] = useState(false);
  const [selected, select] = useState(decks.includes("Banco de preguntas") ? "Banco de preguntas" : (decks[0] ?? ""));
  const [custom, rename] = useState("");
  const deck = selected || custom;
  const [busy, wait] = useState(false),
    [added, setAdded] = useState<string>(),
    [error, fail] = useState(false);
  function close() {
    if (!busy) setOpen(false);
  }
  async function save() {
    if (busy || !deck.trim()) return;
    wait(true);
    fail(false);
    try {
      const res = await fetch("/api/question-bank", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "cards", id, deck }),
        signal: AbortSignal.timeout(20000),
      });
      if (!res.ok) throw new Error();
      const body = await res.json();
      if (!Number.isInteger(body.added)) throw new Error();
      setAdded(
        body.added
          ? "Flashcards añadidas a «" + deck.trim() + "»: " + body.added
          : "Ya tienes las flashcards seleccionadas.",
      );
      setOpen(false);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <>
      <button
        className={s.cardLaunch}
        aria-haspopup="dialog"
        onClick={() => {
          fail(false);
          setOpen(true);
        }}
      >
        <Cards size={30} weight="duotone" />
        <span>
          Guardar flashcards
          <small>{count === 1 ? "1 tarjeta disponible" : count + " tarjetas disponibles"}</small>
        </span>
        <CaretRight size={20} />
      </button>
      {added !== undefined && <p role="status">{added}</p>}
      {open && (
        <BankDialog title="Guardar flashcards" close={close}>
          <form
            className={s.form}
            onSubmit={(event) => {
              event.preventDefault();
              void save();
            }}
          >
            {!!decks.length && (
              <label>
                Mazo de destino
                <select disabled={busy} value={selected} onChange={(e) => select(e.target.value)}>
                  {decks.map((name) => (
                    <option key={name}>{name}</option>
                  ))}
                  <option value="">Nuevo mazo</option>
                </select>
              </label>
            )}
            {!selected && (
              <label>
                Nombre del mazo
                <input
                  disabled={busy}
                  maxLength={100}
                  placeholder="Ej. Anatomía"
                  value={custom}
                  onChange={(e) => rename(e.target.value)}
                />
              </label>
            )}
            <div className={s.deckActions}>
              <button type="button" disabled={busy} onClick={close}>
                Cancelar
              </button>
              <button className={s.primary} type="submit" disabled={busy || !deck.trim()}>
                {busy ? "Guardando…" : count === 1 ? "Guardar 1 tarjeta" : "Guardar " + count + " tarjetas"}
              </button>
            </div>
            {error && <p role="alert">No se confirmó el guardado. Vuelve a intentarlo.</p>}
          </form>
        </BankDialog>
      )}
    </>
  );
}

export function ExamReport({
  result: r,
  close,
  repeat,
  busy,
  error,
}: {
  result: BankResult;
  close: () => void;
  repeat?: () => void;
  busy?: boolean;
  error?: string;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    heading.current?.closest("section")?.scrollIntoView({ block: "start" });
  }, []);
  const [data, setData] = useState<BankReview>();
  const [failed, setFailed] = useState(false);
  const [retry, setRetry] = useState(0);
  useEffect(() => {
    if (!r.reviewable) return;
    const controller = new AbortController();
    fetch("/api/question-bank", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "review", id: r.id }),
      signal: controller.signal,
    })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const value = BankReviewSchema.parse(await response.json());
        if (!controller.signal.aborted) setData(value);
      })
      .catch(() => {
        if (!controller.signal.aborted) setFailed(true);
      });
    return () => controller.abort();
  }, [r.id, r.reviewable, retry]);
  return (
    <section className={s.report} aria-labelledby="exam-title">
      <div className={s.head}>
        <button disabled={busy} onClick={close}>
          <ArrowLeft /> Volver al banco
        </button>
        {repeat && (
          <button disabled={busy} onClick={repeat}>
            Repetir examen
          </button>
        )}
      </div>
      <h1 ref={heading} tabIndex={-1} id="exam-title">
        {r.title}
      </h1>
      <small>
        {date(r)} · Modo: <span className={s.mode}>{r.mode === "study" ? "Estudio" : "Examen"}</span>
      </small>
      <div className={s.reportGrid}>
        <aside>
          <div className={s.reportSummary}>
            <Score {...r} totalLabel="Total" />
            <dl className={s.times}>
              <div>
                <dt>Tiempo total</dt>
                <dd>{duration(r.seconds)}</dd>
              </div>
              <div>
                <dt>Por pregunta</dt>
                <dd>{r.seconds === null ? "Sin registro" : Math.round(r.seconds / r.answered) + " s"}</dd>
              </div>
            </dl>
          </div>
          {!!data?.cards && <SaveCards id={r.id} count={data.cards} decks={data.decks} />}
          {error && <p role="alert">{error}</p>}
        </aside>
        {!r.reviewable ? (
          <small>Este examen solo conserva el resumen.</small>
        ) : data ? (
          <Breakdown data={data} study={r.mode === "study"} />
        ) : failed ? (
          <p role="alert">
            No se pudo cargar la revisión.{" "}
            <button
              onClick={() => {
                setFailed(false);
                setRetry(retry + 1);
              }}
            >
              Reintentar
            </button>
          </p>
        ) : (
          <p role="status">Cargando revisión…</p>
        )}
      </div>
    </section>
  );
}
