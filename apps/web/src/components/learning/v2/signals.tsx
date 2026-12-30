import { type V2State } from "./model";
import styles from "./styles.module.css";
import { requiredActivityLabel, v2RouteSummary } from "../route-summary";
import { ArrowsClockwise, BookOpen, ShieldCheck, Clock } from "@phosphor-icons/react/dist/ssr";

export function RouteSignals({ state, appearance }: { state: V2State; appearance?: "overview" | "review" }) {
  const activityLabel = requiredActivityLabel(v2RouteSummary(state));
  return <div className={styles.progressOverview} aria-label="Progreso">
    <div className={styles.activityProgress}>
      <span>{activityLabel}</span>
      {state.plannedRequiredActivities > 0 ? <progress aria-label="Actividades completadas" aria-valuetext={activityLabel} value={state.completedActivities} max={state.plannedRequiredActivities} /> : null}
    </div>
  </div>;
}
