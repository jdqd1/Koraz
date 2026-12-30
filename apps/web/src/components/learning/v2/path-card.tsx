import { type V2Card, type V2State } from "./model";

export function V2PathStatus({ path, state }: { path: V2Card; state: V2State | null }) {
  if (!path.enrollmentId) return <span>Comenzar</span>;
  return <span>
    {state?.nextAction.kind === "resume" ? "Retomar sesión" : !state ? "Ver ruta" :
      state.completedAt ? "Completada" : `${state.completedActivities} de ${state.plannedRequiredActivities} actividades`}
  </span>;
}
