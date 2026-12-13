import { MaintenanceSection } from "./maintenance-section";
import styles from "./maintenance.module.css";
import type { V2Path, V2State } from "./model";
import { RouteAction } from "./route-action";
import { CheckCircle, Exam } from "@phosphor-icons/react/dist/ssr";
import { MaintenanceDate } from "./maintenance";

export function DiagnosticPanel({ path, state, inline }: { path: V2Path; state: V2State; inline?: boolean }) {
  const diagnostic = state.maintenance?.diagnostic;
  if (diagnostic?.status === "unavailable") return null;
  const activity = state.maintenance?.activities[0];
  const completed = diagnostic?.status === "completed";
  return <MaintenanceSection inline={inline} label="Prueba de conocimientos" heading={inline ? null : <>
    <Exam size={20} aria-hidden /><h2>Prueba de conocimientos</h2>
    <span className={styles.badge}>{completed ? "Realizada" : "Opcional"}</span>
  </>}>
    <div className={styles.test}>
      {completed ? <>
        <strong><CheckCircle size={22} weight="fill" aria-hidden />Prueba realizada</strong>
        <p>Continúa con las actividades de tu ruta para comprobar lo aprendido.</p>
      </> : <>
        <p>Descubre qué temas ya conoces y por dónde empezar. La prueba es opcional y no reduce tu progreso.</p>
        {state.nextAction.kind === "resume" ? <>
          <p>Termina la sesión abierta antes de hacer la prueba.</p>
          <RouteAction path={path} state={state} label="Retomar sesión" showReason={false} />
        </> : diagnostic?.assessmentKey ? <>
          <RouteAction path={path} state={state} target={{ kind: "assessment", key: diagnostic.assessmentKey }}
            label="Comenzar prueba" showReason={false} />
          {activity ? <RouteAction path={path} state={state} target={{ kind: "activity", key: activity.key }}
            label="Continuar sin la prueba" appearance="secondary" showReason={false} /> : null}
        </> : <p>Actualiza la ruta para consultar la disponibilidad de la prueba.</p>}
      </>}
    </div>
  </MaintenanceSection>;
}

export function ObjectivePlacement({ path, state, objectiveKey, returnTo }: { path: V2Path; state: V2State; objectiveKey: string; returnTo?: string | null }) {
  const offer = state.maintenance?.placements?.find(item => item.objectiveKey === objectiveKey);
  if (!offer || path.availability === "maintenance" || state.availability === "maintenance") return null;
  return <section className={`${styles.panel} ${styles.placement}`} aria-label="Avanzar con diagnóstico">
    {offer.status === "passed" ? <p>Conocimientos previos comprobados. Ya puedes empezar.</p>
      : <><strong>¿Ya conoces los temas anteriores?</strong><p>Acierta en cada tema del diagnóstico para avanzar. Podrás seguir practicando las unidades anteriores.</p>
        {offer.status === "xp_required" ? <p>Te faltan {offer.remainingXp} XP para habilitar este diagnóstico. Practica o corrige errores para ganarlos.</p>
          : offer.status === "available" && offer.assessmentKey ? <RouteAction path={path} state={state} returnTo={returnTo}
          target={{ kind: "assessment", key: offer.assessmentKey, objectiveKey }} label="Hacer diagnóstico para avanzar" showReason={false} appearance="secondary" />
          : offer.prerequisiteKeys.some(key => state.objectives.some(item => item.objectiveKey === key && item.criticalErrorOpen)) ? <p>Completa el refuerzo de los temas anteriores antes de hacer el diagnóstico.</p>
            : offer.availableAfter ? <p>Podrás volver a intentarlo <MaintenanceDate value={offer.availableAfter} timeZone={state.maintenance?.timeZone} relativeTo={state.maintenance?.generatedAt} friendly />. Mientras tanto, practica los temas anteriores.</p>
            : <p>Esta ruta aún no tiene preguntas suficientes para comprobar todos los conocimientos previos. Puedes avanzar completando los temas anteriores.</p>}
        {state.nextAction.kind === "resume" ? <p>Termina o retoma la sesión abierta para comenzar el diagnóstico.</p> : null}
      </>}
  </section>;
}
