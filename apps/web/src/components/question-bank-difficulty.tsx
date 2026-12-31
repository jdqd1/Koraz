import { Flame } from "@phosphor-icons/react";
import s from "./question-bank.module.css";

export const difficultyLabels = ["Sin asignar", "Muy fácil", "Fácil", "Media", "Difícil", "Muy difícil"];
const levels = [1, 2, 3, 4, 5];

export function Difficulty({ value = 0 }: { value?: number }) {
  const label = value ? "Dificultad " + value + " de 5" : "Dificultad sin asignar";
  return (
    <span className={s.flames} role="img" aria-label={label} title={label}>
      {levels.map(n => <Flame key={n} weight="fill" color={n <= value ? "currentColor" : "#bec9d9"} />)}
    </span>
  );
}

export function DifficultyPicker({ value = 0, onChange }: { value?: number; onChange: (level?: number) => void }) {
  return (
    <div>
      <span aria-live="polite">Dificultad · {difficultyLabels[value]}</span>
      <div className={s.flames} role="group" aria-label="Dificultad">
        {levels.map(n => (
          <button key={n} type="button" aria-label={difficultyLabels[n]} aria-pressed={value === n}
            title={value === n ? "Quitar dificultad" : difficultyLabels[n]}
            onClick={() => onChange(n === value ? undefined : n)}>
            <Flame size={26} weight="fill" color={n <= value ? "currentColor" : "#bec9d9"} />
          </button>
        ))}
      </div>
    </div>
  );
}
