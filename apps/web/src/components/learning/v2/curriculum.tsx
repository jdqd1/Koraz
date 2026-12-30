import { ArrowRight, BookOpen, ChatText, Check, ClipboardText, ImageSquare, LinkSimple, ListChecks, PencilSimple, SortAscending } from "@phosphor-icons/react/dist/ssr";
import { type V2Path, type V2State } from "./model";
import { activityFormats, activityTitle, type V2Unit } from "./curriculum-model";
import { authorizedMaintenanceTarget, RouteAction } from "./route-action";
import styles from "./curriculum.module.css";

const activityIcons = { study: BookOpen, single_choice: ListChecks, short_answer: ChatText, constructed_response: PencilSimple, match: LinkSimple, image_target: ImageSquare, sequence: SortAscending, case: ClipboardText };

export function UnitActivities({ path, unit, state, returnTo }: { path: V2Path; unit: V2Unit; state: V2State | null; returnTo?: string | null }) {
  const recommendedKey = state?.nextAction.key;
  const progress = new Map(state?.activityProgress?.map(item => [item.key, item.status]));
  const paused = path.availability === "maintenance" || state?.availability === "maintenance";
  return <ol className={styles.activityList} aria-label={unit.title}>
    {unit.activities?.map((activity, index) => {
      const target = { kind: "activity" as const, key: activity.key };
      const available = !!state && !paused && path.access === "enrolled" && authorizedMaintenanceTarget(state, target);
      const next = available && recommendedKey === activity.key && (state.nextAction.kind === "activity" || state.nextAction.kind === "remediate");
      const consumed = progress.get(activity.key);
      const done = consumed === "completed" || consumed === "dispensed";
      const blocked = false;
      const label = next ? "Siguiente" : consumed === "completed" ? "Completada" : consumed === "dispensed" ? "Ya cubierta"
        : paused ? "Pausada" : available ? ""
        : (!state && path.enrollmentId) || (state && !consumed) ? "Estado por cargar" : "";
      const Icon = activityIcons[activity.kind];
      return <li className={styles.activity} id={`actividad-${activity.key}`} tabIndex={-1} key={activity.key} data-current={next} data-done={done} data-blocked={blocked} data-available={available} aria-current={next ? "step" : undefined}>
        <span className={styles.stepMarker} aria-hidden>{next ? <ArrowRight size={16} /> : done ? <Check size={15} /> : index + 1}</span>
        <div className={styles.activityBody}><div className={styles.activityHeading}><span className={styles.activityTypeIcon} role="img" aria-label={activityFormats[activity.kind]} title={activityFormats[activity.kind]}><Icon size={19} aria-hidden /></span><strong>{activityTitle(activity, unit, false)}</strong>{!activity.required ? <span className={styles.optionalBadge}>Opcional</span> : null}{label ? <span className={styles.activityState} data-completed={!next && consumed === "completed"}>{label}</span> : null}</div>
          {available ? <RouteAction path={path} state={state} target={target} returnTo={returnTo} label={done ? "Practicar de nuevo" : "Abrir actividad"} showReason={false} appearance="secondary" /> : null}
        </div>
      </li>;
    })}
  </ol>;
}
