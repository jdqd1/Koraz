"use client";

import { useState } from "react";
import { type RoutePackage } from "@cediah/contracts";
import { nextLocalKeyV2 } from "./editor-model";
import { type FormPropsV2 } from "./sources-fields";
import { ActivityDetailV2 } from "./activity-content";
import { ActivityPickerV2 } from "./activity-picker";
import { addActivityV2, replaceActivityV2, type ActivityPresetV2 } from "./activity-model";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";

import { activityDeletionBlockV2, deleteActivityV2 } from "./activity-model";

const questionPresets: readonly ActivityPresetV2[] = ["single_choice", "short_answer", "match", "comparison", "causal_map", "sequence", "image_target"];

export function addDiagnosticQuestion(pkg: RoutePackage, preset: ActivityPresetV2, objectiveKey: string): RoutePackage {
  if (!questionPresets.includes(preset)) return pkg;
  const next = addActivityV2(pkg, preset, objectiveKey);
  const question = next.activities[pkg.activities.length];
  if (!question) return pkg;
  const test = pkg.assessments.find(item => item.kind === "diagnostic") ?? {
    key: nextLocalKeyV2("diagnostico", pkg.assessments.map(item => item.key)), kind: "diagnostic" as const,
    afterUnitKey: null, thresholdPercent: 80, thresholdRationale: "Orientación opcional", candidateActivityKeys: [], objectiveKeys: [],
  };
  return { ...next, activities: next.activities.map(item => item === question ? { ...item, use: "diagnostic" as const } : item),
    assessments: [...pkg.assessments.filter(item => item !== test), { ...test,
      objectiveKeys: [...new Set([...test.objectiveKeys, objectiveKey])], candidateActivityKeys: [...test.candidateActivityKeys, question.key] }] };
}

export function AssessmentEditorV2({ draft, disabled, onChange, issues = [] }: FormPropsV2) {
  const pkg = draft.package;
  const [creating, setCreating] = useState(false);
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [editing, setEditing] = useState("");
  const current = pkg.assessments.find(item => item.kind === "diagnostic");
  const question = pkg.activities.find(item => item.key === editing);
  function update(next: RoutePackage) { onChange({ ...draft, package: next }); }
  function remove(key: string) {
    if (!current) return;
    const keys = current.candidateActivityKeys.filter(id => id !== key);
    const next = { ...pkg, assessments: pkg.assessments.flatMap(item => item !== current ? [item] : keys.length ? [{ ...item, candidateActivityKeys: keys }] : []) };
    if (activityDeletionBlockV2(next, key)) return;
    update(deleteActivityV2(next, key));
  }
  if (question) return <ActivityDetailV2 key={question.key} disabled={disabled} mode={mode} setMode={setMode}
    fields={{ activity: question, pkg, path: `package.activities.${pkg.activities.indexOf(question)}`, issues, onChange: next => update(replaceActivityV2(pkg, next)) }}
    back={<button className={styles.textButton} type="button" onClick={() => setEditing("")}>Volver al diagnóstico</button>} />;
  return <section className={styles.card}>
    <h2>Diagnóstico inicial</h2>
    <p>{pkg.objectives.length ? "Cada respuesta orienta al estudiante sobre qué temas priorizar u omitir." : "Crea una unidad antes de añadir preguntas."}</p>
    <div className={local.stack}>
      {current?.candidateActivityKeys.map((key, index) => {
        const item = pkg.activities.find(activity => activity.key === key);
        return <div key={key}>
          <button className={styles.textButton} type="button" onClick={() => { setEditing(key); setMode("edit"); }}>{index + 1}. {item?.prompt || "Pregunta sin título"}</button>
          <button type="button" className={styles.textButton} disabled={disabled} onClick={() => remove(key)}>Quitar</button>
        </div>;
      })}
      <button type="button" className={styles.primaryAction} disabled={disabled || !pkg.objectives.length || pkg.activities.length >= 2000} onClick={() => setCreating(true)}>Añadir pregunta</button>
    </div>
    {creating && <ActivityPickerV2 defaultObjective={pkg.objectives[0]!.key} pkg={pkg} disabled={disabled} open onOpenChange={setCreating}
      presets={questionPresets} onCreate={(preset, objectiveKey) => {
        const next = addDiagnosticQuestion(pkg, preset, objectiveKey);
        if (next === pkg) return;
        update(next); setMode("edit"); setEditing(next.activities[pkg.activities.length]!.key); setCreating(false);
      }} />}
  </section>;
}
