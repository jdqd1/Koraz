import Link from "next/link";
import { LearningLocation } from "./route-detail-layout";
import type { LearningHome } from "@cediah/contracts";
import { ReviewLauncher } from "./review-launcher";
import styles from "./review-center.module.css";

export function ReviewCenter({ home, minutes }: {
  home: LearningHome | null; minutes: 5 | 10 | 20;
}) {
  const openReview = home?.tasks.find(task => task.kind === "resume" && task.key.startsWith("review-session:"));
  return <main className={`learning-main ${styles.screen}`}>
    <LearningLocation href="/flashcards" label="Volver a Flashcards" title="Repasos pendientes" />
    <section className={styles.block} aria-label="Preguntas y tarjetas">
      <h2>Preguntas y tarjetas</h2>
      {home ? <>
        <p>{home.counts.dueReviews} {home.counts.dueReviews === 1 ? "ítem pendiente" : "ítems pendientes"}: preguntas o tarjetas.</p>
        {openReview ? <><p>Hay una sesión de repaso abierta. Retómala para continuar donde la dejaste.</p><Link className="learning-primary-button" href={openReview.href}>Retomar repaso</Link></>
          : home.counts.dueReviews > 0 ? <ReviewLauncher minutes={minutes} embedded dueCount={home.counts.dueReviews} />
            : <p>No hay ítems disponibles para repasar ahora. Puedes continuar con otra actividad.</p>}
      </> : <p role="alert">No pudimos consultar las preguntas y tarjetas pendientes. Reintenta para ver su estado.</p>}
    </section>
    <nav className={styles.actions} aria-label="Opciones del centro de repaso"><form action="/aprendizaje/repaso" method="get"><input type="hidden" name="minutos" value={minutes} /><button type="submit" className="learning-secondary-button">Actualizar repasos</button></form><Link href="/aprendizaje">Continuar aprendiendo</Link></nav>
  </main>;
}
