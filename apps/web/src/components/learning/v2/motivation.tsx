import { CaretDown, Sparkle } from "@phosphor-icons/react/dist/ssr";
import type { V2Path, V2State } from "./model";
import { RouteAction } from "./route-action";
import { MaintenanceDate } from "./maintenance";
import styles from "./motivation.module.css";

export function LearningPoints({ path, state, unitKey, returnTo }: { path: V2Path; state: V2State; unitKey?: string; returnTo?: string | null }) {
  const motivation = state.motivation;
  if (!motivation) return null;
  const unit = path.units.find(item => item.key === unitKey);
  const placements = state.maintenance?.placements;
  const destination = placements?.find(item => (item.status === "xp_required" || item.status === "available")
    && (!unitKey || unit?.objectives.some(objective => objective.key === item.objectiveKey)));
  const target = path.units.flatMap(item => item.objectives).find(item => item.key === destination?.objectiveKey);
  const repeats = motivation.practiceOffers.filter(item => !unit || unit.objectives.some(objective => objective.key === item.objectiveKey));
  const rules = motivation.rules;
  return <section className={styles.points} aria-label="Puntos de aprendizaje">
    <div className={styles.balance}><Sparkle size={22} weight="fill" aria-hidden /><strong>{motivation.totalXp} XP</strong><span>en total</span>
      <span><b>{motivation.routeXp}</b> en esta ruta</span></div>
    {target && destination?.requiredXp !== undefined ? <div className={styles.goal}>
      <strong>{target.title}</strong><progress aria-label="XP para habilitar el diagnóstico" value={Math.min(motivation.totalXp, destination.requiredXp)} max={destination.requiredXp} />
      <p>{destination.remainingXp ? `Te faltan ${destination.remainingXp} XP para habilitar el diagnóstico.` : "Ya puedes hacer el diagnóstico."} Si apruebas, podrás avanzar.</p>
      {destination.status === "available" && destination.assessmentKey ? <RouteAction path={path} state={state} returnTo={returnTo}
        target={{ kind: "assessment", key: destination.assessmentKey, objectiveKey: destination.objectiveKey }}
        label="Hacer diagnóstico para avanzar" showReason={false} appearance="secondary" /> : null}
    </div> : null}
    <div className={styles.daily}>XP extra hoy <strong>{motivation.extraToday} de {rules.dailyLimit}</strong></div>
    {repeats.length ? <ul className={styles.repeats}>{repeats.slice(0, 3).map(item => <li key={item.key}>
        <strong>{item.reason === "correct_error" ? "Corregir un error" : "Mantener lo aprendido"}</strong>
        <span>{path.units.flatMap(unit => unit.objectives).find(objective => objective.key === item.objectiveKey)?.title}</span>
        {item.available ? <RouteAction path={path} state={state} target={{ kind: "activity", key: item.key }} returnTo={returnTo}
          label={item.xp ? `Practicar por hasta ${item.xp} XP` : "Practicar sin XP nuevos"} showReason={false} appearance="secondary" />
          : item.availableAfter ? <p>Disponible <MaintenanceDate value={item.availableAfter} timeZone={state.maintenance?.timeZone} relativeTo={state.maintenance?.generatedAt} friendly />.</p>
            : <p>Completa primero el refuerzo de los conocimientos previos.</p>}
      </li>)}</ul> : <p>Podrás practicar de nuevo cuando completes una pregunta.</p>}
    <details className={styles.rules}>
      <summary>Cómo ganar más XP <CaretDown size={16} aria-hidden /></summary>
      <ul>
        <li>Primer recuerdo de un objetivo <strong>+{rules.firstRecall} XP</strong></li>
        <li>Demostrar dominio <strong>+{rules.mastery} XP</strong></li>
        <li>Consolidar con repasos <strong>+{rules.consolidation} XP</strong></li>
        <li>Corregir un error <strong>Hasta {rules.recovery} XP</strong></li>
        <li>Repetir un acierto <strong>Hasta {rules.practice} XP</strong></li>
      </ul>
      <p>Para ganar XP extra, espera al menos 10 minutos y responde sin ayuda. Cada pregunta y sus variantes cuentan una vez al día.</p>
      <p>El diagnóstico requiere 20 XP por tema previo pendiente. Los puntos no se gastan ni acreditan dominio.</p>
    </details>
  </section>;
}
