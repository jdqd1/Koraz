"use client";

import ui from "./studio.module.css";
import { makeSlug } from "../editor-model";
import { FieldV2, normalizeFieldPathV2, type FormPropsV2 } from "./sources-fields";
import { SourcesV2, useSourceCatalogV2 } from "./sources";
import type { RoutePackage } from "@cediah/contracts";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";

const disciplines: Record<RoutePackage["route"]["discipline"], string> = { anatomy: "Anatomía", histology: "Histología", embryology: "Embriología", physiology: "Fisiología", biochemistry: "Bioquímica", pharmacology: "Farmacología", pathology: "Patología", clinical: "Clínica", general: "General" };
export function RouteTitleV2({ draft, disabled, onChange, issues, preserveSlug }: FormPropsV2 & { preserveSlug: boolean }) {
  const { route } = draft.package;
  const label = route.title || (preserveSlug ? "Editar ruta" : "Nueva ruta");
  return <h1 aria-label={label}>
    <input aria-label="Título de la ruta" data-field-path="package.route.title" title={label} required maxLength={200}
      aria-invalid={issues?.some(issue => normalizeFieldPathV2(issue.path) === "package.route.title")}
      readOnly={disabled} placeholder={label} value={route.title}
      onFocus={event => event.currentTarget.select()}
      onKeyDown={event => { if (event.key === "Enter") event.currentTarget.blur(); }}
      onChange={event => {
      const title = event.target.value;
      const slug = preserveSlug ? route.slug : makeSlug(title, draft.package.packageKey.slice(-8));
      const summary = !route.summary || route.summary === route.title ? title : route.summary;
      const units = draft.package.units.map(unit => unit.title === route.title && !preserveSlug ? { ...unit, title: title || "Recorrido" } : unit);
      onChange({ ...draft, package: { ...draft.package, units, route: { ...route, title, summary, slug } } });
    }} />
  </h1>;
}

export function RouteBasicsV2(props: FormPropsV2) {
  const { draft, disabled, onChange, issues } = props;
  const catalog = useSourceCatalogV2();
  const route = draft.package.route;
  const pkg = draft.package;
  const used = new Set([...pkg.activities, ...pkg.objectives].flatMap(item => item.conceptIds ?? []));
  const unused = pkg.concepts?.filter(item => !used.has(item.id)) ?? [];
  const source = pkg.sources.length === 1 ? pkg.sources[0] : undefined;
  function applySource(key: string) {
    onChange({ ...draft, package: { ...pkg,
      objectives: pkg.objectives.map(item => item.sourceKeys.length ? item : { ...item, sourceKeys: [key] }),
      activities: pkg.activities.map(item => ({ ...item, sourceKeys: item.sourceKeys.length ? item.sourceKeys : [key],
        feedback: item.feedback.sourceKeys.length ? item.feedback : { ...item.feedback, sourceKeys: [key] } })),
    } });
  }
  function patch(values: Partial<typeof route>) { onChange({ ...draft, package: { ...draft.package, route: { ...route, ...values } } }); }
  return <div className={local.basicsLayout}>
    <section className={styles.card}>
      <h2>Detalles de la ruta</h2>
      <fieldset disabled={disabled} className={styles.fieldset}><div className={local.stack}>
    <FieldV2 label="Tema del catálogo" path="bindings.topicContentId" issues={issues}>{(input) => <select {...input} value={draft.bindings.topicContentId} onChange={(event) => { const topic = catalog.catalog.topics.find((item) => item.id === event.target.value); if (topic) onChange({ ...draft, bindings: { ...draft.bindings, topicContentId: topic.id }, package: { ...draft.package, route: { ...route, topicLabel: topic.title } } }); }}>{!catalog.catalog.topics.some((topic) => topic.id === draft.bindings.topicContentId) ? <option value={draft.bindings.topicContentId}>{draft.bindings.topicContentId ? `Tema vinculado · ${route.topicLabel}` : "Selecciona un tema"}</option> : null}{catalog.catalog.topics.map((topic) => <option value={topic.id} key={topic.id}>{topic.title}</option>)}</select>}</FieldV2>
    <FieldV2 label="Disciplina" path="package.route.discipline" issues={issues}>{(input) => <select {...input} value={route.discipline} onChange={(event) => patch({ discipline: event.target.value as typeof route.discipline })}>{Object.entries(disciplines).map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select>}</FieldV2>
    <FieldV2 label="Descripción" path="package.route.summary" issues={issues}>{(input) => <textarea {...input} maxLength={2000} placeholder="¿Qué aprenderá el estudiante en esta ruta?" required rows={5} value={route.summary} onChange={(event) => patch({ summary: event.target.value })} />}</FieldV2>
      </div></fieldset>
      {catalog.error && <p role="alert">{catalog.error} <button className={styles.textButton} type="button" onClick={catalog.retry}>Reintentar</button></p>}
    {unused.length > 0 && <details className={ui.more}><summary>Conceptos sin asignar · {unused.length}</summary>
      <div className={local.disclosureBody}>{unused.map(item => <div key={item.id} className={ui.wrap}>{item.title} <button type="button" disabled={disabled}
        onClick={() => onChange({ ...draft, package: { ...pkg, concepts: pkg.concepts?.filter(c => c.id !== item.id) } })}>Eliminar</button></div>)}</div>
    </details>}
    </section>
    <div className={styles.card}>
    {source && (pkg.activities.some(a => !a.sourceKeys.length || !a.feedback.sourceKeys.length) || pkg.objectives.some(o => !o.sourceKeys.length)) &&
      <button type="button" className={styles.textButton} disabled={disabled} onClick={() => applySource(source.key)}>Usar «{source.title || "Fuente 1"}» donde falte una referencia</button>}
    <SourcesV2 {...props} {...catalog} />
    </div>
  </div>;
}
