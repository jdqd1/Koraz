import { CaretDown } from "@phosphor-icons/react";
import styles from "./visual.module.css";

// Keep the native picker and let the visible value wrap across lines.
export function AnswerSelect({ id, value, choices, placeholder, onChange }: {
  id?: string;
  value: string;
  choices: readonly { key: string; text: string }[];
  placeholder: string;
  onChange: (value: string) => void;
}) {
  const selected = choices.find(choice => choice.key === value);
  return <span className={styles.picker}>
    <select id={id} value={value} onChange={event => onChange(event.target.value)}>
      <option value="">{placeholder}</option>
      {choices.map(choice => <option key={choice.key} value={choice.key}>{choice.text}</option>)}
    </select>
    <span aria-hidden="true">{selected?.text ?? placeholder}<CaretDown size={16} /></span>
  </span>;
}
