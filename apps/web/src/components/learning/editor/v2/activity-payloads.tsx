"use client";

import { useRef } from "react";
import { Trash } from "@phosphor-icons/react";
import type { RouteActivity } from "@cediah/contracts";
import { nextLocalKeyV2 } from "./editor-model";
import { FieldV2, HelpV2 } from "./sources-fields";
import { choiceCorrectV2 } from "./activity-model";
import { ActivityFeedbackV2, type ActivityFieldsPropsV2 } from "./activity-fields";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";
export { ActivityStudyV2 } from "./study-editor";

type ChoiceFields = ActivityFieldsPropsV2<Extract<RouteActivity, { kind: "single_choice" }>>;
function DistractorFeedback({ activity, path, issues, onChange, index }: ChoiceFields & { index: number }) {
  const payload = activity.payload;
  const option = payload.options[index]!;
  return <FieldV2 label={`Por qué es incorrecta: opción ${index + 1}`} path={`${path}.payload.distractorFeedback.${option.key}`} issues={issues}>{(input) => <textarea {...input} rows={2} maxLength={2000} value={payload.distractorFeedback[option.key] ?? ""} onChange={(event) => onChange({ ...activity, payload: { ...payload, distractorFeedback: { ...payload.distractorFeedback, [option.key]: event.target.value } } })} />}</FieldV2>;
}
export function ActivityChoiceOptionsV2(props: ChoiceFields & { question?: boolean }) {
  const { activity, path, issues, onChange } = props;
  const payload = activity.payload;
  const addRef = useRef<HTMLButtonElement>(null);
  return <div className={local.stack}>
    <h4>Marca la respuesta correcta<span className={local.required} aria-hidden="true"> *</span></h4>
    {payload.options.map((option, index) => {
      const correct = option.key === payload.correctKey;
      return <div className={local.answerOption} key={option.key}>
        <label>
          <input type="radio" name={`${path}.payload.correctKey`} checked={correct} onChange={() => onChange(choiceCorrectV2(activity, option.key))}
            data-field-path={correct || !index && !payload.options.some(o => o.key === payload.correctKey) ? `${path}.payload.correctKey` : undefined}
            aria-label={`Marcar opción ${index + 1} como correcta`} />
          {correct ? "Correcta" : "Marcar como correcta"}
        </label>
        <FieldV2 label={`Opción ${index + 1}`} path={`${path}.payload.options.${index}.text`} issues={issues}>{(input) => <textarea {...input} placeholder="Escribe una respuesta…" rows={2} maxLength={2000} required value={option.text} onChange={(event) => onChange({ ...activity, payload: { ...payload, options: payload.options.map((item) => item.key === option.key ? { ...item, text: event.target.value } : item) } })} />}</FieldV2>
        {payload.options.length > 2 && <button className={styles.textButton} title="Eliminar opción" type="button" disabled={activity.misconceptionMappings.some((item) => item.responseKey === option.key)} aria-label={`Eliminar opción ${index + 1}`} onClick={() => { const options = payload.options.filter((item) => item.key !== option.key); const correctKey = payload.correctKey === option.key ? options[0]!.key : payload.correctKey; onChange(choiceCorrectV2({ ...activity, payload: { ...payload, options } }, correctKey)); addRef.current?.focus(); }}><Trash size={16} aria-hidden /></button>}
        {correct ? <ActivityFeedbackV2 {...props} /> : <DistractorFeedback {...props} index={index} />}
      </div>;
    })}
    <button ref={addRef} className={styles.secondaryButton} type="button" disabled={payload.options.length >= 6} onClick={() => { const key = nextLocalKeyV2("opcion", payload.options.map((item) => item.key)); onChange({ ...activity, payload: { ...payload, options: [...payload.options, { key, text: "" }], distractorFeedback: { ...payload.distractorFeedback, [key]: "" } } }); }}>Añadir opción</button></div>;
}
export function ActivityShortSolutionV2({ activity, path, issues, onChange }: ActivityFieldsPropsV2<Extract<RouteActivity, { kind: "short_answer" }>>) {
  const payload = activity.payload;
  return <FieldV2 label="Respuesta modelo" path={`${path}.payload.modelAnswer`} issues={issues}>{(input) => <textarea {...input} required rows={2} maxLength={500} value={payload.modelAnswer} onChange={(event) => onChange({ ...activity, payload: { ...payload, modelAnswer: event.target.value, acceptedAnswers: [event.target.value], maxChars: 500 } })} />}</FieldV2>;
}
export function ActivityConstructedSolutionV2({ activity, path, issues, onChange }: ActivityFieldsPropsV2<Extract<RouteActivity, { kind: "constructed_response" }>>) {
  const payload = activity.payload;
  const addRef = useRef<HTMLButtonElement>(null);
  return <div className={local.stack}><div className={local.fieldLabel}><span>Autoevaluación</span><HelpV2 label="cómo se comprueba la respuesta">La autoevaluación es formativa y no acredita dominio. El reverso y la rúbrica se muestran al alumno después de responder y revelar.</HelpV2></div>
    <FieldV2 label="Respuesta o reverso" path={`${path}.payload.modelAnswer`} issues={issues}>{(input) => <textarea {...input} required rows={4} maxLength={4000} value={payload.modelAnswer} onChange={(event) => onChange({ ...activity, payload: { ...payload, modelAnswer: event.target.value } })} />}</FieldV2>
    <h4>Criterios de autoevaluación</h4>{payload.rubric.map((entry, index) => <div key={entry.key} className={local.activitySubcard}><div className={styles.fieldGrid}><FieldV2 label={`Criterio ${index + 1}`} path={`${path}.payload.rubric.${index}.criterion`} issues={issues}>{(input) => <textarea {...input} required rows={2} maxLength={2000} value={entry.criterion} onChange={(event) => onChange({ ...activity, payload: { ...payload, rubric: payload.rubric.map((item) => item.key === entry.key ? { ...item, criterion: event.target.value } : item) } })} />}</FieldV2><FieldV2 label={`Ejemplo del criterio ${index + 1}`} path={`${path}.payload.rubric.${index}.example`} issues={issues}>{(input) => <textarea {...input} required rows={2} maxLength={2000} value={entry.example} onChange={(event) => onChange({ ...activity, payload: { ...payload, rubric: payload.rubric.map((item) => item.key === entry.key ? { ...item, example: event.target.value } : item) } })} />}</FieldV2></div><button className={styles.textButton} type="button" disabled={payload.rubric.length <= 1} aria-label={`Eliminar criterio ${index + 1}`} onClick={() => { onChange({ ...activity, payload: { ...payload, rubric: payload.rubric.filter((item) => item.key !== entry.key) } }); addRef.current?.focus(); }}>Eliminar criterio</button></div>)}
    <button ref={addRef} className={styles.secondaryButton} type="button" disabled={payload.rubric.length >= 8} onClick={() => { const key = nextLocalKeyV2("criterio", payload.rubric.map((item) => item.key)); onChange({ ...activity, payload: { ...payload, rubric: [...payload.rubric, { key, criterion: "", example: "" }] } }); }}>Añadir criterio</button>
  </div>;
}
