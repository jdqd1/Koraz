import Link from "next/link";
import { ArrowRight, BookOpen, CaretRight } from "@phosphor-icons/react/dist/ssr";
import type { ContentItem, LearningHome, Subject } from "@cediah/contracts";
import { publishedContentHref } from "@/lib/content-navigation";
import { newestContentFirst } from "@/lib/content-order";
import styles from "./study-home.module.css";
import { AppShell } from "./app-shell";
import { LearningDashboardReview } from "./learning/learning-dashboard-review";
import { LearningDashboardRoutes } from "./learning/learning-dashboard-routes";
import type { LearningOverview } from "@/lib/server/learning-overview";

type Guide = Extract<ContentItem, { kind: "guide" }>;

function guideSubject(guide: Guide, subjects: Subject[]) {
  return subjects.find((subject) => guide.subjectIds.includes(subject.id))?.name ?? "Sin materia";
}

function GuideCard({ guide, subject }: { guide: Guide; subject: string }) {
  return (
    <li>
      <Link className={styles.guide} href={publishedContentHref(guide)}>
        <span className={styles.icon}><BookOpen size={22} aria-hidden /></span>
        <span>
          <strong>{guide.title}</strong>
          <small>{subject}</small>
        </span>
        <CaretRight size={18} aria-hidden />
      </Link>
    </li>
  );
}

export function DashboardScreen({
  available,
  recentItems = [],
  subjects = [],
  lastReadGuide = null,
  isAdministrator = false,
  guidedLearningEnabled = false,
  learningHome = null,
  learningHomeAvailable = false,
  learningOverview = null,
  viewer,
}: {
  available: boolean;
  recentItems?: ContentItem[];
  subjects?: Subject[];
  lastReadGuide?: ContentItem | null;
  lastReadAvailable?: boolean;
  isAdministrator?: boolean;
  guidedLearningEnabled?: boolean;
  learningHome?: LearningHome | null;
  learningHomeAvailable?: boolean;
  learningOverview?: LearningOverview | null;
  viewer?: { email: string };
}) {
  const recentGuides = recentItems
    .filter((item): item is Guide => item.kind === "guide")
    .sort(newestContentFirst)
    .slice(0, 5);
  const resumeGuide = lastReadGuide?.kind === "guide" ? lastReadGuide : null;

  return (
    <AppShell
      activeKey="dashboard"
      isAdministrator={isAdministrator}
      viewer={viewer}
      headerTitle=""
      guidedLearningEnabled={guidedLearningEnabled}
      mainClassName="dashboard-main dashboard-study-home"
    >
      <h1 className="sr-only">Inicio</h1>
      <div className={styles.home}>
        <section className={styles.reading} aria-labelledby="dashboard-resume-title">
          <h2 id="dashboard-resume-title" className="sr-only">Seguir leyendo</h2>
          <Link className={styles.banner} href={resumeGuide ? publishedContentHref(resumeGuide) : "/guias"}>
            <span className={styles.meta}>
              <BookOpen size={19} aria-hidden />
              {resumeGuide ? <>Seguir leyendo <span aria-hidden>·</span> {guideSubject(resumeGuide, subjects)}</> : "Guías de estudio"}
            </span>
            <strong>{resumeGuide?.title ?? "Elige tu primera lectura"}</strong>
            <span className={styles.action}>
              {resumeGuide ? "Continuar lectura" : "Explorar guías"} <ArrowRight size={18} aria-hidden />
            </span>
          </Link>
        </section>
        {guidedLearningEnabled && (
          <div className={styles.study}>
            <LearningDashboardRoutes home={learningHomeAvailable ? learningHome : null} overview={learningOverview} />
            <LearningDashboardReview available={learningHomeAvailable} home={learningHome} />
          </div>
        )}
        <section className={styles.recent} aria-labelledby="recent-title">
          <div className="section-heading-row">
            <h2 id="recent-title">Guías recientes</h2>
            <Link href="/guias">Ver todas <ArrowRight aria-hidden="true" size={17} /></Link>
          </div>
          {recentGuides.length > 0 ? (
            <ol className={styles.guides}>
              {recentGuides.map((guide) => <GuideCard key={guide.id} guide={guide} subject={guideSubject(guide, subjects)} />)}
            </ol>
          ) : (
            <div className="dynamic-empty-state" role="status">
              <BookOpen size={30} aria-hidden="true" />
              <div>
                <strong>{available ? "Aún no hay guías publicadas." : "No pudimos cargar las guías."}</strong>
                <span>{available ? "Las nuevas guías aparecerán aquí." : "Intenta actualizar en unos minutos."}</span>
              </div>
            </div>
          )}
        </section>
      </div>

    </AppShell>
  );
}
