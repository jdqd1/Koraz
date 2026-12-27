"use client";
import Link from "next/link";
import { useRef, useState } from "react";
import { X, ArrowRight } from "@phosphor-icons/react";
import {
  LearningEnrollmentResponseSchema,
  learningOptionUnderReview,
  type MapLesson,
} from "@cediah/contracts";
import { useMapWorkspace } from "./map-provider";
import { buildMapHref } from "./map-route";
import { learningRouteHref } from "@/lib/learning-navigation";
import { useLearningActivityLauncher } from "../use-learning-activity-launcher";
import { MedicalMapIcon } from "./medical-map-icon";
import styles from "./learning-map.module.css";
export function LessonDetailPanel({
  lesson,
  onClose,
}: {
  lesson: MapLesson;
  onClose: () => void;
}) {
  const { client, level } = useMapWorkspace();
  const [busy, setBusy] = useState(false),
    [message, setMessage] = useState("");
  const lock = useRef(false),
    enrollmentKey = useRef<string | null>(null),
    launcher = useLearningActivityLauncher();
  async function start(stepId: string, optionId: string) {
    if (lock.current || launcher.busy || !level) return;
    lock.current = true;
    setBusy(true);
    setMessage("");
    try {
      const oldStep = lesson.activities.find((a) => a.id === stepId),
        oldOption = oldStep?.options.find((o) => o.id === optionId);
      if (!oldStep || !oldOption)
        throw new Error("Elige una actividad disponible.");
      let current = (await client.level(level.route)).selectedLesson;
      if (!current) throw new Error("La lección cambió o no está disponible.");
      if (current.enrollmentState !== "active") {
        enrollmentKey.current ??= crypto.randomUUID();
        const response = await fetch(
          current.enrollmentId
            ? `/api/guided-learning/enrollments/${current.enrollmentId}`
            : "/api/guided-learning/enrollments",
          {
            method: current.enrollmentId ? "PATCH" : "POST",
            headers: {
              "Content-Type": "application/json",
              "Idempotency-Key": enrollmentKey.current,
            },
            body: JSON.stringify(
              current.enrollmentId
                ? {
                    expectedVersion: current.enrollmentVersion,
                    status: "active",
                  }
                : { pathId: current.pathId },
            ),
          },
        );
        const parsed = LearningEnrollmentResponseSchema.safeParse(
          await response.json(),
        );
        if (!response.ok || !parsed.success)
          throw new Error("No pudimos confirmar la inscripción. Reintenta.");
        current = (await client.level(level.route)).selectedLesson;
        if (
          !current ||
          current.pathVersionId !== parsed.data.enrollment.pathVersionId
        )
          throw new Error(
            "La versión cambió. Actualiza la lección antes de comenzar.",
          );
      }
      const step = current.activities.find(
        (a) => a.stableKey === oldStep.stableKey,
      );
      const option = step?.options.find((o) => o.id === oldOption.id);
      if (!option)
        throw new Error("Esta alternativa cambió de versión. Elige de nuevo.");
      await launcher.launch(
        option.id,
        option.existingAttemptId,
        learningRouteHref(lesson.pathSlug, { unit: lesson.unitStableKey, activity: step?.id, origin: buildMapHref(level.route, true) }),
      );
    } catch (e) {
      setMessage(
        e instanceof Error ? e.message : "No pudimos comenzar. Reintenta.",
      );
    } finally {
      lock.current = false;
      setBusy(false);
    }
  }
  const recommended = lesson.activities.find(
    (a) => a.id === level?.nextActivity?.stepId,
  );
  const recommendedOption = recommended?.options.find(
    (o) => o.id === level?.nextActivity?.optionId && !learningOptionUnderReview(o.id),
  );
  const origin = level ? buildMapHref(level.route, true) : null;
  const { percentage, completedEssentialSteps, totalEssentialSteps } = lesson.progress;
  return <aside className={styles.panel} aria-label={`Lección ${lesson.title}`}>
    <header className={styles.panelHeader}>
      <div className={styles.panelIdentity}>
        <span className={styles.iconWell}><MedicalMapIcon iconKey="folder" /></span>
        <div className={styles.panelIdentityText}>
          <h2>{lesson.title}</h2>
          <span className={styles.percentage}>
            {percentage === null ? "Progreso no disponible" : `${percentage} %`}
            {completedEssentialSteps !== null && totalEssentialSteps !== null ? ` · ${completedEssentialSteps}/${totalEssentialSteps} esenciales` : null}
          </span>
        </div>
      </div>
      <button type="button" className={styles.iconButton} aria-label="Cerrar lección" onClick={onClose}><X size={18} aria-hidden /></button>
    </header>
    <div className={styles.panelScroll}>{lesson.description ? <p>{lesson.description}</p> : null}<p>{lesson.progress.status === "completed" ? "Unidad completada. Puedes consultar tus actividades en la ruta." : "Abre la ruta para ver sus objetivos, actividades y recursos."}</p></div>
    <footer className={styles.panelFooter}>
      <Link className={styles.primary} href={learningRouteHref(lesson.pathSlug, { unit: lesson.unitStableKey, origin })}>Abrir ruta <ArrowRight size={18} aria-hidden /></Link>
      {recommended && recommendedOption ? <><p>Siguiente actividad de esta unidad: {recommended.title}</p><button type="button" className={styles.button} disabled={busy || launcher.busy} onClick={() => void start(recommended.id, recommendedOption.id)}>{busy || launcher.busy ? "Preparando…" : recommendedOption.existingAttemptId ? "Retomar actividad" : "Comenzar actividad"}<ArrowRight size={18} aria-hidden /></button></> : null}
      <p role="status">{message || launcher.message}</p>
    </footer>
  </aside>;
}
