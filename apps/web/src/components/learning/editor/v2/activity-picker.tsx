"use client";

import { useRef, useState } from "react";
import { Dialog } from "radix-ui";
import { BookOpen, CheckCircle, TextT, ChatText, ArrowsLeftRight, Image, ListNumbers, Stethoscope, X } from "@phosphor-icons/react";
import { activityTypesV2, type ActivityPresetV2 } from "./activity-model";
import { activityGroupLabelV2, activityModesV2, modeLabelsV2, activityCatalogV2, activityExampleV2, activityPresetGroupsV2 } from "./activity-catalog";
import { ActivityStudentPreviewV2 } from "./activity-student-preview";
import { FieldV2 } from "./sources-fields";
import type { RoutePackage } from "@cediah/contracts";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";

export const activityIconsV2 = { study: BookOpen, single_choice: CheckCircle, short_answer: TextT, constructed_response: ChatText, match: ArrowsLeftRight, image_target: Image, sequence: ListNumbers, case: Stethoscope };

export function ActivityPickerV2({ pkg, disabled, open, onOpenChange, onCreate, presets, defaultObjective }: {
  defaultObjective?: string;
  pkg: RoutePackage; disabled: boolean; open: boolean; onOpenChange: (open: boolean) => void;
  onCreate: (preset: ActivityPresetV2, objectiveKey: string) => void; presets?: readonly ActivityPresetV2[];
}) {
  const [preset, setPreset] = useState<ActivityPresetV2>(presets?.[0] ?? "study");
  const creating = useRef(false);
  const [objectiveKey, setObjectiveKey] = useState(defaultObjective ?? "");
  const selectedObjective = pkg.objectives.some(item => item.key === objectiveKey) ? objectiveKey : pkg.objectives[0]?.key ?? "";
  const primary = activityPresetGroupsV2.flatMap(group => group.presets).find(key => activityModesV2[key]?.includes(preset)) ?? preset;
  const modes = (activityModesV2[primary] ?? []).filter(key => !presets || presets.includes(key));
  const info = activityCatalogV2[preset];
  const examples = activityExampleV2(preset);
  const [exampleIndex, setExampleIndex] = useState(0);
  const example = examples[Math.min(exampleIndex, examples.length - 1)]!;
  const cannotCreate = disabled || !selectedObjective || pkg.activities.length + info.count > 2000;
  return <Dialog.Root open={open} onOpenChange={onOpenChange}><Dialog.Portal>
    <Dialog.Overlay className={`${styles.dialogOverlay} ${local.dialogOverlay}`} />
    <Dialog.Content className={local.pickerDialog} data-editor-surface onCloseAutoFocus={event => { if (creating.current) { event.preventDefault(); creating.current = false; } }}>
      <header className={local.pickerHeader}>
        <Dialog.Title>{presets ? "Elegir tipo de pregunta" : "Elegir actividad"}</Dialog.Title>
        <Dialog.Close asChild><button className={local.iconButton} type="button" aria-label={presets ? "Cerrar selector de preguntas" : "Cerrar selector de actividades"}><X size={22} aria-hidden /></button></Dialog.Close>
      </header>
      <div className={local.pickerBody}>
        <nav className={local.pickerTypes} aria-label={presets ? "Tipos de pregunta" : "Tipos de actividad"}>{activityPresetGroupsV2.filter(group => group.presets.some(value => !presets || presets.includes(value))).map(group => <div key={group.label}><h3>{group.label}</h3>{group.presets.filter(value => !presets || presets.includes(value)).map(value => {
          const Icon = activityIconsV2[value];
          return <button type="button" key={value} aria-pressed={primary === value} onClick={() => { setPreset(value); setExampleIndex(0); }}><Icon size={20} aria-hidden /><span>{presets ? activityTypesV2[value] : activityGroupLabelV2(value)}</span></button>;
        })}</div>)}</nav>
        <div className={local.pickerPreview} key={primary}>
          {modes.length > 1 && <select className={local.pickerMode} aria-label="Modalidad" value={preset} onChange={event => {
            setPreset(event.target.value as ActivityPresetV2); setExampleIndex(0);
          }}>{modes.map(mode => <option key={mode} value={mode}>{modeLabelsV2[mode] ?? activityTypesV2[mode]}</option>)}</select>}
          <Dialog.Description className={local.pickerPurpose}>{presets && preset === "short_answer"
            ? "La evaluación comprueba las variantes aceptadas. Incluye todos los sinónimos válidos." : info.purpose}</Dialog.Description>
          {preset === "mechanism" && <div className={local.caseTabs} aria-label="Partes de la actividad">{["Ordenar", "Explicar", "Predecir"].map((label, index) =>
            <button type="button" key={label} aria-pressed={exampleIndex === index} onClick={() => setExampleIndex(index)}>{label}</button>)}</div>}
          <ActivityStudentPreviewV2 key={`${preset}:${exampleIndex}`} activity={presets ? { ...example, use: "gate" } : example} activities={examples} example />
        </div>
      </div>
      <footer className={local.pickerFooter}>
        <FieldV2 label={presets ? "Objetivo de la pregunta" : "Objetivo de nueva actividad"} path="activity.newObjective">{input => <select {...input} title={pkg.objectives.find(item => item.key === selectedObjective)?.title} value={selectedObjective} disabled={disabled} onChange={event => setObjectiveKey(event.target.value)}>{!selectedObjective ? <option value="">Añade un objetivo primero</option> : null}{pkg.objectives.map(objective => <option key={objective.key} value={objective.key}>{objective.title || "Objetivo sin título"}</option>)}</select>}</FieldV2>
        <button className={styles.primaryAction} type="button" disabled={cannotCreate} onClick={() => { creating.current = true; onCreate(preset, selectedObjective); }}>{presets ? "Crear pregunta" : info.count === 1 ? "Crear actividad" : `Crear ${info.count} actividades`}</button>
      </footer>
    </Dialog.Content>
  </Dialog.Portal></Dialog.Root>;
}
