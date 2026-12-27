"use client";

import { useLayoutEffect, useRef, useState } from "react";
import { type RoutePackage, validateRoutePackage } from "@cediah/contracts";
import { AlertDialog, DropdownMenu } from "radix-ui";
import { UnitNavigator } from "./unit-navigator";
import ui from "./studio.module.css";
import { Plus, Exam, Clock, Trash, Target, FlagCheckered, Stack, ListChecks, ClipboardText, MagicWand, PencilSimple, ArrowLeft, MagnifyingGlass } from "@phosphor-icons/react";
import { nextLocalKeyV2 } from "./editor-model";
import { FieldV2, focusFieldIssueV2, type FormPropsV2 } from "./sources-fields";
import { ActivityDetailV2 } from "./activity-content";
import { ActivityPickerV2, activityIconsV2 } from "./activity-picker";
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
const normalize = (value: string) => value.trim().toLowerCase().normalize("NFD").replace(/\p{M}/gu, "");

export function AssessmentEditorV2({ draft, disabled, onChange, issues = [], selectedKey, onSelect }: FormPropsV2 & {
  selectedKey: string | null; onSelect: (key: string | null) => void;
}) {
  const pkg = draft.package;
  const menuSelection = useRef(false);
  const [prepared, setPrepared] = useState<RoutePackage | null>(null);
  const [creating, setCreating] = useState<string | null>(null);
  const [mode, setMode] = useState<"edit" | "preview">("edit");
  const [search, setSearch] = useState("");
  const [questionSearch, setQuestionSearch] = useState("");
  const [removal, setRemoval] = useState<"assessment" | { objective: RoutePackage["objectives"][number]; count: number } | null>(null);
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
    setSearch("");
    setQuestionSearch("");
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
  useLayoutEffect(() => {
    const active = surface.current?.querySelector<HTMLElement>('[aria-current="true"]');
    const list = active?.parentElement?.parentElement;
    if (!active || !list) return;
    const observer = new ResizeObserver(() => {
      const { left, top } = list.getBoundingClientRect();
      const rect = active.getBoundingClientRect();
      if (list.scrollWidth > list.clientWidth) list.scrollLeft += rect.left - left - 8;
      else if (rect.top < top || rect.bottom > top + list.clientHeight) list.scrollTop += rect.top - top - 40;
    });
    observer.observe(list);
    return () => observer.disconnect();
  }, [current?.key, plan]);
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
    const questionKeys = new Set(item?.candidateActivityKeys);
    const counts = new Map<string, number>();
    for (const activity of pkg.activities) {
      if (questionKeys.has(activity.key)) counts.set(activity.objectiveKey, (counts.get(activity.objectiveKey) ?? 0) + 1);
    }
    const filter = pkg.objectives.length > 4 ? normalize(search) : "";
    const groups = pkg.units.map(unit => ({
      unit,
      entries: pkg.objectives.filter(o => o.unitKey === unit.key && normalize(unit.title + " " + o.title).includes(filter)),
    })).filter(group => group.entries.length);
    return <div className={local.objectiveSelection} role="group" aria-label={item ? "Objetivos evaluados" : "Objetivos para repasar"}
      tabIndex={-1} data-field-path={path}>
      <div className={local.assessmentHeading}>
        {item ? <h3><Target size={19} aria-hidden />Objetivos</h3> : <h2>Objetivos para repasar</h2>}
        <span>{selected.length} de {pkg.objectives.length}</span>
      </div>
      {pkg.objectives.length > 4 && <label className={ui.search}>
        <MagnifyingGlass size={17} aria-hidden />
        <input type="search" aria-label="Buscar unidad u objetivo" placeholder="Buscar unidad u objetivo" value={search} onChange={event => setSearch(event.target.value)} />
      </label>}
      {groups.map(({ unit, entries }) => {
        const all = entries.every(o => selected.includes(o.key));
        return <section key={unit.key}>
          <div className={local.unitTitle}>
            <h4>{unit.title || "Unidad sin título"}</h4>
            {!item && entries.length > 1 && !filter && <button type="button" className={styles.textButton} onClick={() => {
              const objectiveKeys = all ? selected.filter(key => !entries.some(o => o.key === key)) : [...new Set([...selected, ...entries.map(o => o.key)])];
              update({ ...pkg, reviewPlan: { objectiveKeys } });
            }}>{all ? "Quitar todos" : "Seleccionar todos"}</button>}
          </div>
          {entries.map(objective => {
            const checked = selected.includes(objective.key);
            const count = counts.get(objective.key) ?? 0;
            const title = objective.title || "Objetivo sin título";
            return <div className={local.objectiveRow} key={objective.key} data-selected={checked}>
              <label className={local.checkOption}>
                <input type="checkbox" checked={checked} aria-label={title} onChange={event => {
                  const objectiveKeys = toggle(selected, objective.key, event.target.checked);
                  if (!item) update({ ...pkg, reviewPlan: { objectiveKeys } });
                  else if (checked && count) setRemoval({ objective, count });
                  else patch(item, { objectiveKeys });
                }} />
                <span>{title}
                  {item && checked && <small>{count ? count === 1 ? "1 pregunta" : `${count} preguntas` : "Sin preguntas"}</small>}
                </span>
              </label>
              {item && checked && <button type="button" className={styles.textButton} disabled={pkg.activities.length >= 2000}
                aria-label={`Crear pregunta para ${title}`} title="Crear pregunta para este objetivo" onClick={() => setCreating(objective.key)}>
                <Plus size={17} aria-hidden />
              </button>}
            </div>;
          })}
        </section>;
      })}
      {!groups.length && <p className={styles.fieldHint}>{filter ? "No hay coincidencias." : "Añade objetivos en Unidades."}</p>}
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
    const owner = new Map(pkg.objectives.map(o => [o.key, o.title]));
    const filter = candidates.length > 5 ? normalize(questionSearch) : "";
    const matches = (activity: RoutePackage["activities"][number]) => !filter || normalize([activity.prompt, activityTypesV2[activity.kind], owner.get(activity.objectiveKey)].join(" ")).includes(filter);
    const question = candidates.find(activity => activity.key === editingQuestion);
    if (question) {
      const index = pkg.activities.indexOf(question);
      return <ActivityDetailV2 key={question.key} disabled={disabled} mode={mode} setMode={setMode}
        fields={{ activity: question, pkg, path: `package.activities.${index}`, issues, onChange: next => update(replaceActivityV2(pkg, next)) }}
        back={<button className={styles.textButton} type="button" onClick={() => {
          if (!matches(question)) setQuestionSearch("");
          pendingFocus.current = `question.${index}`;
          setEditingQuestion("");
        }}><ArrowLeft size={17} aria-hidden /> Preguntas</button>} />;
    }
    const Icon = assessmentIcons[item.kind];
    const selected = new Set(item.candidateActivityKeys);
    const results = candidates.filter(matches);
    return <div className={local.assessmentColumns} key={item.key}>
      <div className={ui.contentCanvas}>
        <div className={local.assessmentHeading}>
          <h2><Icon size={22} aria-hidden />{assessmentLabelsV2[item.kind]}</h2>
          <button className={styles.primaryAction} type="button" disabled={disabled || !item.objectiveKeys.length || pkg.activities.length >= 2000}
            onClick={() => setCreating("")}><Plus size={16} aria-hidden /> Crear pregunta</button>
          <button className={styles.textButton} data-show-objectives type="button" onClick={() => {
            const group = surface.current?.querySelector<HTMLElement>(`[data-field-path="${path}.objectiveKeys"]`);
            group?.scrollIntoView({ block: "start" });
            group?.focus({ preventScroll: true });
          }}>
            <Target size={16} aria-hidden />Objetivos ({item.objectiveKeys.length})
          </button>
        </div>
        <section className={local.questionBank}>
          <div className={local.assessmentHeading}>
            <h3>Preguntas</h3>
            <span>Incluidas {selected.size} de {candidates.length + unavailable.length}</span>
          </div>
          {candidates.length > 5 && <label className={ui.search}>
            <MagnifyingGlass size={17} aria-hidden />
            <input type="search" aria-label="Buscar preguntas" placeholder="Buscar preguntas" value={questionSearch} onChange={event => setQuestionSearch(event.target.value)} />
          </label>}
          <div role="group" aria-label="Banco de preguntas" data-field-path={`${path}.candidateActivityKeys`} tabIndex={-1}>
          {!candidates.length ? <div className={local.bankEmpty}>
            <Exam size={36} weight="light" aria-hidden />
            <p>{item.objectiveKeys.length ? "Aún no hay preguntas para estos objetivos." : "Selecciona un objetivo para añadir preguntas."}</p>
            {!!item.objectiveKeys.length && <span>{isReserved(item.kind) ? "Crea preguntas exclusivas para esta evaluación." : "También puedes usar actividades de práctica compatibles."}</span>}
            </div> : !results.length ? <p className={local.bankEmpty}>No hay coincidencias.</p> : results.map(activity => {
              const TypeIcon = activityIconsV2[activity.kind];
              const index = pkg.activities.indexOf(activity);
              const title = activity.prompt || "Pregunta por redactar";
              return <div className={local.questionRow} key={activity.key}>
                <label className={local.checkOption} title="Incluir en la evaluación">
                  <input type="checkbox" disabled={disabled} aria-label={`Incluir ${title}`} checked={selected.has(activity.key)} onChange={event =>
                    patch(item, { candidateActivityKeys: toggle(item.candidateActivityKeys, activity.key, event.target.checked) })} />
                </label>
                <button type="button" data-field-path={`question.${index}`} onClick={() => {
                  pendingFocus.current = `package.activities.${index}.prompt`;
                  setMode("edit");
                  setEditingQuestion(activity.key);
                }}>
                  <span><strong>{title}</strong>
                    <small><TypeIcon data-kind={activity.kind} size={16} aria-hidden />{activityTypesV2[activity.kind]} · {owner.get(activity.objectiveKey)}</small>
                  </span>
                  <PencilSimple size={17} aria-hidden /><span className={local.desktopLabel}>Editar</span>
                </button>
              </div>;
            })}
          {unavailable.map(key => <label className={local.checkOption} key={key}>
            <input type="checkbox" disabled={disabled} checked onChange={() => patch(item, { candidateActivityKeys: item.candidateActivityKeys.filter(entry => entry !== key) })} />
            Pregunta incompatible: {pkg.activities.find(activity => activity.key === key)?.prompt || key} · retira el vínculo
          </label>)}
        </div>
        </section>
      </div>
      <aside className={local.assessmentOptions} aria-label="Configuración de la evaluación">
        <fieldset className={styles.fieldset} disabled={disabled}>
          {item.kind === "unit_gate" || item.kind === "checkpoint" ? <FieldV2 label="Después de la unidad" path={`${path}.afterUnitKey`} issues={issues}>
            {input => <select {...input} value={item.afterUnitKey ?? ""} onChange={event => patch(item, { afterUnitKey: event.target.value || null })}>
              <option value="">Selecciona una unidad</option>
              {pkg.units.map(entry => <option key={entry.key} value={entry.key}>{entry.title || "Unidad sin título"}</option>)}
            </select>}
          </FieldV2> : null}
          {objectives(item)}
          <div className={local.criteria}>
            {diagnostic ? <p className={local.contextNote}>El diagnóstico es opcional y no afecta la aprobación.</p> :
              <FieldV2 label="Aciertos para aprobar (%)" path={`${path}.thresholdPercent`} issues={issues}>
                {input => <div className={local.threshold}>
                  <input type="range" aria-label="Ajustar porcentaje de aciertos" min={80} max={100} value={item.thresholdPercent}
                    onChange={event => patch(item, { thresholdPercent: event.target.valueAsNumber })} />
                  <input {...input} type="number" min={80} max={100} step={1} value={item.thresholdPercent || ""}
                    onChange={event => patch(item, { thresholdPercent: event.target.valueAsNumber || 0 })} />
                </div>}
              </FieldV2>}
            {isDeferred(item.kind) && <p className={local.contextNote}>Se programa automáticamente tras el primer dominio. No bloquea el cierre de la ruta.</p>}
            <EditorDisclosureV2 title={diagnostic ? "Criterio del diagnóstico" : "Justificación del umbral"}>
              <FieldV2 label="Justificación" path={`${path}.thresholdRationale`} issues={issues}>
                {input => <textarea {...input} required rows={3} minLength={40} maxLength={2000} value={item.thresholdRationale}
                  onChange={event => patch(item, { thresholdRationale: event.target.value })} />}
              </FieldV2>
            </EditorDisclosureV2>
          </div>
          <div className={local.inspectorDelete}><button className={styles.dangerButton} type="button" onClick={() => setRemoval("assessment")}>
            <Trash size={16} aria-hidden />Eliminar evaluación
          </button></div>
        </fieldset>
      </aside>
      <AlertDialog.Root open={!!removal} onOpenChange={open => { if (!open) setRemoval(null); }}>
        <AlertDialog.Portal>
          <AlertDialog.Overlay className={`${styles.dialogOverlay} ${local.dialogOverlay}`} />
          <AlertDialog.Content className={`${styles.dialog} ${local.dialog}`} data-editor-surface>
            <AlertDialog.Title className={styles.dialogTitle}>{removal === "assessment" ? "Eliminar evaluación" : "Quitar objetivo"}</AlertDialog.Title>
            <AlertDialog.Description className={styles.dialogDescription}>
              {removal === "assessment" ? `Se eliminará «${assessmentLabelsV2[item.kind]}» del borrador.` :
                removal && `Si quitas «${removal.objective.title}», se retirarán de la evaluación las preguntas vinculadas (${removal.count}).`} Las preguntas se conservarán en Actividades.
            </AlertDialog.Description>
            <div className={styles.dialogActions}>
              <AlertDialog.Cancel className={styles.secondaryButton}>Cancelar</AlertDialog.Cancel>
              <AlertDialog.Action className={styles.dangerButton} disabled={disabled} onClick={() => {
                if (removal === "assessment") {
                  update({ ...pkg, assessments: pkg.assessments.filter(entry => entry !== item) });
                  select("");
                  pendingFocus.current = "assessment.newKind";
                } else if (removal) {
                  const keys = new Set(pkg.activities.filter(a => a.objectiveKey === removal.objective.key).map(a => a.key));
                  patch(item, { objectiveKeys: item.objectiveKeys.filter(key => key !== removal.objective.key),
                    candidateActivityKeys: item.candidateActivityKeys.filter(key => !keys.has(key)) });
                }
              }}>{removal === "assessment" ? "Eliminar" : "Quitar objetivo"}</AlertDialog.Action>
            </div>
          </AlertDialog.Content>
        </AlertDialog.Portal>
      </AlertDialog.Root>
    </div>;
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
          <Target size={18} aria-hidden />Objetivos para repasar<small>{pkg.reviewPlan.objectiveKeys.length}</small>
        </button>
      </section>
      {(plan || !!pkg.assessments.length) && <div className={local.prepare}>{prepare}
        {coverage.length > 0 && <p>{coverage.length} {coverage.length === 1 ? "pendiente" : "pendientes"} de cobertura en Publicar</p>}
      </div>}
    </UnitNavigator>
    {plan ? <div className={ui.contentCanvas}>
      <fieldset disabled={disabled} className={`${styles.fieldset} ${local.reviewPlan}`}>{objectives()}</fieldset>
    </div> : current ? renderAssessment(current) : <div className={local.activityWelcome}>
        <Exam size={40} weight="light" aria-hidden />
        <h2>Prepara las evaluaciones</h2>
        <p>{pkg.objectives.length ? "Genera los controles y el plan de repaso a partir de los objetivos obligatorios o añade una evaluación individual." : "Añade objetivos en Unidades para preparar la ruta."}</p>
        {prepare}
    </div>}
    {creating !== null && current && <ActivityPickerV2 defaultObjective={creating} pkg={{ ...pkg, objectives: pkg.objectives.filter(objective => current.objectiveKeys.includes(objective.key)) }}
      disabled={disabled} open onOpenChange={open => { if (!open) setCreating(null); }} presets={questionPresets} onCreate={(preset, objectiveKey) => {
        const next = addAssessmentQuestionV2(pkg, current.key, preset, objectiveKey);
        if (next === pkg) return;
        setMode("edit");
        setQuestionSearch("");
        setEditingQuestion(next.activities[pkg.activities.length]!.key);
        pendingFocus.current = `package.activities.${pkg.activities.length}.prompt`;
        update(next);
        setCreating(null);
      }} />}
  </div>;
}
