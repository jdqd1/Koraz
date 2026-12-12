import { MaintenanceSection } from "./maintenance-section";
import type { V2Path, V2State } from "./model";
import styles from "./maintenance.module.css";
import { CaretDown, ShieldCheck } from "@phosphor-icons/react/dist/ssr";

export function GatePanel({ path, state, inline }: { path: V2Path; state: V2State; inline?: boolean }) {
  const objectives = path.units.flatMap(unit => unit.objectives);
  const errors = state.objectives.filter(item => item.criticalErrorOpen);
  const maintenance = state.maintenance;
  const title = (key: string) => objectives.find(objective => objective.key === key)?.title ?? "Objetivo por comprobar";
  return <MaintenanceSection inline={inline} label="Comprobaciones y requisitos" heading={<><ShieldCheck size={20} aria-hidden /><h2>Comprobaciones</h2>{errors.length ? <span className={styles.badge} data-tone="reinforce">Requiere refuerzo</span> : null}</>}>
    {maintenance?.gates.length ? <ul className={styles.gates}>{maintenance.gates.map(gate => {
      const unit = path.units.find(unit => unit.key === gate.unitKey)?.title ?? "Unidad";
      return <li key={gate.unitKey}>
        {gate.passed ? <div><strong>{unit}</strong><span>Superada</span></div> :
          <details open={gate.criticalErrorKeys.length > 0}>
            <summary>
              <strong>{unit}</strong>
              <span>{gate.score === null ? "Pendiente" : `${Math.round(gate.score)} % · Pendiente`}</span>
              <CaretDown className={styles.caret} size={16} aria-hidden />
            </summary>
            <p>Necesitas un {gate.thresholdPercent} % para superar la comprobación.</p>
            {gate.missingCoreKeys.length ? <p>Objetivos esenciales por demostrar: {gate.missingCoreKeys.map(title).join("; ")}.</p> : null}
            {gate.criticalErrorKeys.length ? <p>Errores esenciales por reforzar: {gate.criticalErrorKeys.map(title).join("; ")}.</p> : null}
          </details>}
      </li>;
    })}</ul> : errors.length ? <><p>Un error esencial mantiene pendientes las actividades que dependen de ese objetivo. Tu historial se conserva.</p>
      <ul>{errors.map(item => <li key={item.objectiveKey}>{objectives.find(objective => objective.key === item.objectiveKey)?.title ?? "Objetivo por reforzar"}: requiere refuerzo y una nueva comprobación.</li>)}</ul></>
      : <p>No hay comprobaciones disponibles ahora.</p>}
    {maintenance?.blockers.length ? <ul>{maintenance.blockers.map(blocker => <li key={blocker.objectiveKey}>{title(blocker.objectiveKey)} depende de: {blocker.blockedBy.map(title).join("; ")}. Supera esos requisitos para continuar.</li>)}</ul> : null}
  </MaintenanceSection>;
}
