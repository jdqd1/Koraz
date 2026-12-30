import { type V2Card, type V2State } from "./model";

export function V2PathStatus({ path, state }: { path: V2Card; state: V2State | null }) {
  if (!path.enrollmentId) return <span>Comenzar</span>;
  if (path.completed || state?.completedAt) return <span>Completada</span>;
  return <span>
    {state?.nextAction.kind === "resume" ? "Retomar sesión" : !state ? "En curso" : `${state.completedActivities} de ${state.plannedRequiredActivities} actividades`}
  </span>;
}
