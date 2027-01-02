"use client";
import { useRef, useState } from "react";
import { ArrowCounterClockwise, CaretRight, Play } from "@phosphor-icons/react";
import { useRouter } from "next/navigation";
import { contextFromQuery, learningRouteHref, learningSessionHref, safeLearningOrigin } from "@/lib/learning-navigation";
import { actionLocation, resumedActivityLocation } from "./curriculum-model";
import { actionLabel, actionTarget, stateMatches, type V2Path, type V2State } from "./model";
import { createV2Launcher, V2RequestError } from "./client";
import styles from "./styles.module.css";
import { RouteReason } from "./route-reason";
import type { V2AttemptTarget } from "@cediah/contracts";

export type V2LaunchTarget = V2AttemptTarget;
/** A display offer is launchable only while it occurs in this server snapshot. */
export function authorizedMaintenanceTarget(state: V2State, target: V2LaunchTarget) {
  if (target.kind === "review") return false;
  const maintenance = state.maintenance;
  if (target.kind === "assessment") return !target.objectiveKey && maintenance?.diagnostic.assessmentKey === target.key;
  if (!maintenance?.activities.some(item => item.key === target.key)) return false;
  const progress = state.activityProgress ?? [];
  const item = progress.find(activity => activity.key === target.key);
  if (item?.status === "completed") return true;
  if (item?.status !== "pending") return false;
  const next = progress.find(activity => !activity.optional && activity.status === "pending");
  return !next || progress.indexOf(item) <= progress.indexOf(next);
}

export function RouteAction({ path, state, returnTo, target: offeredTarget, diagnostic, label, icon, showReason = true, appearance = "primary" }: { path: V2Path; state: V2State | null; returnTo?: string | null; target?: V2LaunchTarget; diagnostic?: boolean; label?: string; icon?: "repeat" | "play" | "next"; showReason?: boolean; appearance?: "primary" | "secondary" }) {
  const router = useRouter();
  const [transport] = useState(() => createV2Launcher());
  const inFlight = useRef(false);
  const [busy, setBusy] = useState(false), [message, setMessage] = useState("");
  const confirmed = stateMatches(path, state) ? state : null;
  const maintenance = path.availability === "maintenance" || confirmed?.availability === "maintenance";
  async function open() {
    if (inFlight.current || maintenance) return;
    inFlight.current = true; setBusy(true); setMessage("");
    try {
      if (!path.enrollmentId && path.access === "available") {
        const { state } = await transport.enroll(path.pathId);
        const assessment = state.maintenance?.diagnostic;
        const first = diagnostic ? assessment?.assessmentKey && assessment.status === "pending"
          ? { kind: "assessment" as const, key: assessment.assessmentKey } : null
          : actionTarget(state.nextAction);
        if (!first || state.pathVersionId !== path.pathVersionId) { router.refresh(); return; }
        const { attempt } = await transport.start(state, first);
        const location = actionLocation(path, state, first.key);
        router.push(learningSessionHref(attempt.attemptId, learningRouteHref(path.slug, {
          unit: location.unit?.key, objective: location.objective?.key, activity: location.activity?.key, origin: safeLearningOrigin(returnTo),
        })));
        return;
      }
      if (!confirmed) return;
      if (offeredTarget && !authorizedMaintenanceTarget(confirmed, offeredTarget)) return;
      const target = offeredTarget ?? actionTarget(confirmed.nextAction);
      const resumeId = !offeredTarget && (confirmed.nextAction.kind === "resume" ? confirmed.nextAction.key
        : confirmed.nextAction.kind === "review" ? confirmed.openReviewId : null);
      const result = resumeId
        ? await transport.resume(resumeId)
        : target ? await transport.start(confirmed, target) : null;
      if (!result) return;
      if (result.attempt.enrollmentId !== confirmed.enrollmentId || result.attempt.pathVersionId !== confirmed.pathVersionId) throw new Error("La sesión corresponde a otra versión. Actualiza la ruta.");
      const location = resumeId
        ? resumedActivityLocation(path, confirmed, result.attempt)
        : actionLocation(path, confirmed, target?.key ?? confirmed.nextAction.key, target?.kind === "assessment" ? target.objectiveKey : undefined);
      const current = window.location.pathname === `/aprendizaje/rutas/${path.slug}` ? contextFromQuery(Object.fromEntries(new URLSearchParams(window.location.search))) : {};
      const back = learningRouteHref(path.slug, { ...current, unit: location.unit?.key, objective: location.objective?.key,
        activity: location.activity?.key, origin: current.origin ?? safeLearningOrigin(returnTo) });
      router.push(learningSessionHref(result.attempt.attemptId, back));
    } catch (error) { setMessage(error instanceof V2RequestError ? error.message : "No pudimos confirmar la apertura de la actividad. Reintenta con conexión."); }
    finally { inFlight.current = false; setBusy(false); }
  }
  const canStart = !maintenance && !offeredTarget && path.access === "available" && !path.enrollmentId;
  const canContinue = !maintenance && path.access === "enrolled" && confirmed && (offeredTarget ? authorizedMaintenanceTarget(confirmed, offeredTarget) : ["activity", "resume"].includes(confirmed.nextAction.kind) && !!confirmed.nextAction.key);
  const Icon = icon === "repeat" ? ArrowCounterClockwise : icon === "play" ? Play : icon === "next" ? CaretRight : null;
  const text = busy ? "Preparando…" : label ?? (canStart ? "Comenzar ruta" : actionLabel(confirmed?.nextAction ?? null));
  return <div className={styles.action}>
    {confirmed && showReason ? <p><RouteReason reason={confirmed.nextAction.reason} timeZone={confirmed.maintenance?.timeZone} /></p> : null}
    {path.access === "revoked" ? <p role="alert">El acceso a esta ruta no está disponible. Tu historial se conserva.</p> : canStart || canContinue ? <button type="button" aria-label={Icon ? text : undefined} title={Icon ? text : undefined} disabled={busy} onClick={() => void open()} className={appearance === "secondary" ? "learning-secondary-button" : "learning-primary-button"}>{Icon ? <Icon aria-hidden size={20} weight={icon === "repeat" ? "bold" : icon === "play" ? "fill" : "regular"} /> : text}</button> : path.enrollmentId && !confirmed ? <div role="alert"><p>No pudimos cargar el estado confirmado.</p><a className="learning-secondary-button" href="">Reintentar estado</a></div> : null}
    {message ? <div role="alert"><p>{message}</p><button type="button" className="learning-secondary-button" onClick={() => router.refresh()}>Actualizar ruta</button></div> : null}
  </div>;
}
