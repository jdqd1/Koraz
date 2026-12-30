import { MaintenanceSection } from "./maintenance-section";
import styles from "./maintenance.module.css";
import type { V2Path, V2State } from "./model";
import { RouteAction } from "./route-action";
import { CheckCircle, Exam } from "@phosphor-icons/react/dist/ssr";


export function DiagnosticPanel({ path, state, inline }: { path: V2Path; state: V2State; inline?: boolean }) {
  const diagnostic = state.maintenance?.diagnostic;
  if (diagnostic?.status === "unavailable") return null;
  const activity = state.maintenance?.activities.find(item => item.key === state.nextAction.key);
  const completed = diagnostic?.status === "completed";
  return <MaintenanceSection inline={inline} label="Prueba de conocimientos" heading={inline ? null : <>
    <Exam size={20} aria-hidden /><h2>Prueba de conocimientos</h2>
    <span className={styles.badge}>{completed ? "Realizada" : "Opcional"}</span>
  </>}>
    <div className={styles.test}>
      {completed ? <>
        <strong><CheckCircle size={22} weight="fill" aria-hidden />Prueba realizada</strong>
        <Suggestions state={state} />
      </> : <>
        <p>Descubre qué temas ya conoces y por dónde empezar. La prueba es opcional y no reduce tu progreso.</p>
        {diagnostic?.assessmentKey ? <>
          <RouteAction path={path} state={state} target={{ kind: "assessment", key: diagnostic.assessmentKey }}
            label="Comenzar prueba" showReason={false} />
          {activity ? <RouteAction path={path} state={state} target={{ kind: "activity", key: activity.key }}
            label="Continuar sin la prueba" appearance="secondary" showReason={false} /> : null}
        </> : <p>Actualiza la ruta para consultar la disponibilidad de la prueba.</p>}
      </>}
    </div>
  </MaintenanceSection>;
}

export function Suggestions({ state }: { state: V2State }) {
  const results = state.maintenance?.diagnostic.suggestions ?? [];
  const priority = results.find(item => !item.known);
  const allKnown = results.length > 0 && !priority && state.maintenance?.activities.every(activity =>
    results.some(result => result.objectiveKey === activity.objectiveKey));
  return <div>
    {allKnown && <p>Ya conoces los temas evaluados. Puedes omitir la ruta o practicar lo que quieras.</p>}
    {[false, true].map(known => {
    const topics = results.filter(item => item.known === known);
    return topics.length ? <section key={String(known)}>
      <h3>{known ? "Puedes omitir" : "Te conviene priorizar"}</h3>
      <ul>{topics.map(item => <li key={item.objectiveKey}>{item.title}</li>)}</ul>
    </section> : null;
  })}<p>Puedes abrir cualquier actividad de la ruta.</p></div>;
}
