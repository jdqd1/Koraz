"use client";

import type { RouteActivity, RoutePackage } from "@cediah/contracts";
import { nextLocalKeyV2 } from "./editor-model";
import { FieldV2, type FormIssueV2 } from "./sources-fields";
import type { EditableActivityV2 } from "./activity-model";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";
import { EditorDisclosureV2 } from "./editor-disclosure";
import { sourceLabelV2 } from "./source-labels";

export type ActivityFieldsPropsV2<A extends EditableActivityV2 = EditableActivityV2> = {
  activity: A; pkg: RoutePackage; path: string; issues: FormIssueV2[]; onChange: (activity: A) => void;
};
export function ActivitySourcesV2({ pkg, value, path, label, onChange }: { pkg: RoutePackage; value: string[]; path: string; label: string; onChange: (keys: string[]) => void }) {
  return <fieldset className={local.choices} data-field-path={path} tabIndex={-1}><legend>{label}</legend>
    {pkg.sources.map((source) => <label key={source.key} className={`${styles.checkboxRow} ${local.sourceChoice}`}><input type="checkbox" checked={value.includes(source.key)} onChange={(event) => onChange(event.target.checked ? [...value, source.key] : value.filter((key) => key !== source.key))} /><span>{sourceLabelV2(pkg.sources, source)}{source.locator.heading || source.locator.page ? <small>{source.locator.heading}{source.locator.heading && source.locator.page ? " · " : ""}{source.locator.page ? `Página ${source.locator.page}` : ""}</small> : null}</span></label>)}
    {!pkg.sources.length ? <p className={styles.fieldHint}>Añade fuentes en Contenido.</p> : null}
    {value.some((key) => !pkg.sources.some((source) => source.key === key)) ? <p role="alert" className={styles.fieldError}>Hay fuentes ausentes. <button type="button" className={styles.textButton} onClick={() => onChange(value.filter((key) => pkg.sources.some((source) => source.key === key)))}>Retirar vínculos ausentes</button></p> : null}
  </fieldset>;
}
const representations: Record<RouteActivity["representation"], string> = { text: "Texto", image: "Imagen", table: "Tabla", diagram: "Diagrama", case: "Caso" };
export function ActivityTitleV2({ activity, path, issues, onChange }: ActivityFieldsPropsV2) {
  return <FieldV2 label="Título de la actividad" path={`${path}.displayTitle`} issues={issues} wide
    hint="Nombra lo que aprenderá el estudiante sin revelar la respuesta.">
    {input => <input {...input} data-activity-title maxLength={240} placeholder="Ej. Trayecto de la vena cava inferior"
      value={activity.displayTitle ?? ""} onChange={event => onChange({ ...activity, displayTitle: event.target.value || undefined })} />}
  </FieldV2>;
}

export function ActivityPromptV2({ activity, path, issues, onChange }: ActivityFieldsPropsV2) {
  return <FieldV2 label={activity.kind === "constructed_response" ? "Pregunta o anverso" : "Consigna"} path={`${path}.prompt`} issues={issues} wide>{(input) => <textarea {...input} className={local.canvasPrompt} placeholder="Escribe lo que verá el estudiante…" required rows={2} maxLength={4000} value={activity.prompt} onChange={(event) => onChange({ ...activity, prompt: event.target.value })} />}</FieldV2>;
}
export function ActivitySettingsV2({ activity, pkg, path, issues, onChange }: ActivityFieldsPropsV2) {
  function patch(values: Partial<EditableActivityV2>) { onChange({ ...activity, ...values } as EditableActivityV2); }
  return <div className={local.activitySettings}><EditorDisclosureV2 title="Actividad" initiallyOpen={!activity.objectiveKey || !activity.sourceKeys.length}><div className={local.stack}>
    <FieldV2 label="Objetivo principal" path={`${path}.objectiveKey`} issues={issues}>{(input) => <select {...input} value={activity.objectiveKey} onChange={(event) => patch({ objectiveKey: event.target.value })}>{!pkg.objectives.some((item) => item.key === activity.objectiveKey) ? <option value={activity.objectiveKey}>Selecciona un objetivo existente</option> : null}{pkg.objectives.map((item) => <option key={item.key} value={item.key}>{item.title || "Objetivo sin título"}</option>)}</select>}</FieldV2>
  </div></EditorDisclosureV2>
    <EditorDisclosureV2 title="Opciones avanzadas"><div className={`${styles.fieldGrid} ${local.activityDetailGrid}`}>
      <FieldV2 label="Pistas opcionales" path={`${path}.hints`} issues={issues} wide hint="Una pista por línea, hasta tres. Consultar una pista convierte el intento en práctica con ayuda.">{(input) => <textarea {...input} rows={3} value={activity.hints.join("\n")} onChange={(event) => patch({ hints: event.target.value ? event.target.value.split("\n") : [] })} />}</FieldV2>
      </div><EditorDisclosureV2 title="Presentación y accesibilidad"><div className={styles.fieldGrid}>
      <FieldV2 label="Representación" path={`${path}.representation`} issues={issues} hint="La forma de presentar el conocimiento. Se propone según el tipo de actividad; cámbiala si la pregunta usa otra representación.">{(input) => <select {...input} value={activity.representation} onChange={(event) => patch({ representation: event.target.value as RouteActivity["representation"] })}>{Object.entries(representations).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</FieldV2>
      <FieldV2 label="Actividad alternativa" path={`${path}.alternativeActivityKey`} issues={issues} hint="Una forma accesible de trabajar la misma capacidad cuando no se puede usar la actividad original.">{(input) => <select {...input} value={activity.alternativeActivityKey ?? ""} onChange={(event) => patch({ alternativeActivityKey: event.target.value || null })}><option value="">Sin alternativa</option>{activity.alternativeActivityKey && !pkg.activities.some((item) => item.key === activity.alternativeActivityKey) ? <option value={activity.alternativeActivityKey}>Vínculo ausente: selecciona otra actividad</option> : null}{pkg.activities.filter((item) => item.key !== activity.key).map((item) => <option key={item.key} value={item.key}>{item.prompt || "Actividad sin consigna"}</option>)}</select>}</FieldV2>
      </div></EditorDisclosureV2></EditorDisclosureV2>
  </div>;
}
export function ActivityFeedbackV2({ activity, pkg, path, issues, onChange }: ActivityFieldsPropsV2) {
  return <div className={local.stack}><FieldV2 label="Explicación de la respuesta" path={`${path}.feedback.explanation`} issues={issues} hint="Explica el porqué de la respuesta, separado de la consigna.">{(input) => <textarea {...input} required rows={3} maxLength={4000} value={activity.feedback.explanation} onChange={(event) => onChange({ ...activity, feedback: { ...activity.feedback, explanation: event.target.value } })} />}</FieldV2>
    <FieldV2 label="Error común y cómo corregirlo" path={`${path}.feedback.commonError`} issues={issues} hint="Nombra una confusión concreta de esta pregunta, explica por qué ocurre y da una clave para corregirla. Evita consejos genéricos como «revisa la guía».">{(input) => <textarea {...input} rows={3} maxLength={4000} placeholder="Qué suele confundirse aquí y cómo distinguirlo…" value={activity.feedback.commonError} onChange={(event) => onChange({ ...activity, feedback: { ...activity.feedback, commonError: event.target.value } })} />}</FieldV2>
  </div>;
}
