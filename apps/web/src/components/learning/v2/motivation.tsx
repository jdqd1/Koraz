import { Sparkle } from "@phosphor-icons/react/dist/ssr";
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
    <div className={styles.balance}><Sparkle size={22} weight="fill" aria-hidden /><strong>{motivation.totalXp} XP</strong><span>{motivation.routeXp} en esta ruta</span></div>
    {target && destination?.requiredXp !== undefined ? <div className={styles.goal}>
      <strong>{target.title}</strong><progress aria-label="XP para habilitar el diagnóstico" value={Math.min(motivation.totalXp, destination.requiredXp)} max={destination.requiredXp} />
      <p>{destination.remainingXp ? `Te faltan ${destination.remainingXp} XP para habilitar su diagnóstico.` : "Ya tienes los XP necesarios para hacer el diagnóstico."} Aprobarlo permite entrar a este objetivo.</p>
      {destination.status === "available" && destination.assessmentKey ? <RouteAction path={path} state={state} returnTo={returnTo}
        target={{ kind: "assessment", key: destination.assessmentKey, objectiveKey: destination.objectiveKey }}
        label="Hacer diagnóstico para avanzar" showReason={false} appearance="secondary" /> : null}
    </div> : null}
    <h3>Cómo ganar más XP</h3>
    <ul className={styles.rules}>
      <li><strong>+{rules.firstRecall} XP</strong> al recordar un objetivo por primera vez.</li>
      <li><strong>+{rules.mastery} XP</strong> al demostrar que lo dominas.</li>
      <li><strong>+{rules.consolidation} XP</strong> al recordarlo en repasos posteriores.</li>
    </ul>
    <p>Cada tema previo pendiente requiere 20 XP para intentar el diagnóstico. Los puntos no se gastan. Tus respuestas demuestran el dominio.</p>
    <h3>{motivation.extraToday} de {rules.dailyLimit} XP extra hoy</h3>
    <p>Corregir un error da hasta {rules.recovery} XP y repetir un acierto hasta {rules.practice} XP. Responde sin ayuda tras al menos 10 minutos. Cada pregunta y sus variantes dan puntos extra una vez al día.</p>
    {repeats.length ? <ul className={styles.repeats}>{repeats.slice(0, 3).map(item => <li key={item.key}>
        <strong>{item.reason === "correct_error" ? "Corregir un error" : "Mantener lo aprendido"}</strong>
        <span>{path.units.flatMap(unit => unit.objectives).find(objective => objective.key === item.objectiveKey)?.title}</span>
        {item.available ? <RouteAction path={path} state={state} target={{ kind: "activity", key: item.key }} returnTo={returnTo}
          label={item.xp ? `Practicar por hasta ${item.xp} XP` : "Practicar sin XP nuevos"} showReason={false} appearance="secondary" />
          : item.availableAfter ? <p>Disponible <MaintenanceDate value={item.availableAfter} timeZone={state.maintenance?.timeZone} relativeTo={state.maintenance?.generatedAt} friendly />.</p>
            : <p>Completa primero el refuerzo de los conocimientos previos.</p>}
      </li>)}</ul> : <p>Al completar una pregunta podrás volver a practicarla. Prioriza las actividades recomendadas y los repasos.</p>}
  </section>;
}
