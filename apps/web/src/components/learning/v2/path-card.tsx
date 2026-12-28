import { routeSignals, type V2Card, type V2State } from "./model";

export function V2PathStatus({ path, state }: { path: V2Card; state: V2State | null }) {
  if (!path.enrollmentId) return <span>Comenzar</span>;
  const status = state ? routeSignals(state) : {
    completion: path.completed ? "Actividades completadas" : "Actividades en curso",
    mastery: path.mastered ? "Aprendizaje comprobado" : "Aprendizaje por comprobar",
    consolidation: path.consolidated ? "Recordado en los repasos" : "Repaso a largo plazo pendiente",
  };
  return <span>
    <span className="sr-only">{status.completion} · {status.mastery} · {status.consolidation}</span>
    {state?.nextAction.kind === "resume" ? "Retomar sesión" : !state ? "Ver ruta" :
      state.completedAt ? "Completada" : `${state.completedActivities} de ${state.plannedRequiredActivities} actividades`}
  </span>;
}
