import type { ReactNode } from "react";
import { CaretDown } from "@phosphor-icons/react/dist/ssr";
import styles from "./maintenance.module.css";

export function MaintenanceSection({ inline, label, heading, open, children }: {
  inline?: boolean; label: string; heading: ReactNode; open?: boolean; children: ReactNode;
}) {
  if (inline) return <section className={`${styles.panel} ${styles.inline}`} aria-label={label}>
    {heading ? <div className={styles.inlineHeading}>{heading}</div> : null}
    {children}
  </section>;
  return <details className={`${styles.panel} ${styles.disclosure}`} aria-label={label} open={open}>
    <summary>{heading}<CaretDown className={styles.caret} size={18} aria-hidden /></summary>
    <div className={styles.panelBody}>{children}</div>
  </details>;
}
