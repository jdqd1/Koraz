"use client";

import { ArrowDown, ArrowUp } from "@phosphor-icons/react";
import { LearningDirectorySchema, type LearningDirectory } from "@cediah/contracts";
import { useEffect, useState, type Ref } from "react";
import styles from "./directory.module.css";

const endpoint = "/api/editor/learning-directory";
type Topic = { id: string; title: string };
type Change = "Crear unidad" | "Editar unidad" | "Eliminar unidad" | "Mover tema" | "Crear materia" | "Crear tema" | "Editar materia" | "Editar tema" | "Eliminar materia" | "Eliminar tema";
type Selection = { subject: string; topic: string };
type Props = {
  pathId?: string; chosenSubject?: string; value?: string; fallback?: Topic[]; title?: string; onSelect?: (topic: Topic, subject: string) => void;
  paths?: Topic[]; selectId?: string; selectRef?: Ref<HTMLSelectElement>; invalid?: boolean; description?: string;
};

async function loadDirectory(url: string, signal?: AbortSignal) {
  const response = await fetch(url, { cache: "no-store", signal });
  if (!response.ok) throw new Error();
  return LearningDirectorySchema.parse(await response.json());
}

export function Directory({ pathId, chosenSubject, value, fallback = [], title, onSelect, paths, selectId, selectRef, invalid, description }: Props) {
  const [data, setData] = useState<LearningDirectory>();
  const [local, setLocal] = useState<Selection>();
  const [form, setForm] = useState<Change>();
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [filterUnit, setUnit] = useState("");
  const [destination, setDestination] = useState("");
  const [moving, setMoving] = useState("");
  const [reload, setReload] = useState(0);
  const url = paths ? endpoint : endpoint + "?pathId=" + (pathId ?? "new");
  useEffect(() => {
    const controller = new AbortController();
    loadDirectory(url, controller.signal).then(setData).catch(() => {
      if (!controller.signal.aborted) setError("No se pudo cargar la organización del catálogo.");
    });
    return () => controller.abort();
  }, [reload, url]);

  const subjects = data?.subjects ?? [];
  const placement = !chosenSubject && pathId ? data?.paths.find(path => path.id === pathId)?.location : undefined;
  const linkedSubject = data?.topics.find(item => item.id === value)?.subjectId;
  const subject = paths || !value ? local?.subject ?? "" : chosenSubject ?? placement?.subjectId ?? linkedSubject ?? "";
  const topic = paths ? local?.topic ?? "" : value || (local ? "" : placement?.topicId ?? "");
  const units = data?.units?.filter(u => u.subjectId === subject) ?? [];
  const unitFor = (subjectId: string | null, topicId: string) =>
    data?.topics.find(t => t.subjectId === subjectId && t.id === topicId)?.unitId ?? "";
  const unit = topic && subject ? unitFor(subject, topic) || "none" : filterUnit;
  const selected = units.find(u => u.id === unit);
  const topics = data ? data.topics.filter(item => !subject || (item.subjectId === subject &&
    (!unit || (item.unitId ?? "none") === unit))) : fallback;
  const subjectName = subjects.find(item => item.id === subject)?.name;
  const topicName = topics.find(item => item.id === topic)?.title;
  const titles = new Map(paths?.map(path => [path.id, path.title]));
  const siblings = data?.paths.filter(p => p.location.subjectId === subject && p.location.topicId === topic) ?? [];
  function choose(next: Selection) {
    setForm(undefined);
    setError("");
    setMoving("");
    setLocal(next);
    const item = data?.topics.find(t => t.id === next.topic) ?? fallback.find(t => t.id === next.topic);
    if (item) onSelect?.(item, next.subject);
    else if (onSelect && value) onSelect({ id: "", title: "" }, next.subject);
  }
  async function save(body: object, target = endpoint, method = "POST") {
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      const response = await fetch(target, { method, headers: { "Content-Type": "application/json" },
        body: method === "DELETE" ? undefined : JSON.stringify(body) });
      if (!response.ok) {
        setError(response.status === 409 ? "El nombre ya existe, el elemento sigue en uso o el catálogo cambió. Revisa la selección." :
          "No se guardó el cambio. Comprueba tus permisos e inténtalo de nuevo.");
        return;
      }
      const result = await response.json();
      setForm(undefined);
      setMoving("");
      const updated = await loadDirectory(url);
      setData(updated);
      if (form === "Crear unidad") {
        setUnit(result.id);
        choose({subject, topic: ""});
        return;
      }
      if (form === "Eliminar unidad" || form?.endsWith("materia") || form === "Mover tema") setUnit("");
      const next = form === "Mover tema" ? { subject: name, topic }
        : form === "Crear materia" ? { subject: result.subject.id, topic: "" }
        : form === "Eliminar materia" ? { subject: "", topic: "" }
        : form === "Crear tema" ? { subject, topic: result.id }
        : form === "Eliminar tema" ? { subject, topic: "" } : null;
      if (next) {
        setLocal(next);
        if (onSelect) onSelect({ id: next.topic, title: next.topic ? name.trim() : "" }, next.subject);
      }
    } catch { setError("No se pudo confirmar el cambio. Actualiza el catálogo antes de repetirlo."); }
    finally { setBusy(false); }
  }
  function submit() {
    if (!form) return;
    if (form === "Crear unidad") return save({ action: "createUnit", subjectId: subject, name });
    if (form === "Editar unidad") return save({ action: "renameUnit", unitId: unit, name });
    if (form === "Eliminar unidad") return save({ action: "removeUnit", unitId: unit });
    if (form === "Mover tema") return save({ action: "relocate", topicId: topic, subjectId: subject || null, destination: name, unitId: destination || undefined });
    if (form.endsWith("materia")) return save({ name }, "/api/editor/subjects" + (form === "Crear materia" ? "" : "/" + subject),
      form === "Crear materia" ? "POST" : form === "Editar materia" ? "PATCH" : "DELETE");
    return save(form === "Crear tema" ? { action: "create", name, subjectId: subject, unitId: selected?.id }
      : form === "Editar tema" ? { action: "rename", topicId: topic, name } : { action: "remove", topicId: topic });
  }
  function action(label: Change, initial = "") {
    return <button type="button" onClick={() => { setError(""); setMoving(""); setDestination(""); setName(initial); setForm(label); }}>{label}</button>;
  }
  function arrows(level: string, items: { id: string }[], id: string, label: string) {
    const index = items.findIndex(item => item.id === id);
    if (items.length < 2 || index < 0) return null;
    return <span className={styles.order}>{[-1, 1].map(delta => {
      const to = index + delta;
      const Icon = delta < 0 ? ArrowUp : ArrowDown;
      return <button key={delta} type="button" disabled={!items[to]} aria-label={(delta < 0 ? "Subir " : "Bajar ") + label}
        onClick={() => {
          const ids = items.map(item => item.id);
          ids.splice(index, 1);
          ids.splice(to, 0, id);
          void save({ action: "order", level, ids, unitId: level === "topics" && unit ? selected?.id ?? null : undefined, subjectId: subject || undefined, topicId: topic || undefined });
        }}><Icon size={18} aria-hidden /></button>;
    })}</span>;
  }
  const deleting = form?.startsWith("Eliminar");
  const manage = data?.manage && !form;
  return <fieldset className={styles.directory} aria-label="Organización del catálogo" data-manager={!!paths} disabled={busy}>
    <div className={styles.fields}>
      <div><label>Materia<select aria-label="Materia" value={subject} onChange={e => { setUnit(""); choose({ subject: e.target.value, topic: "" }); }}>
        <option value="">{paths ? "Todas las materias" : "Selecciona una materia"}</option>
        {subjects.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select></label>
      {manage && <div className={styles.actions}>{action("Crear materia")}
        {paths && subject && <><details><summary>Gestionar materia</summary>
          {action("Editar materia", subjectName)}{action("Eliminar materia")}</details>{arrows("subjects", subjects, subject, "materia")}</>}
      </div>}</div>
      <div><label>Unidad<select aria-label="Unidad del catálogo" disabled={!subject} value={unit}
        onChange={e => { setUnit(e.target.value); choose({ subject, topic: "" }); }}>
        <option value="">Todas las unidades</option>
        {units.map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
        <option value="none">Sin unidad</option>
      </select></label>
      {manage && subject && <div className={styles.actions}>{action("Crear unidad")}
        {paths && selected && <details><summary>Gestionar unidad</summary>
          {action("Editar unidad", selected.name)}{action("Eliminar unidad", selected.name)}</details>}
      </div>}</div>
      <div><label>{paths ? "Tema" : "Tema del catálogo"}<select aria-label={paths ? "Tema" : "Tema del catálogo"} ref={selectRef} id={selectId} data-field-path="bindings.topicContentId"
        aria-invalid={invalid} aria-describedby={description} required={!paths} value={topic}
        onChange={e => choose({ subject: subject || data?.topics.find(item => item.id === e.target.value)?.subjectId || "", topic: e.target.value })}>
        <option value="">{paths ? "Todos los temas" : "Selecciona un tema"}</option>
        {topic && !topicName && <option value={topic}>{title || "Tema vinculado"}</option>}
        {[...new Map(topics.map(t => [t.id,t])).values()].map(item => <option key={item.id} value={item.id}>{item.title}</option>)}
      </select></label>
      {manage && <div className={styles.actions}>{subject && action("Crear tema")}
        {paths && topic && <><details><summary>Gestionar tema</summary>
          {action("Editar tema", topicName)}{action("Mover tema")}{action("Eliminar tema")}</details>{subject && arrows("topics", topics, topic, "tema")}</>}
      </div>}</div>
    </div>
    {form && <div className={styles.actions}>
      {form === "Mover tema" ? <><label>Mover «{topicName}» y sus rutas a
        <select value={name} onChange={e => {setDestination(""); setName(e.target.value);}}><option value="">Selecciona una materia</option>
          {subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
        </select></label>
        <label>Unidad de destino<select disabled={!name} value={destination} onChange={e => setDestination(e.target.value)}>
          <option value="">Sin unidad</option>
          {data?.units?.filter(u => u.subjectId === name).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select></label></> : deleting ? <strong>¿{form} «{name}» del catálogo?</strong> :
        <label>{form}<input maxLength={120} value={name} onChange={e => setName(e.target.value)}
          onKeyDown={e => { if (e.key === "Enter") { e.preventDefault(); if (name.trim()) void submit(); } }} /></label>}
      <button type="button" disabled={!deleting && !name.trim()} onClick={submit}>{deleting ? "Confirmar eliminación" : form === "Crear tema" ? "Publicar tema" : "Guardar"}</button>
      <button type="button" onClick={() => { setForm(undefined); setError(""); }}>Cancelar</button>
    </div>}
    {error && <p role="alert">{error} <button type="button" onClick={() => { setError(""); setReload(x => x+1); }}>Actualizar catálogo</button></p>}
    {paths && data && !form && <ul aria-label="Rutas del catálogo" className={styles.rows}>
      {data.paths.filter(p => (!subject || p.location.subjectId === subject) && (!unit || (unitFor(p.location.subjectId, p.location.topicId) || "none") === unit) && (!topic || p.location.topicId === topic) && titles.has(p.id)).map(p =>
        <li key={p.id}><div><strong>{titles.get(p.id)}</strong>{!topic && <small>{p.location.subject} · {data.units?.find(u => u.id === unitFor(p.location.subjectId, p.location.topicId))?.name ?? "Sin unidad"} · {p.location.topic}</small>}</div>
          {manage && subject && topic && moving !== p.id && arrows("paths", siblings, p.id, titles.get(p.id)!)}
          {manage && (moving === p.id ? <Move data={data} onCancel={() => setMoving("")}
            save={(subjectId, topicId) => save({ action: "move", pathId: p.id, subjectId, topicId })} /> :
            <button type="button" onClick={() => setMoving(p.id)}>Mover</button>)}
        </li>)}
    </ul>}
  </fieldset>;
}

function Move({ data, save, onCancel }: { data: LearningDirectory; save: (subject: string, topic: string) => void; onCancel: () => void }) {
  const [subject, setSubject] = useState("");
  const [unit, setUnit] = useState("");
  const [topic, setTopic] = useState("");
  return <div className={styles.actions}>
    <label>Materia de destino<select aria-label="Materia de destino" value={subject} onChange={e => { setSubject(e.target.value); setUnit(""); setTopic(""); }}>
      <option value="">Selecciona</option>{data.subjects.map(s => <option key={s.id} value={s.id}>{s.name}</option>)}
    </select></label>
    <label>Unidad de destino<select disabled={!subject} value={unit} onChange={e => {setUnit(e.target.value); setTopic("");}}>
      <option value="">Todas las unidades</option>
      {data.units?.filter(u => u.subjectId === subject).map(u => <option key={u.id} value={u.id}>{u.name}</option>)}
      <option value="none">Sin unidad</option>
    </select></label>
    <label>Tema de destino<select aria-label="Tema de destino" value={topic} onChange={e => setTopic(e.target.value)}>
      <option value="">Selecciona</option>{data.topics.filter(t => t.subjectId === subject && (!unit || (t.unitId ?? "none") === unit)).map(t => <option key={t.id} value={t.id}>{t.title}</option>)}
    </select></label>
    <button type="button" disabled={!topic} onClick={() => save(subject, topic)}>Guardar destino</button>
    <button type="button" onClick={onCancel}>Cancelar</button>
  </div>;
}
