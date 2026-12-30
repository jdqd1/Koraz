import Link from "next/link";
import Image from "next/image";
import { CaretRight } from "@phosphor-icons/react/dist/ssr";
import { covers, isV2Card, routeHref, stateMatches, type RouteCard, type V2State } from "./v2/model";
import { V2PathStatus } from "./v2/path-card";
import styles from "./catalog.module.css";

export function LearningPathCard({ path, v2State = null, origin }: { origin?: string; path: RouteCard; v2State?: V2State | null }) {
  const modern = isV2Card(path);
  const state = modern && stateMatches(path, v2State) ? v2State : null;
  const resume = state?.nextAction.kind === "resume";
  const topic = origin?.includes("?materia=") ? "" : path.location ? [path.location.subject, path.location.topic].join(" · ") : modern ? path.topicLabel : path.topic.title;
  return <Link prefetch={false} className={styles.row} aria-label={`Abrir ruta ${path.title}`}
    href={routeHref(path.slug, resume ? state.nextActionContext?.unitKey ?? undefined : undefined, origin)}
    data-engine-version={modern ? "guided-v2" : "guided-v1"}>
    <Image width={54} height={54} alt="" src={covers[path.coverKey]} />
    <div>
      <h2>{path.title}</h2>
      <span>{topic && topic !== path.title ? topic + " · " : ""}{path.unitCount} {path.unitCount === 1 ? "unidad" : "unidades"}
        {!modern && path.estimatedMinutes > 0 && ` · ${path.estimatedMinutes} min aprox.`}</span>
    </div>
    {modern ? <V2PathStatus path={path} state={state} /> :
      <span>{!path.enrollment ? "Comenzar" : path.enrollment.completedAt ? "Completada" : path.enrollment.status === "paused" ? "Pausada" : path.enrollment.status === "archived" ? "Archivada" : "Continuar"}</span>}
    <CaretRight aria-hidden size={18} />
  </Link>;
}
