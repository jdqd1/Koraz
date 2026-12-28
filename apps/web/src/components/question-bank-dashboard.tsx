import { useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { CaretRight, Plus, X, ClipboardText } from "@phosphor-icons/react";
import type { BankResult } from "@cediah/contracts";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import s from "./question-bank.module.css";

export function BankDialog({ title, close, children }: { title: string; close: () => void; children: ReactNode }) {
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
        className={s.bank + " " + s.dialog}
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

const percent = ({ correct, answered }: Pick<BankResult, "correct" | "answered">) =>
  Math.round((100 * correct) / answered);
const date = (r: BankResult) =>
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

function Score({ correct, answered }: Pick<BankResult, "correct" | "answered">) {
  const value = percent({ correct, answered });
  return (
    <div className={s.score}>
      <div
        className={s.ring}
        style={{ background: "conic-gradient(#087d70 " + (100 * correct) / answered + "%, #e1e9f5 0)" }}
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
          <dd>{answered - correct}</dd>
        </div>
        <div>
          <dt>Preguntas</dt>
          <dd>{answered}</dd>
        </div>
      </dl>
    </div>
  );
}

export function BankDashboard({ history, create }: { history: BankResult[]; create: () => void }) {
  const [detail, setDetail] = useState<BankResult>();
  const [count, setCount] = useState(10);
  const recent = history
    .filter((r) => r.date)
    .slice(0, 7)
    .reverse();
  const totals = history.reduce((a, r) => ({ correct: a.correct + r.correct, answered: a.answered + r.answered }), {
    correct: 0,
    answered: 0,
  });
  return (
    <>
      <div className={s.head}>
        <h1>Banco de preguntas</h1>
        <button className={s.primary} onClick={create}>
          <Plus weight="bold" size={18} />
          Crear examen
        </button>
      </div>
      {history.length ? (
        <>
          <section className={s.stats} aria-label="Rendimiento">
            <Score {...totals} />
            {recent.length > 0 && (
              <div className={s.trend}>
                <strong>Aciertos por examen</strong>
                <div className={s.bars}>
                  {recent.map((r) => (
                    <button
                      key={r.id}
                      onClick={() => setDetail(r)}
                      aria-label={r.title + " · " + percent(r) + "%"}
                      title={date(r)}
                    >
                      <span style={{ height: Math.max(2, percent(r)) + "%" }}>
                        <b>{percent(r)}%</b>
                      </span>
                    </button>
                  ))}
                </div>
                <small>
                  {recent.length === 1
                    ? "Último examen"
                    : "Últimos " + recent.length + " · del más antiguo al más reciente"}
                </small>
              </div>
            )}
          </section>
          <div className={s.heading}>
            <h2>
              Mis exámenes <small>{history.length}</small>
            </h2>
          </div>
          <div className={s.list}>
            {history.slice(0, count).map((r) => (
              <button key={r.id} className={s.record} onClick={() => setDetail(r)}>
                <span>
                  <strong>{r.title}</strong>
                  <small>{date(r)}</small>
                </span>
                <small>
                  {r.correct} de {r.answered}
                </small>
                <strong>{percent(r)}%</strong>
                <CaretRight weight="bold" />
              </button>
            ))}
          </div>
          {count < history.length && <button onClick={() => setCount(count + 10)}>Ver más exámenes</button>}
        </>
      ) : (
        <div className={s.empty}>
          <ClipboardText size={44} />
          <h2>Aún no has terminado un examen</h2>
          <p>Aquí verás tu progreso y tus resultados.</p>
        </div>
      )}
      {detail && (
        <BankDialog title={detail.title} close={() => setDetail(undefined)}>
          <small>
            {date(detail)} · {detail.mode === "study" ? "Estudio" : "Examen"}
          </small>
          <Score {...detail} />
          <dl className={s.times}>
            <div>
              <dt>Tiempo total</dt>
              <dd>{duration(detail.seconds)}</dd>
            </div>
            <div>
              <dt>Por pregunta</dt>
              <dd>{detail.seconds === null ? "Sin registro" : Math.round(detail.seconds / detail.answered) + " s"}</dd>
            </div>
          </dl>
        </BankDialog>
      )}
    </>
  );
}
