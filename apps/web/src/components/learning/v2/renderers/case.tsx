"use client";

import type { ReactNode } from "react";
import type { V2PublicActivity } from "@cediah/contracts";
import styles from "../composition.module.css";

/** Runtime manifests contain the authorized child, with its current narrative in prompt. */
export function CaseRenderer({ activity, children }: { activity: V2PublicActivity; children?: ReactNode }) {
  return <section className={styles.caseStage} aria-label="Paso del caso progresivo">
    {activity.kind === "case" ? <><p className={styles.narrative}>{activity.payload.activeStage.narrative}</p><p role="status">No se pudo cargar la pregunta. Recarga para continuar.</p></> : children}
  </section>;
}
