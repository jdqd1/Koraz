"use client";

import { ImageLibrary } from "./image-library";
import { useEffect, useState } from "react";
import type { RouteActivity } from "@cediah/contracts";
import type { ActivityFieldsPropsV2 } from "./activity-fields";
import { FieldV2 } from "./sources-fields";
import { nextLocalKeyV2 } from "./editor-model";
import { moveEntryV2 } from "./visual-presets";
import { imagePointV2 } from "./visual-geometry";
import styles from "../route-editor.module.css";
import local from "./styles.module.css";
type ImageActivity = Extract<RouteActivity, {kind: "image_target"}>;

export function VisualFieldsV2({ activity, pkg, path, issues, onChange, solution = false }: ActivityFieldsPropsV2<ImageActivity> & {solution?: boolean}) {
  const p = activity.payload;
  const asset = pkg.assets.find((item) => item.key === p.assetKey);
  const patch = (values: Partial<ImageActivity["payload"]>) => onChange({ ...activity, payload: { ...p, ...values } });
  const [preview, setPreview] = useState<{url: string; assetKey: string; name: string} | null>(null);
  const [dimensions, setDimensions] = useState({ width: 1, height: 1 });
  const [selected, setSelected] = useState("");
  const [point, setPoint] = useState({ x: "", y: "" });
  const [message, setMessage] = useState("");
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview.url); }, [preview]);
  const selectedKey = p.targets.some((item) => item.key === selected) ? selected : p.targets[0]?.key ?? "";
  const target = p.targets.find((item) => item.key === selectedKey);
  const targetIndex = p.targets.findIndex((item) => item.key === selectedKey);
  const displayed = p.figure ? {url:p.figure.src} : preview?.assetKey === p.assetKey ? preview : null;
  const size = displayed ? dimensions : { width: asset?.width ?? dimensions.width, height: asset?.height ?? dimensions.height };
  function addPoint(value: { x: number; y: number }) {
    if (!target) return;
    patch({ targets: p.targets.map((item) => item.key === selectedKey ? { ...item, polygon: [...item.polygon, value] } : item) });
    setMessage(`Punto ${target.polygon.length + 1} añadido a la zona ${targetIndex + 1}.`);
  }
  if (!solution) return <div className={local.stack}><div className={local.stack}>
    <ImageLibrary label={p.figure || asset ? "Cambiar imagen" : "Añadir imagen"} onSelect={figure=>patch({figure, assetKey:"imagen-"+figure.src.split("/").at(-1)})}/>
    {pkg.assets.length>0 && !p.figure && <FieldV2 label="Imagen vinculada" path={`${path}.payload.assetKey`} issues={issues}>{(input) => <select {...input} required value={p.assetKey} onChange={(e) => patch({ assetKey: e.target.value })}><option value="">Selecciona una imagen</option>{p.assetKey && !asset ? <option value={p.assetKey}>Imagen ausente</option> : null}{pkg.assets.filter((item) => item.mediaType === "image").map((item) => <option key={item.key} value={item.key}>{item.originalFileName}</option>)}</select>}</FieldV2>}
    <FieldV2 label="Qué debe hacer" path={`${path}.payload.mode`} issues={issues}>{(input) => <select {...input} value={p.mode} onChange={(e) => patch({ mode: e.target.value as ImageActivity["payload"]["mode"], correctLabelByTarget: {} })}><option value="hotspot">Señalar una zona</option><option value="labeling">Etiquetar zonas</option></select>}</FieldV2>

    <FieldV2 label="Actividad alternativa sin imagen" path={`${path}.payload.accessibleAlternativeKey`} issues={issues}>{(input) => <select {...input} required value={p.accessibleAlternativeKey} onChange={(e) => patch({ accessibleAlternativeKey: e.target.value })}><option value="">Selecciona una alternativa</option>{p.accessibleAlternativeKey && !pkg.activities.some((item) => item.key === p.accessibleAlternativeKey && item.kind !== "case" && item.kind !== "image_target") ? <option value={p.accessibleAlternativeKey}>Vínculo inválido</option> : null}{pkg.activities.filter((item) => item.key !== activity.key && item.kind !== "image_target" && item.kind !== "case" && item.kind !== "study" && item.objectiveKey === activity.objectiveKey && ["text", "table"].includes(item.representation)).map((item) => <option key={item.key} value={item.key}>{item.prompt || "Actividad sin consigna"}</option>)}</select>}</FieldV2>
  </div></div>;
  return <div className={local.stack}><h4>Zona correcta</h4><p className={styles.fieldHint}>Marca al menos tres puntos alrededor de la respuesta.</p>
    {p.targets.length>1 && <FieldV2 label="Zona para dibujar o ajustar" path={`${path}.payload.targets`} issues={issues}>{(input) => <select {...input} value={selectedKey} onChange={(e) => setSelected(e.target.value)}>{p.targets.map((item, i) => <option key={item.key} value={item.key}>Zona {i + 1} · {item.prompt || "Sin nombre"}</option>)}</select>}</FieldV2>}
    {asset ? <FieldV2 label="Abrir copia local de la imagen para ubicar puntos" path={`${path}.imagePreview`} hint={`Usa la copia revisada de ${asset.originalFileName}. Se muestra solo en este navegador; no se sube ni cambia el vínculo del paquete.`}>{(input) => <input {...input} key={p.assetKey} type="file" accept="image/png,image/jpeg,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (!file) return; if (!["image/png", "image/jpeg", "image/webp"].includes(file.type) || file.size > 10 * 1024 * 1024) { setMessage("Usa PNG, JPEG o WebP de hasta 10 MiB."); return; } setDimensions({ width: 1, height: 1 }); setPreview({ url: URL.createObjectURL(file), assetKey: p.assetKey, name: file.name }); }} />}</FieldV2> : null}

    {displayed && <div className={local.imageCanvas} style={{ aspectRatio: `${asset?.width ?? dimensions.width} / ${asset?.height ?? dimensions.height}` }}>
      {/* Local object URLs do not pass through the Next image optimizer. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {displayed ? <img src={displayed.url} alt={p.figure?.alt || asset?.alt || "Imagen de la actividad"} onLoad={(e) => setDimensions({ width: e.currentTarget.naturalWidth, height: e.currentTarget.naturalHeight })} onError={() => { setPreview(null); setMessage("No se pudo abrir la imagen."); }} /> : null}
      <svg role="img" aria-label="Vista editorial del polígono; alternativa en la lista de puntos" viewBox={`0 0 ${size.width} ${size.height}`} preserveAspectRatio="xMidYMid meet" onClick={(e) => { if (e.currentTarget.closest("fieldset")?.disabled) return; if (!displayed) { setMessage("Selecciona una imagen para empezar."); return; } const value = imagePointV2({ x: e.clientX, y: e.clientY }, e.currentTarget.getBoundingClientRect(), size); if (value) addPoint(value); else setMessage("El punto está fuera de la imagen, en una banda vacía."); }}>
        {target?.polygon.length ? <polygon className={local.polygon} points={target.polygon.map((pt) => `${pt.x * size.width},${pt.y * size.height}`).join(" ")} /> : null}
        {target?.polygon.map((pt, i) => <circle key={i} cx={pt.x * size.width} cy={pt.y * size.height} r={Math.min(size.width, size.height) * .012} className={local.vertex} />)}
      </svg>
    </div>}
    {message && <p role="status">{message}</p>}
    {target ? <fieldset className={local.choices}><legend>Zona {targetIndex + 1}</legend><div className={local.stack}>
      <FieldV2 label={`Pregunta de la zona ${targetIndex + 1}`} path={`${path}.payload.targets.${targetIndex}.prompt`} issues={issues}>{(input) => <textarea {...input} required rows={2} maxLength={2000} value={target.prompt} onChange={(e) => patch({ targets: p.targets.map((item) => item.key === selectedKey ? { ...item, prompt: e.target.value } : item) })} />}</FieldV2>
      <FieldV2 label={`Nombre de la zona ${targetIndex + 1}`} path={`${path}.payload.targets.${targetIndex}.label`} issues={issues}>{(input) => <input {...input} maxLength={500} value={target.label} onChange={(e) => patch({ targets: p.targets.map((item) => item.key === selectedKey ? { ...item, label: e.target.value } : item) })} />}</FieldV2>
      <button type="button" className={styles.textButton} disabled={!target.polygon.length} onClick={()=>patch({targets:p.targets.map(row=>row===target?{...row,polygon:row.polygon.slice(0,-1)}:row)})}>Deshacer último punto</button>
      <details><summary>Ajustar puntos con teclado</summary>      <ol className={local.vertexList}>{target.polygon.map((pt, i) => <li key={i}><div className={local.stack}>{(["x", "y"] as const).map((axis) => <FieldV2 key={axis} label={`${axis.toUpperCase()} del punto ${i + 1}`} path={`${path}.payload.targets.${targetIndex}.polygon.${i}.${axis}`} issues={issues}>{(input) => <input {...input} type="number" min={0} max={1} step="any" value={Number.isFinite(pt[axis]) ? pt[axis] : ""} onChange={(e) => patch({ targets: p.targets.map((item) => item.key === selectedKey ? { ...item, polygon: item.polygon.map((entry, j) => j === i ? { ...entry, [axis]: e.target.value === "" ? NaN : Number(e.target.value) } : entry) } : item) })} />}</FieldV2>)}</div><div className={local.inlineForm}><button type="button" className={styles.textButton} disabled={i === 0} aria-label={`Subir punto ${i + 1}`} onClick={() => patch({ targets: p.targets.map((item) => item.key === selectedKey ? { ...item, polygon: moveEntryV2(item.polygon, i, -1) } : item) })}>Subir</button><button type="button" className={styles.textButton} disabled={i === target.polygon.length - 1} aria-label={`Bajar punto ${i + 1}`} onClick={() => patch({ targets: p.targets.map((item) => item.key === selectedKey ? { ...item, polygon: moveEntryV2(item.polygon, i, 1) } : item) })}>Bajar</button><button type="button" className={styles.textButton} onClick={() => patch({ targets: p.targets.map((item) => item.key === selectedKey ? { ...item, polygon: item.polygon.filter((_, j) => j !== i) } : item) })}>Retirar punto {i + 1}</button></div></li>)}</ol>
      <div className={local.stack}>{(["x", "y"] as const).map((axis) => <FieldV2 key={axis} label={`${axis.toUpperCase()} del nuevo punto`} path={`${path}.newPoint.${axis}`}>{(input) => <input {...input} type="number" min={0} max={1} step="any" value={point[axis]} onChange={(e) => setPoint({ ...point, [axis]: e.target.value })} />}</FieldV2>)}<button type="button" className={styles.secondaryButton} disabled={!point.x || !point.y || ![Number(point.x), Number(point.y)].every((v) => Number.isFinite(v) && v >= 0 && v <= 1)} onClick={() => { addPoint({ x: Number(point.x), y: Number(point.y) }); setPoint({ x: "", y: "" }); }}>Añadir punto por coordenadas</button></div></details>
      <button type="button" className={styles.textButton} disabled={p.targets.length <= 1} onClick={() => patch({ targets: p.targets.filter((item) => item.key !== selectedKey), correctLabelByTarget: Object.fromEntries(Object.entries(p.correctLabelByTarget).filter(([key]) => key !== selectedKey)) })}>Retirar zona {targetIndex + 1}</button>
    </div></fieldset> : null}
    <button type="button" className={styles.secondaryButton} onClick={() => { const key = nextLocalKeyV2("zona", p.targets.map((item) => item.key)); patch({ targets: [...p.targets, { key, prompt: "", polygon: [], label: "" }] }); setSelected(key); }}>Añadir zona</button>
    {p.mode === "labeling" ? <div className={local.stack}><h4>Etiquetas para responder</h4>{p.labels.map((label, i) => <div key={label.key} className={local.activityOption}><FieldV2 label={`Etiqueta ${i + 1}`} path={`${path}.payload.labels.${i}.text`} issues={issues}>{(input) => <input {...input} required maxLength={500} value={label.text} onChange={(e) => patch({ labels: p.labels.map((item, j) => j === i ? { ...item, text: e.target.value } : item) })} />}</FieldV2><button type="button" className={styles.textButton} onClick={() => patch({ labels: p.labels.filter((_, j) => j !== i), correctLabelByTarget: Object.fromEntries(Object.entries(p.correctLabelByTarget).filter(([, value]) => value !== label.key)) })}>Retirar etiqueta {i + 1}</button></div>)}<button type="button" className={styles.secondaryButton} onClick={() => patch({ labels: [...p.labels, { key: nextLocalKeyV2("etiqueta", p.labels.map((item) => item.key)), text: "" }] })}>Añadir etiqueta</button>
      {p.targets.map((item, i) => <FieldV2 key={item.key} label={`Etiqueta correcta de zona ${i + 1}`} path={`${path}.payload.correctLabelByTarget.${item.key}`} issues={issues}>{(input) => <select {...input} required value={p.correctLabelByTarget[item.key] ?? ""} onChange={(e) => { const map = { ...p.correctLabelByTarget }; if (e.target.value) map[item.key] = e.target.value; else delete map[item.key]; patch({ correctLabelByTarget: map }); }}><option value="">Selecciona la etiqueta correcta</option>{p.labels.map((entry, j) => <option key={entry.key} value={entry.key}>{entry.text || `Etiqueta ${j + 1}`}</option>)}</select>}</FieldV2>)}
    </div> : null}
  </div>;
}
