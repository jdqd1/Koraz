"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { type RoutePackage, validateRoutePackage } from "@cediah/contracts";
import { DropdownMenu } from "radix-ui";
import { UnitNavigator } from "./unit-navigator";
import ui from "./studio.module.css";
import { Plus, Exam, Clock, Trash, Target, FlagCheckered, Stack, ListChecks, ClipboardText, MagicWand, PencilSimple, CaretDown } from "@phosphor-icons/react";
import { nextLocalKeyV2 } from "./editor-model";
import { FieldV2, focusFieldIssueV2, type FormPropsV2 } from "./sources-fields";
import { ActivityContentV2 } from "./activity-content";
import { ActivityPickerV2 } from "./activity-picker";
import { addActivityV2, replaceActivityV2, activityTypesV2, type ActivityPresetV2 } from "./activity-model";
import { EditorDisclosureV2 } from "./editor-disclosure";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";

type Assessment = RoutePackage["assessments"][number];
export const assessmentLabelsV2: Record<Assessment["kind"], string> = { diagnostic: "Diagnóstico inicial", unit_gate: "Comprobación de unidad", checkpoint: "Repaso acumulativo", final: "Evaluación final", retention7: "Control a 7 días", retention30: "Control a 30 días" };
const assessmentIcons = { diagnostic: ClipboardText, unit_gate: ListChecks, checkpoint: Stack, final: FlagCheckered, retention7: Clock, retention30: Clock };
const questionPresets: readonly ActivityPresetV2[] = ["single_choice", "short_answer", "match", "comparison", "causal_map", "sequence", "image_target"];
const isDeferred = (kind: Assessment["kind"]) => kind === "retention7" || kind === "retention30";
const isReserved = (kind: Assessment["kind"]) => ["diagnostic", "final", "retention7", "retention30"].includes(kind);
export function assessmentCandidatesV2(pkg: RoutePackage, assessment: Assessment) {
  const children = new Set(pkg.activities.flatMap(activity => activity.kind === "case" ? activity.payload.stages.map(stage => stage.childActivityKey) : []));
  return pkg.activities.filter(activity => !children.has(activity.key) && ["single_choice", "short_answer", "match", "sequence", "image_target"].includes(activity.kind)
    && (activity.kind !== "image_target" || activity.payload.masking === "no_labels") && assessment.objectiveKeys.includes(activity.objectiveKey)
    && (isReserved(assessment.kind) ? activity.use === assessment.kind : ["learning", "gate"].includes(activity.use))
    && !pkg.assessments.some(other => other.key !== assessment.key && other.candidateActivityKeys.includes(activity.key) && (isReserved(assessment.kind) || isReserved(other.kind))));
}
export function addAssessmentV2(pkg: RoutePackage, kind: Assessment["kind"]): RoutePackage {
  if (pkg.assessments.length >= 200) return pkg;
  const afterUnitKey = kind === "unit_gate" || kind === "checkpoint" ? pkg.units[0]?.key ?? null : null;
  const objectiveKeys = pkg.objectives.filter(objective => kind === "diagnostic" ? objective.criticality === "core" && !objective.prerequisiteKeys.length : objective.required && (!afterUnitKey || objective.unitKey === afterUnitKey)).map(objective => objective.key);
  return { ...pkg, assessments: [...pkg.assessments, { key: nextLocalKeyV2(kind, pkg.assessments.map(item => item.key)), kind, afterUnitKey, objectiveKeys, candidateActivityKeys: [], thresholdPercent: 80,
    thresholdRationale: kind === "diagnostic" ? "El diagnóstico orienta el estudio y no acredita dominio ni impide avanzar. Su umbral numérico no se utiliza." : "Este control usa el criterio de producto predeterminado del 80 %; no representa un estándar universal de dominio." }] };
}
export function addAssessmentQuestionV2(pkg: RoutePackage, assessmentKey: string, preset: ActivityPresetV2, objectiveKey: string): RoutePackage {
  const assessment = pkg.assessments.find(item => item.key === assessmentKey);
  if (!assessment || !assessment.objectiveKeys.includes(objectiveKey) || !questionPresets.includes(preset)) return pkg;
  const next = addActivityV2(pkg, preset, objectiveKey);
  const created = next.activities[pkg.activities.length];
  if (!created) return pkg;
  const activity = { ...created, use: isReserved(assessment.kind) ? assessment.kind as "diagnostic" | "final" | "retention7" | "retention30" : "gate" as const,
    phase: isDeferred(assessment.kind) ? "retrieve" as const : created.phase };
  return { ...next, activities: next.activities.map(item => item.key === activity.key ? activity : item), assessments: next.assessments.map(item => item.key === assessmentKey ? { ...item, candidateActivityKeys: [...item.candidateActivityKeys, activity.key] } : item) };
}
export function prepareAssessments(pkg: RoutePackage) {
  let next = { ...pkg, reviewPlan: { objectiveKeys: [...new Set([...pkg.reviewPlan.objectiveKeys,
    ...pkg.objectives.filter(o => o.required).map(o => o.key)])] } };
  function ensure(kind: Assessment["kind"], afterUnitKey: string | null = null, owners?: string[]) {
    if (next.assessments.length >= 200 || next.assessments.some(a => a.kind === kind && a.afterUnitKey === afterUnitKey)) return;
    next = addAssessmentV2(next, kind);
    const assessment = next.assessments.at(-1)!;
    assessment.afterUnitKey = afterUnitKey;
    if (owners) assessment.objectiveKeys = owners;
    const pool = assessmentCandidatesV2(next, assessment);
    assessment.candidateActivityKeys = assessment.objectiveKeys.flatMap(key => {
      const candidate = pool.find(item => item.objectiveKey === key && item.phase !== "remediate");
      return candidate ? [candidate.key] : [];
    }).slice(0, kind === "diagnostic" ? 8 : kind === "checkpoint" ? 10 : 2000);
  }
  ensure("diagnostic");
  const required = new Set(pkg.objectives.filter(o => o.required).map(o => o.key));
  let segment: string[] = [];
  pkg.units.forEach((unit, index) => {
    const owners = unit.objectiveKeys.filter(key => required.has(key));
    ensure("unit_gate", unit.key, owners);
    segment.push(...owners);
    if (index % 3 === 2 || (index === pkg.units.length - 1 && index % 3 === 1)) {
      ensure("checkpoint", unit.key, segment);
      segment = [];
    }
  });
  ensure("final"); ensure("retention7"); ensure("retention30");
  return next;
}
function toggle(keys: string[], key: string, checked: boolean) { return checked ? [...new Set([...keys, key])] : keys.filter(item => item !== key); }

export function AssessmentEditorV2({ draft, disabled, onChange, issues = [], selectedKey, onSelect }: FormPropsV2 & {
  selectedKey: string | null; onSelect: (key: string | null) => void;
}) {
  const pkg = draft.package;
  const menuSelection = useRef(false);
  const [prepared, setPrepared] = useState<RoutePackage | null>(null);
  const [creating, setCreating] = useState(false);
  const [editingQuestion, setEditingQuestion] = useState("");
  const surface = useRef<HTMLDivElement>(null);
  const pendingFocus = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (pendingFocus.current) {
      const path = pendingFocus.current;
      pendingFocus.current = null;
      requestAnimationFrame(() => focusFieldIssueV2(surface.current, path));
    }
  });
  function update(next: RoutePackage) { if (!disabled) onChange({ ...draft, package: next }); }
  function select(key: string | null) {
    setEditingQuestion("");
    onSelect(key);
  }
  function add(kind: Assessment["kind"]) {
    const next = addAssessmentV2(pkg, kind);
    if (next === pkg) return;
    pendingFocus.current = `package.assessments.${pkg.assessments.length}.objectiveKeys`;
    select(next.assessments.at(-1)!.key);
    update(next);
  }
  const coverage = validateRoutePackage(pkg).issues.filter(issue => ["OBJECTIVE_COVERAGE", "BANK_TOO_SMALL", "RESERVE_LEAK", "CRITICAL_GATE_MISSING"].includes(issue.code));
  const stages = [
    { title: "Inicio", items: pkg.assessments.filter(a => a.kind === "diagnostic") },
    { title: "Por unidad", items: pkg.assessments.filter(a => a.kind === "unit_gate" || a.kind === "checkpoint")
      .sort((a, b) => pkg.units.findIndex(u => u.key === a.afterUnitKey) - pkg.units.findIndex(u => u.key === b.afterUnitKey)) },
    { title: "Cierre", items: pkg.assessments.filter(a => a.kind === "final") },
    { title: "Retención", items: pkg.assessments.filter(a => isDeferred(a.kind)).sort((a, b) => a.kind === b.kind ? 0 : a.kind === "retention7" ? -1 : 1) },
  ];
  const plan = selectedKey === null;
  const current = plan ? undefined : pkg.assessments.find(a => a.key === selectedKey) ?? stages.find(stage => stage.items.length)?.items[0];
  const prepare = <button className={styles.secondaryButton} type="button" disabled={disabled || prepared === pkg || !pkg.objectives.length} onClick={() => {
    const next = prepareAssessments(pkg);
    if (next.assessments.length !== pkg.assessments.length || next.reviewPlan.objectiveKeys.length !== pkg.reviewPlan.objectiveKeys.length) {
      update(next);
      if (!current) select(next.assessments[0]?.key ?? "");
    }
    else setPrepared(pkg);
  }}><MagicWand size={16} aria-hidden /> {prepared === pkg ? "Plan preparado" : "Preparar pendientes"}</button>;

  function objectives(item?: Assessment) {
    const selected = (item ?? pkg.reviewPlan).objectiveKeys;
    const path = item ? `package.assessments.${pkg.assessments.indexOf(item)}.objectiveKeys` : "package.reviewPlan.objectiveKeys";
    return <div className={local.objectiveSelection} role="group" aria-label={item ? "Objetivos evaluados" : "Objetivos para repasar"}
      tabIndex={-1} data-field-path={path}>
      {pkg.units.map(unit => {
        const entries = pkg.objectives.filter(o => o.unitKey === unit.key);
        return entries.length > 0 && <div key={unit.key}>
          <h4>{unit.title || "Unidad sin título"}</h4>
          {entries.map(objective => <label key={objective.key} className={local.checkOption}>
            <input type="checkbox" checked={selected.includes(objective.key)} onChange={event => {
              const objectiveKeys = toggle(selected, objective.key, event.target.checked);
              if (!item) update({ ...pkg, reviewPlan: { objectiveKeys } });
              else patch(item, { objectiveKeys, candidateActivityKeys: item.candidateActivityKeys.filter(key =>
                objectiveKeys.includes(pkg.activities.find(activity => activity.key === key)?.objectiveKey ?? "")) });
            }} />{objective.title || "Objetivo sin título"}
          </label>)}
        </div>;
      })}
      {!pkg.objectives.length && <p className={styles.fieldHint}>Añade objetivos en Unidades.</p>}
    </div>;
  }
  function patch(item: Assessment, values: Partial<Assessment>) {
    update({ ...pkg, assessments: pkg.assessments.map(entry => entry === item ? { ...item, ...values } : entry) });
  }
  function renderAssessment(item: Assessment) {
    const path = `package.assessments.${pkg.assessments.indexOf(item)}`;
    const candidates = assessmentCandidatesV2(pkg, item);
    const unavailable = item.candidateActivityKeys.filter(key => !candidates.some(activity => activity.key === key));
    const diagnostic = item.kind === "diagnostic";
    return <>
      <div className={local.assessmentHeading}>
        <h2>{assessmentLabelsV2[item.kind]}</h2>
        <button className={styles.dangerButton} type="button" aria-label="Eliminar evaluación" title="Eliminar evaluación" disabled={disabled}
          onClick={() => { update({ ...pkg, assessments: pkg.assessments.filter(entry => entry !== item) }); select(""); }}>
          <Trash size={17} aria-hidden />
        </button>
      </div>
      <fieldset className={styles.fieldset} disabled={disabled}>
        <legend className={local.visuallyHidden}>Configurar {assessmentLabelsV2[item.kind]}</legend>
        <div className={local.assessmentColumns}>
          <section className={styles.card}>
            <div className={local.assessmentHeading}>
              <h3>Preguntas <span>{item.candidateActivityKeys.length}</span></h3>
              <button className={styles.primaryAction} type="button" disabled={!item.objectiveKeys.length || pkg.activities.length >= 2000}
                onClick={() => setCreating(true)}><Plus size={16} aria-hidden /> Crear pregunta</button>
            </div>
            <div role="group" aria-label="Banco de preguntas" data-field-path={`${path}.candidateActivityKeys`} tabIndex={-1}>
              {!candidates.length ? <div className={local.bankEmpty}>
                <Exam size={36} weight="light" aria-hidden />
                <p>{item.objectiveKeys.length ? "Aún no hay preguntas para estos objetivos." : "Selecciona un objetivo para añadir preguntas."}</p>
                {!!item.objectiveKeys.length && <span>{isReserved(item.kind) ? "Crea preguntas exclusivas para esta evaluación." : "También puedes usar actividades de práctica compatibles."}</span>}
              </div> : candidates.map(activity => {
                const activityPath = `package.activities.${pkg.activities.indexOf(activity)}`;
                const editing = editingQuestion === activity.key;
                return <div className={local.bankQuestion} key={activity.key}>
                  <div className={local.questionRow}>
                    <label className={local.checkOption}>
                      <input type="checkbox" checked={item.candidateActivityKeys.includes(activity.key)} onChange={event =>
                        patch(item, { candidateActivityKeys: toggle(item.candidateActivityKeys, activity.key, event.target.checked) })} />
                      <span><strong>{activity.prompt || "Pregunta por redactar"}</strong>
                        <small>{activityTypesV2[activity.kind]} · {pkg.objectives.find(objective => objective.key === activity.objectiveKey)?.title}</small>
                      </span>
                    </label>
                    <button className={styles.textButton} type="button" aria-expanded={editing} onClick={() => setEditingQuestion(editing ? "" : activity.key)}>
                      {editing ? <CaretDown size={15} /> : <PencilSimple size={15} />}{editing ? "Cerrar" : "Editar"}
                    </button>
                  </div>
                  {editing && <div className={local.disclosureBody}><ActivityContentV2 activity={activity} pkg={pkg} path={activityPath}
                    issues={issues} onChange={next => update(replaceActivityV2(pkg, next))} /></div>}
                </div>;
              })}
              {unavailable.map(key => <label className={local.checkOption} key={key}>
                <input type="checkbox" checked onChange={() => patch(item, { candidateActivityKeys: item.candidateActivityKeys.filter(entry => entry !== key) })} />
                Pregunta incompatible: {pkg.activities.find(activity => activity.key === key)?.prompt || key} · retira el vínculo
              </label>)}
            </div>
          </section>
          <section className={`${styles.card} ${local.assessmentOptions}`}>
            {item.kind === "unit_gate" || item.kind === "checkpoint" ? <FieldV2 label="Después de la unidad" path={`${path}.afterUnitKey`} issues={issues}>
              {input => <select {...input} value={item.afterUnitKey ?? ""} onChange={event => patch(item, { afterUnitKey: event.target.value || null })}>
                <option value="">Selecciona una unidad</option>
                {pkg.units.map(entry => <option key={entry.key} value={entry.key}>{entry.title || "Unidad sin título"}</option>)}
              </select>}
            </FieldV2> : null}
            <h3>Objetivos <span>{item.objectiveKeys.length}</span></h3>
            {objectives(item)}
            {diagnostic ? <p className={local.contextNote}>El diagnóstico es opcional y no afecta la aprobación.</p> :
              <FieldV2 label="Aciertos para aprobar (%)" path={`${path}.thresholdPercent`} issues={issues}>
                {input => <input {...input} type="number" min={80} max={100} step={1} value={item.thresholdPercent}
                  onChange={event => patch(item, { thresholdPercent: event.target.valueAsNumber || 0 })} />}
              </FieldV2>}
            {isDeferred(item.kind) && <p className={local.contextNote}>Se programa automáticamente tras el primer dominio. No bloquea el cierre de la ruta.</p>}
            <EditorDisclosureV2 title={diagnostic ? "Criterio del diagnóstico" : "Justificación del umbral"}>
              <FieldV2 label="Justificación" path={`${path}.thresholdRationale`} issues={issues}>
                {input => <textarea {...input} required rows={3} minLength={40} maxLength={2000} value={item.thresholdRationale}
                  onChange={event => patch(item, { thresholdRationale: event.target.value })} />}
              </FieldV2>
            </EditorDisclosureV2>
          </section>
        </div>
      </fieldset>
    </>;
  }
  return <div ref={surface} className={local.activityWorkspace}>
    <UnitNavigator title="Evaluaciones" count={pkg.assessments.length} action={
      <DropdownMenu.Root>
        <DropdownMenu.Trigger className={styles.textButton} aria-label="Añadir evaluación" data-field-path="assessment.newKind"
          disabled={disabled || pkg.assessments.length >= 200}><Plus size={16} aria-hidden /> Añadir</DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content className={ui.popup} onCloseAutoFocus={event => {
              if (menuSelection.current) event.preventDefault();
              menuSelection.current = false;
            }} align="start" sideOffset={5}>
            {(Object.keys(assessmentLabelsV2) as Assessment["kind"][]).map(kind => {
              const Icon = assessmentIcons[kind];
              return <DropdownMenu.Item key={kind} onSelect={() => { menuSelection.current = true; add(kind); }}><Icon size={17} aria-hidden />{assessmentLabelsV2[kind]}</DropdownMenu.Item>;
            })}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>}>
      {stages.map(stage => stage.items.length > 0 && <section key={stage.title} className={local.stage}>
        <h3>{stage.title}</h3>
        {stage.items.map(item => {
          const Icon = assessmentIcons[item.kind];
          const unit = pkg.units.find(entry => entry.key === item.afterUnitKey);
          return <button key={item.key} type="button" aria-current={current === item ? "true" : undefined} onClick={() => select(item.key)}>
            <Icon size={18} aria-hidden />
            <span>{item.kind === "unit_gate" && unit ? unit.title || "Unidad sin título" : assessmentLabelsV2[item.kind]}
              {item.kind === "checkpoint" && unit && <small>Tras {unit.title}</small>}
            </span>
            <small title="Preguntas seleccionadas">{item.candidateActivityKeys.length}</small>
          </button>;
        })}
      </section>)}
      <section className={local.stage}>
        <h3>Repaso</h3>
        <button type="button" aria-current={plan ? "true" : undefined} onClick={() => select(null)}>
          <Target size={18} aria-hidden />Objetivos para repasar
        </button>
      </section>
      {(plan || !!pkg.assessments.length) && <div className={local.prepare}>{prepare}
        {coverage.length > 0 && <p>{coverage.length} {coverage.length === 1 ? "pendiente" : "pendientes"} de cobertura en Publicar</p>}
      </div>}
    </UnitNavigator>
    <div key={plan ? "plan" : "assessment-" + current?.key} className={ui.contentCanvas}>
      {plan ? <section className={styles.card}>
        <h2>Objetivos para repasar</h2>
        <fieldset disabled={disabled} className={styles.fieldset}>{objectives()}</fieldset>
      </section> : current ? renderAssessment(current) : <div className={local.activityWelcome}>
        <Exam size={40} weight="light" aria-hidden />
        <h2>Prepara las evaluaciones</h2>
        <p>{pkg.objectives.length ? "Genera los controles y el plan de repaso a partir de los objetivos obligatorios o añade una evaluación individual." : "Añade objetivos en Unidades para preparar la ruta."}</p>
        {prepare}
      </div>}
    </div>
    {creating && current && <ActivityPickerV2 pkg={{ ...pkg, objectives: pkg.objectives.filter(objective => current.objectiveKeys.includes(objective.key)) }}
      disabled={disabled} open onOpenChange={setCreating} presets={questionPresets} onCreate={(preset, objectiveKey) => {
        const next = addAssessmentQuestionV2(pkg, current.key, preset, objectiveKey);
        if (next === pkg) return;
        setEditingQuestion(next.activities[pkg.activities.length]!.key);
        pendingFocus.current = `package.activities.${pkg.activities.length}.prompt`;
        update(next);
        setCreating(false);
      }} />}
  </div>;
}
