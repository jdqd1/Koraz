import { MaintenanceDate } from "./maintenance";
import { RouteAction } from "./route-action";
import { MaintenanceSection } from "./maintenance-section";
import type { V2Path, V2State } from "./model";
import styles from "./maintenance.module.css";
import { CaretDown, ShieldCheck } from "@phosphor-icons/react/dist/ssr";

export function GatePanel({ path, state, inline }: { path: V2Path; state: V2State; inline?: boolean }) {
  const objectives = path.units.flatMap(unit => unit.objectives);
  const errors = state.objectives.filter(item => item.criticalErrorOpen);
  const maintenance = state.maintenance;
  const title = (key: string) => objectives.find(objective => objective.key === key)?.title ?? "Objetivo por comprobar";
  const gates = maintenance?.gates ?? [];
  const passed = gates.filter(gate => gate.passed).length;
  const waiting = maintenance?.exhaustedBanks.filter(bank => !maintenance.remediation.some(item => item.objectiveKey === bank.objectiveKey));
  const available = !!state.nextAction.key && state.nextAction.kind === "gate" && !state.nextAction.objectiveKey
    && state.nextAction.key !== maintenance?.diagnostic.assessmentKey;
  return <MaintenanceSection inline={inline} label="Comprobaciones y requisitos" open={available || errors.length > 0 || gates.some(gate => gate.criticalErrorKeys.length > 0)}
    heading={<><ShieldCheck size={20} aria-hidden /><h2>Comprobaciones</h2>
      {gates.length ? <span className={styles.count}>{gates.length === 1 ? passed ? "Superada" : "Pendiente" : `${passed} de ${gates.length} superadas`}</span> : null}
    </>}>
    {available ? <RouteAction path={path} state={state} label="Comprobar lo aprendido" showReason={false} /> : null}
    {gates.length ? <ul className={styles.gates}>{gates.map(gate => {
      const unit = path.units.find(unit => unit.key === gate.unitKey)?.title ?? "Unidad";
      const missing = gate.missingCoreKeys.filter(key => !gate.criticalErrorKeys.includes(key));
      return <li key={gate.unitKey}>
        {gate.passed ? <div><strong>{unit}</strong><span>Superada</span></div> :
          <details open={gate.criticalErrorKeys.length > 0}>
            <summary>
              <strong>{unit}</strong>
              <span>{gate.score === null ? "Pendiente" : `${Math.round(gate.score)} % · Pendiente`}</span>
              <CaretDown className={styles.caret} size={16} aria-hidden />
            </summary>
            <p>Mínimo para aprobar: {gate.thresholdPercent} %.</p>
            {missing.length ? <p>Por demostrar: {missing.map(title).join("; ")}.</p> : null}
            {gate.criticalErrorKeys.length ? <p>Por reforzar: {gate.criticalErrorKeys.map(title).join("; ")}.</p> : null}
          </details>}
      </li>;
    })}</ul> : errors.length ? <><p>Un error esencial mantiene pendientes las actividades que dependen de ese objetivo. Tu historial se conserva.</p>
      <ul>{errors.map(item => <li key={item.objectiveKey}>{objectives.find(objective => objective.key === item.objectiveKey)?.title ?? "Objetivo por reforzar"}: requiere refuerzo y una nueva comprobación.</li>)}</ul></>
      : !available ? <p>No hay comprobaciones disponibles ahora.</p> : null}
    {waiting?.map(bank => <p key={bank.objectiveKey}>
      <strong>{title(bank.objectiveKey)}</strong> · Podrás volver a intentarlo <MaintenanceDate value={bank.availableAfter}
        timeZone={maintenance?.timeZone} relativeTo={maintenance?.generatedAt} friendly />
    </p>)}
    {maintenance?.blockers.length ? <div className={styles.requirements}>
      <h3>Requisitos pendientes</h3>
      {maintenance.blockers.map(blocker => <p key={blocker.objectiveKey}>
        <strong>{title(blocker.objectiveKey)}</strong>
        Antes debes completar {blocker.blockedBy.map(title).join(", ")}.
      </p>)}
    </div> : null}
  </MaintenanceSection>;
}
