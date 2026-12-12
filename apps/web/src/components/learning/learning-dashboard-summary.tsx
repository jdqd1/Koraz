import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowRight, CaretDown, CaretRight, Path } from "@phosphor-icons/react/dist/ssr";
import type { LearningHomeTask } from "@cediah/contracts";
import { LearningDashboardActivityDetails } from "./learning-dashboard-activity-details";
import { requiredActivityLabel, type RouteSummary } from "./route-summary";
import { covers } from "./v2/model";
import styles from "./learning-dashboard-routes.module.css";

function RecommendedTask({ task }: { task: LearningHomeTask }) {
  const label = task.kind === "resume" ? "Continuar actividad"
    : task.kind === "reinforcement" ? "Refuerzo sugerido"
    : task.kind === "explore" ? "Para explorar" : "Siguiente actividad";
  return <div className={styles.task}>
    <Link href={task.href}>
      <span>{task.title}{task.estimatedMinutes ? <small> · {task.estimatedMinutes} min</small> : null}</span>
      <strong>Ir a la actividad <ArrowRight size={16} aria-hidden /></strong>
    </Link>
    <LearningDashboardActivityDetails details={{ title: task.title, label, reason: task.reason, estimatedMinutes: task.estimatedMinutes, href: task.href }} />
  </div>;
}

export function LearningDashboardSummary({ title, href, cover, progress, percent, task, signals, children }: {
  title: string;
  href: string;
  cover?: keyof typeof covers;
  progress: RouteSummary | null;
  percent?: number;
  task?: LearningHomeTask;
  signals?: ReactNode;
  children?: ReactNode;
}) {
  return <article className={styles.card}>
    <h3>
      <Link className={styles.header} href={href} aria-label={`Abrir ruta ${title}`}>
        {cover ? <Image className={styles.cover} src={covers[cover]} alt="" width={52} height={52} />
          : <span className={styles.cover}><Path size={24} aria-hidden /></span>}
        <span>{title}</span>
        <CaretRight size={19} aria-hidden />
      </Link>
    </h3>
    {progress ? <>
      {progress.required > 0 ? <div className={styles.progress}>
        <div aria-hidden="true">
          <span>{progress.completed} de {progress.required} actividades</span>
          <strong>{percent ?? Math.round(progress.completed * 100 / progress.required)}%</strong>
        </div>
        <progress aria-label={requiredActivityLabel(progress)} value={progress.completed} max={progress.required} />
      </div> : null}
      {task ? <RecommendedTask task={task} /> : null}
      {children ? <details className={styles.details}>
        <summary>
          {signals}
          <span>{signals ? "Detalles" : "Detalles del progreso"} <CaretDown size={16} aria-hidden /></span>
        </summary>
        {children}
      </details> : null}
    </> : <p className={styles.notice} role="status">No pudimos cargar tu progreso.</p>}
  </article>;
}
