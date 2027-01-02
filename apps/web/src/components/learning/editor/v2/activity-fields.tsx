"use client";

import type { RoutePackage } from "@cediah/contracts";
import { FieldV2, type FormIssueV2 } from "./sources-fields";
import type { EditableActivityV2 } from "./activity-model";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";
import { sourceLabelV2 } from "./source-labels";

export type ActivityFieldsPropsV2<A extends EditableActivityV2 = EditableActivityV2> = {
  onPackage?: (pkg: RoutePackage) => void; activity: A; pkg: RoutePackage; path: string; issues: FormIssueV2[]; onChange: (activity: A) => void;
};
export function ActivitySourcesV2({ pkg, value, path, label, onChange }: { pkg: RoutePackage; value: string[]; path: string; label: string; onChange: (keys: string[]) => void }) {
  return <fieldset className={local.choices} data-field-path={path} tabIndex={-1}><legend>{label}</legend>
    {pkg.sources.map((source) => <label key={source.key} className={`${styles.checkboxRow} ${local.sourceChoice}`}><input type="checkbox" checked={value.includes(source.key)} onChange={(event) => onChange(event.target.checked ? [...value, source.key] : value.filter((key) => key !== source.key))} /><span>{sourceLabelV2(pkg.sources, source)}{source.locator.heading || source.locator.page ? <small>{source.locator.heading}{source.locator.heading && source.locator.page ? " · " : ""}{source.locator.page ? `Página ${source.locator.page}` : ""}</small> : null}</span></label>)}
    {!pkg.sources.length ? <p className={styles.fieldHint}>Añade fuentes en Contenido.</p> : null}
    {value.some((key) => !pkg.sources.some((source) => source.key === key)) ? <p role="alert" className={styles.fieldError}>Hay fuentes ausentes. <button type="button" className={styles.textButton} onClick={() => onChange(value.filter((key) => pkg.sources.some((source) => source.key === key)))}>Retirar vínculos ausentes</button></p> : null}
  </fieldset>;
}
export function ActivityTitleV2({ activity, path, issues, onChange }: ActivityFieldsPropsV2) {
  return <FieldV2 label="Nombre" path={`${path}.displayTitle`} issues={issues} wide
    hint="Nombra lo que aprenderá el estudiante sin revelar la respuesta.">
    {input => <input {...input} data-activity-title maxLength={240} placeholder="Ej. Trayecto de la vena cava inferior"
      value={activity.displayTitle ?? ""} onChange={event => onChange({ ...activity, displayTitle: event.target.value || undefined })} />}
  </FieldV2>;
}

export function ActivityPromptV2({ activity, path, issues, onChange }: ActivityFieldsPropsV2) {
  return <FieldV2 label={activity.kind === "constructed_response" ? "Pregunta o anverso" : activity.kind === "study" ? "Introducción" : activity.kind === "case" ? "Presentación del caso" : ["match","sequence","image_target"].includes(activity.kind) ? "Instrucciones" : "Pregunta"} path={`${path}.prompt`} issues={issues} wide>{(input) => <textarea {...input} className={local.canvasPrompt} placeholder="Escribe lo que verá el estudiante…" required rows={2} maxLength={4000} value={activity.prompt} onChange={(event) => onChange({ ...activity, prompt: event.target.value })} />}</FieldV2>;
}
export function ActivityFeedbackV2<A extends EditableActivityV2>({ activity, path, issues, onChange }: ActivityFieldsPropsV2<A>) {
  return <div className={local.stack}><FieldV2 label={activity.kind === "single_choice" ? "Por qué es correcta" : activity.kind === "study" ? "Idea clave" : "Explicación"} path={`${path}.feedback.explanation`} issues={issues}>{(input) => <textarea {...input} required rows={3} maxLength={4000} value={activity.feedback.explanation} onChange={(event) => onChange({ ...activity, feedback: { ...activity.feedback, explanation: event.target.value } })} />}</FieldV2>
  </div>;
}
