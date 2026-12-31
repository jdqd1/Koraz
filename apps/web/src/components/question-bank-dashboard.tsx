import { useState } from "react";
import { CaretRight, Plus, ClipboardText } from "@phosphor-icons/react";
import type { BankResult } from "@cediah/contracts";
import { Score, date, percent, ExamReport } from "./question-bank-report";
import s from "./question-bank.module.css";

export function BankDashboard({ history, create }: { history: BankResult[]; create: () => void }) {
  const [detail, setDetail] = useState<BankResult>();
  const [count, setCount] = useState(10);
  if (detail) return <ExamReport result={detail} close={() => setDetail(undefined)} />;
  const recent = history
    .filter((r) => r.date)
    .slice(0, 7)
    .reverse();
  const totals = history.reduce(
    (a, r) => ({ correct: a.correct + r.correct, omitted: a.omitted + r.omitted, answered: a.answered + r.answered }),
    {
      correct: 0,
      omitted: 0,
      answered: 0,
    },
  );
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
    </>
  );
}
