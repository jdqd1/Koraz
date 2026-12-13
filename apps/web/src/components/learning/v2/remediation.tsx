import { MaintenanceSection } from "./maintenance-section";
import Link from "next/link";
import { routeHref, type V2Path, type V2State } from "./model";
import styles from "./maintenance.module.css";
import { MaintenanceDate } from "./maintenance";
import { RouteAction } from "./route-action";
import { Lightbulb } from "@phosphor-icons/react/dist/ssr";

export function RemediationPanel({ path, state, inline }: { path: V2Path; state: V2State; inline?: boolean }) {
  const pending = state.objectives.filter(item => item.label === "reinforce" || item.criticalErrorOpen);
  const maintenance = state.maintenance;
  if (!pending.length && !maintenance?.remediation.length && state.nextAction.kind !== "remediate") return null;
  const withoutPractice = pending.filter(item => !maintenance?.remediation.some(entry => entry.objectiveKey === item.objectiveKey));
  function objectiveTitle(key: string) {
    const unit = path.units.find(entry => entry.objectives.some(objective => objective.key === key));
    const title = unit?.objectives.find(objective => objective.key === key)?.title ?? "Objetivo por reforzar";
    const mastered = pending.find(item => item.objectiveKey === key)?.firstMasteredAt;
    return <div>{unit ? <Link href={routeHref(path.slug, unit.key)}>{title}</Link> : title}
      {mastered ? <p className={styles.note}>Dominio previo conservado</p> : null}
    </div>;
  }
  return <MaintenanceSection inline={inline} label="Refuerzo dirigido" open={state.nextAction.kind === "remediate"} heading={<><Lightbulb size={20} aria-hidden /><h2>Refuerzo</h2>{pending.length ? <span className={styles.badge} data-tone="reinforce">{pending.length} {pending.length === 1 ? "objetivo" : "objetivos"}</span> : null}</>}>
    {withoutPractice.map(item => <div key={item.objectiveKey}>{objectiveTitle(item.objectiveKey)}</div>)}
    {maintenance?.remediation.map(item => <article key={item.objectiveKey}>
      {objectiveTitle(item.objectiveKey)}
      <p>{item.confusion}</p><p>{item.bankExhausted ? "No hay más preguntas disponibles por ahora." : item.message}</p>
      {item.availableAfter ? <p>Próxima comprobación después de <MaintenanceDate value={item.availableAfter} timeZone={maintenance.timeZone} compact /></p> : item.bankExhausted ? <p>Vuelve más tarde para comprobar lo aprendido.</p> : null}
      {item.pauseOffered ? <p>Puedes hacer una pausa o elegir otra actividad.</p> : null}
      {item.activityKey && !item.bankExhausted && !item.pauseOffered ? <RouteAction path={path} state={state} target={{ kind: "activity", key: item.activityKey }} label="Reforzar este objetivo" showReason={false} appearance="secondary" /> : null}
    </article>)}
    {state.nextAction.kind === "remediate" && !maintenance?.remediation.length ? <p>{state.nextAction.reason}</p> : null}
    <details className={styles.help}><summary>Cómo reforzar un objetivo</summary><p>Revisa el ejemplo y vuelve a intentarlo. Un error no borra lo que ya habías logrado.</p></details>
  </MaintenanceSection>;
}
