import type { ReactNode } from "react";
import Image from "next/image";
import Link from "next/link";
import { ArrowLeft, CaretDown } from "@phosphor-icons/react/dist/ssr";
import { covers } from "./v2/model";
import { safeLearningOrigin } from "@/lib/learning-navigation";
import styles from "./v2/path-screen.module.css";

export function LearningLocation({ href, label, title }: { href: string; label: string; title: string }) {
  return <header className={styles.nav}>
    <Link className={styles.back} href={href} aria-label={label}>
      <ArrowLeft aria-hidden size={20} />
    </Link>
    <h1>{title}</h1>
  </header>;
}

export function RouteBack({ origin, title }: { origin?: string | null; title: string }) {
  const back = safeLearningOrigin(origin);
  const label = back === "/dashboard" ? "Volver al inicio"
    : back === "/aprendizaje/repaso" ? "Volver al repaso" : "Volver a mis rutas";
  return <LearningLocation href={back ?? "/aprendizaje"} label={label} title={title} />;
}

export function RouteDetailLayout({ title, summary, topic, coverKey, unitCount, origin, overview, children, engine }: {
  title: string; summary: string; topic: string; coverKey: keyof typeof covers; unitCount: number;
  origin?: string | null; overview: ReactNode; children: ReactNode; engine: string;
}) {
  return <article className={`learning-main learning-path-detail ${styles.screen}`} data-engine-version={engine}>
    <RouteBack origin={origin} title={title} />
    <div className={styles.columns}>
      <div className={styles.overview}>
        <header className={styles.header}>
          <Image className={styles.cover} alt="" width={64} height={64} src={covers[coverKey]} />
          <details className={styles.about}>
            <summary>Acerca de esta ruta <CaretDown size={14} aria-hidden /></summary>
            <p><strong>{topic}</strong> · {unitCount} {unitCount === 1 ? "unidad" : "unidades"}</p>
            <p>{summary}</p>
          </details>
        </header>
        {overview}
      </div>
      <div className={styles.content}>{children}</div>
    </div>
  </article>;
}
