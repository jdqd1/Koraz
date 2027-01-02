import { CheckCircle, Exam } from "@phosphor-icons/react/dist/ssr";
import type { V2Path, V2State } from "./model";
import { learningRouteHref, type LearningRouteContext } from "@/lib/learning-navigation";
import { LearningLocation } from "../route-detail-layout";
import { RouteResources } from "./resources";
import styles from "./path-screen.module.css";
import { RouteDialog } from "./route-dialog";
import { DiagnosticPanel } from "./diagnostic";

export function StudyTools({ path, state }: { path: V2Path; state: V2State }) {
  const diagnostic = state.maintenance?.diagnostic;
  return <div className={styles.tools}>
    {diagnostic && diagnostic.status !== "unavailable" ? <RouteDialog title="Diagnóstico" trigger={<>
      {diagnostic?.status === "completed" ? <CheckCircle size={18} weight="fill" aria-hidden /> : <Exam size={18} aria-hidden />}
      Diagnóstico
      {diagnostic?.status === "completed" ? <span className={styles.srOnly}> realizada</span> : null}
    </>}>
      <DiagnosticPanel path={path} state={state} inline />
    </RouteDialog> : null}
  </div>;
}

export function PathResources({ path, context }: { path: V2Path; context: LearningRouteContext }) {
  return <article className={`learning-main learning-path-detail ${styles.screen}`}>
    <LearningLocation label="Volver a las actividades" href={learningRouteHref(path.slug, { ...context, tab: "activities" })} title="Recursos" />
    <RouteResources path={path} returnTo={context.origin} />
  </article>;
}
