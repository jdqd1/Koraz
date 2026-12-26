import Link from "next/link";
import { ArrowRight, CheckCircle, ClockCounterClockwise } from "@phosphor-icons/react/dist/ssr";
import type { LearningHome } from "@cediah/contracts";
import styles from "../study-home.module.css";

export function LearningDashboardReview({ available, home }: {
  available: boolean;
  home: LearningHome | null;
}) {
  const due = available && home ? home.counts.dueReviews : null;
  return (
    <section aria-labelledby="dashboard-review-title">
      <div className="section-heading-row">
        <h2 id="dashboard-review-title">Repaso</h2>
      </div>
      <article className={styles.review}>
        <div className={styles.summary}>
          <span className={styles.icon}>
            {due === 0 ? <CheckCircle aria-hidden size={26} weight="duotone" />
              : <ClockCounterClockwise aria-hidden size={24} />}
          </span>
          <div>
            <strong>Preguntas y tarjetas</strong>
            <small>{due === null ? "Consulta tus pendientes en el centro de repaso."
              : due === 0 ? "Sin repasos pendientes aquí"
              : due === 1 ? "1 repaso pendiente" : `${due} repasos pendientes`}</small>
          </div>
        </div>
        <Link href="/aprendizaje/repaso">
          {due ? "Ver repasos pendientes" : "Ir al centro de repaso"} <ArrowRight aria-hidden size={18} />
        </Link>
      </article>
    </section>
  );
}
