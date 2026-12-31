import { useState, useEffect, useRef, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { ArrowLeft, CaretRight, X, CheckCircle, XCircle, MinusCircle } from "@phosphor-icons/react";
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

export function Score({ correct, answered, omitted }: Pick<BankResult, "correct" | "answered" | "omitted">) {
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
          <dt>Preguntas</dt>
          <dd>{answered}</dd>
        </div>
      </dl>
    </div>
  );
}

type Item = BankReview["items"][number];
const hit = (q: Item) => q.choice === q.correctOptionIndex;

export function QuestionView({ item, onChoose }: { item: Item; onChoose?: (index: number) => void }) {
  return (
    <div className={s.review}>
      <small>{[...item.subjects, ...item.topics].filter(Boolean).join(" · ")}</small>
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
                {item.rationales?.[i] && <span className={s.reason}>{item.rationales[i]}</span>}
              </span>
            </div>
          ))}
      {item.difficulty && <small>Dificultad {item.difficulty}/5</small>}
      {!onChoose &&
        item.links?.map(({ href, title }, i) => (
          <p key={i}>
            <a href={href} target="_blank" rel="noopener noreferrer">
              {title} ↗
            </a>
          </p>
        ))}
      {!onChoose && item.explanation && (
        <div className={s.explain}>
          <strong>Explicación</strong>
          <p>{item.explanation}</p>
        </div>
      )}
    </div>
  );
}

function Breakdown({ data }: { data: BankReview }) {
  const [onlyErrors, setOnlyErrors] = useState(false);
  const [index, setIndex] = useState<number>();
  const ref = useRef<HTMLDivElement>(null);
  const { items } = data;
  const areas = new Map<string, { total: number; correct: number }>();
  for (const item of items) {
    const labels = item.topics.filter((t) => t && t !== "Sin tema");
    for (const label of new Set(labels.length ? labels : item.subjects)) {
      if (!label || label === "Sin materia") continue;
      const area = areas.get(label) ?? { total: 0, correct: 0 };
      area.total++;
      area.correct += Number(hit(item));
      areas.set(label, area);
    }
  }
  const weak = [...areas]
    .filter(([, a]) => a.correct < a.total)
    .sort(([, a], [, b]) => a.correct / a.total - b.correct / b.total)
    .slice(0, 4);
  const shown = items.map((_, i) => i).filter((i) => !onlyErrors || !hit(items[i]!));
  function go(i: number | undefined) {
    if (i !== undefined) setLast(i);
    setIndex(i);
    requestAnimationFrame(() => {
      const target = ref.current?.querySelector<HTMLElement>(
        i === undefined ? '[aria-expanded="false"][data-return]' : '[aria-expanded="true"]',
      );
      target?.focus({ preventScroll: true });
      target?.scrollIntoView({ block: i === undefined ? "nearest" : "start" });
    });
  }
  const [last, setLast] = useState(-1);
  return (
    <div ref={ref}>
      {data.average !== null && (
        <p className={s.compare}>
          Promedio de otros estudiantes en este examen <strong>{data.average}%</strong>
        </p>
      )}
      {weak.length > 0 && (
        <section className={s.weak}>
          <h3>Para repasar</h3>
          {weak.map(([label, area]) => (
            <div key={label}>
              <span>{label}</span>
              <progress aria-label={label} value={area.correct} max={area.total} />
              <b>
                {area.correct} de {area.total}
              </b>
            </div>
          ))}
        </section>
      )}
      <div className={s.heading}>
        <h3>Preguntas</h3>
        {items.some((q) => !hit(q)) && (
          <button
            aria-pressed={onlyErrors}
            onClick={() => {
              setOnlyErrors(!onlyErrors);
              setIndex(undefined);
            }}
          >
            {onlyErrors ? "Ver todas" : "Errores y omisiones"}
          </button>
        )}
      </div>
      <div className={s.legend}>
        <span>Tu respuesta</span>
        <span>Aciertos de otros</span>
      </div>
      {shown.map((i, pos) => {
        const item = items[i]!,
          open = index === i;
        const state = hit(item) ? "Correcta" : item.choice === null ? "Sin responder" : "Incorrecta";
        const Icon = hit(item) ? CheckCircle : item.choice === null ? MinusCircle : XCircle;
        return (
          <div className={s.breakdown} key={i}>
            <button aria-expanded={open} data-return={last === i || undefined} onClick={() => go(open ? undefined : i)}>
              <Icon
                size={22}
                weight="fill"
                color={hit(item) ? "#087d70" : item.choice === null ? "#657792" : "#bc354b"}
              />
              <span>
                <b>
                  {i + 1}. {item.prompt}
                </b>
                <small>{state}</small>
              </span>
              <strong>
                {item.peers === null ? <span aria-label="Datos insuficientes">—</span> : item.peers + "%"}
              </strong>
              <CaretRight />
            </button>
            {open && (
              <>
                <QuestionView item={item} />
                <div className={s.controls}>
                  <button disabled={!pos} onClick={() => go(shown[pos - 1])}>
                    Anterior
                  </button>
                  <button onClick={() => go(undefined)}>Volver a la lista</button>
                  <button disabled={pos === shown.length - 1} onClick={() => go(shown[pos + 1])}>
                    Siguiente
                  </button>
                </div>
              </>
            )}
          </div>
        );
      })}
      {items.some((q) => q.peers === null) && (
        <small>— Datos insuficientes. Se necesitan 10 estudiantes distintos de ti con respuesta en modo examen.</small>
      )}
      <details className={s.criteria}>
        <summary>Cómo se calcula</summary>
        Se cuenta la primera respuesta de cada estudiante en modo examen para esta versión. Se excluyen tus intentos,
        las omisiones y el modo estudio. El promedio del examen compara el primer resultado de cada estudiante con las
        mismas preguntas, incluidas las omitidas.
      </details>
    </div>
  );
}

function SaveCards({ id, count, decks }: { id: string; count: number; decks: string[] }) {
  const [selected, select] = useState(decks.includes("Banco de preguntas") ? "Banco de preguntas" : (decks[0] ?? ""));
  const [custom, rename] = useState("Banco de preguntas");
  const deck = selected || custom;
  const [busy, wait] = useState(false),
    [added, setAdded] = useState<number>(),
    [error, fail] = useState(false);
  if (added !== undefined)
    return (
      <p role="status">
        {added ? "Flashcards añadidas a «" + deck.trim() + "»: " + added : "Ya tienes todas estas flashcards."}
      </p>
    );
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
      setAdded(body.added);
    } catch {
      fail(true);
    } finally {
      wait(false);
    }
  }
  return (
    <details className={s.form}>
      <summary>Guardar flashcards ({count})</summary>
      {!!decks.length && (
        <label>
          Mazo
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
          <input disabled={busy} maxLength={100} value={custom} onChange={(e) => rename(e.target.value)} />
        </label>
      )}
      <button className={s.primary} disabled={busy || !deck.trim()} onClick={save}>
        {busy ? "Guardando…" : "Añadir al mazo"}
      </button>
      {error && <p role="alert">No se confirmó el guardado. Vuelve a intentarlo.</p>}
    </details>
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
    <BankDialog
      wide={r.reviewable}
      title={r.title}
      close={() => {
        if (!busy) close();
      }}
    >
      <small>
        {date(r)} · {r.mode === "study" ? "Estudio" : "Examen"}
      </small>
      <div className={s.reportSummary}>
        <Score {...r} />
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
      {!!data?.cards && <SaveCards key={r.id} id={r.id} count={data.cards} decks={data.decks ?? []} />}
      {repeat && (
        <div className={s.controls}>
          <button disabled={busy} onClick={close}>
            <ArrowLeft /> Volver al banco
          </button>
          <button disabled={busy} onClick={repeat}>
            Repetir examen
          </button>
        </div>
      )}
      {error && <p role="alert">{error}</p>}
      {!r.reviewable ? (
        <small>Este examen solo conserva el resumen.</small>
      ) : data ? (
        <Breakdown data={data} />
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
    </BankDialog>
  );
}
