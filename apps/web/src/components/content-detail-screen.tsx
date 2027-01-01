"use client";

import Link from "next/link";
import {
  ArrowsInSimple,
  ArrowsOutSimple,
  BookOpen,
  CaretDown,
  CaretLeft,
  CaretRight,
  Lightning, NotePencil, BookmarkSimple,
  CheckCircle,
  ClipboardText,
  Compass,
  DownloadSimple,
  Highlighter,
  Lightbulb,
  ListBullets,
  Play,
  Star,
  TextAa,
} from "@phosphor-icons/react";
import type { ContentItem, LearningLibraryOption } from "@cediah/contracts";
import { createPortal } from "react-dom";
import {
  type CSSProperties,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { extractGuideOutline, numberGuideOutline, sectionsToRichTextDocument, type NumberedGuideOutlineItem } from "@/lib/guide-document";
import {
  extractGuideKeyPoints,
  mergeGuideKeyPoints,
} from "@/lib/guide-key-points";
import { normalizeMarkdownHighlights } from "@/lib/guide-markdown";
import { questionAnswer } from "@/lib/question-answer";
import { useGuideOutline, useRevealOutlineEntry } from "@/lib/use-guide-outline";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import { GuideCardDialog, GuideCards } from "./flashcards/study";
import { GuideQuizModal } from "./guide-quiz-modal";
import { useContentView } from "@/lib/use-content-view";
import { contentKindLabel } from "@/lib/content-navigation";
import { GuideNotes } from "./guide-notes";
import { AppShell, useReaderSidebar } from "./app-shell";
import { IconBackLink } from "./compact-navigation";
import { RichTextRenderer } from "./rich-text-renderer";

export function ContentDetailScreen({
  guidedActivities = [],
  item,
  isAdministrator = false,
  returnHref,
  returnLabel,
  trackView = true,
}: {
  guidedActivities?: LearningLibraryOption[];
  item: ContentItem;
  isAdministrator?: boolean;
  returnHref?: string;
  returnLabel?: string;
  trackView?: boolean;
}) {
  useContentView(trackView && item.status === "published" ? item.id : null, {
    delayMs: item.kind === "guide" ? 0 : 4_000,
  });
  const isGuideView = item.kind === "guide";
  const sectionLabel = isGuideView ? "Guías" : contentKindLabel(item.kind);
  const defaultBackHref = isGuideView ? "/guias" : "/asignaturas";
  const backHref = returnHref ?? defaultBackHref;
  const backLabel = returnLabel ?? (isGuideView ? "Volver a guías" : "Volver a materias");
  return (
    <AppShell
      activeKey={isGuideView ? "guides" : item.kind === "topic" ? "subjects" : item.kind}
      headerTitle={sectionLabel}
      isAdministrator={isAdministrator}
      mainClassName="content-detail-main"
    >
      <article className="published-content">
        {!isGuideView && <header className="published-content-header">
          <nav aria-label={backLabel} className="published-content-flow-navigation">
            <IconBackLink className="published-content-back" href={backHref} label={backLabel} />
          </nav>
          <div className="published-guide-title-row">
            <h2>{item.title}</h2>
          </div>
        </header>}
        {guidedActivities.length > 0 ? (
          <aside aria-label="Práctica con seguimiento" className="guided-library-options">
            <div>
              <strong>Esta actividad está en tu ruta</strong>
              <span>Si la haces desde allí, el servidor guardará respuestas y avance. También puedes seguir usando este material libremente.</span>
            </div>
            <nav aria-label="Rutas que incluyen esta actividad">
              {guidedActivities.map((activity) => (
                <Link href={activity.href} key={activity.optionId}>
                  <span>{activity.label}</span>
                  <small>{activity.pathTitle} · {activity.stepTitle}</small>
                </Link>
              ))}
            </nav>
          </aside>
        ) : null}
        <ContentBody item={item} back={<IconBackLink href={backHref} label={backLabel} />} />
      </article>
    </AppShell>
  );
}

function ContentBody({
  item, back,
}: {
  back: ReactNode;
  item: ContentItem;
}) {
  useReaderSidebar(item.kind === "guide" ? item.id : null);
  if (item.kind === "guide") {
    return <PublishedGuideReader key={item.id} back={back} sourceId={item.status === "published" ? item.id : undefined} asset={item.asset} content={item.content} title={item.title} />;
  }


  if (item.kind === "quiz") return <QuizBody item={item} />;
  if (item.kind === "flashcards") return <GuideCards key={item.id} sourceId={item.status === "published" ? item.id : undefined} cards={item.content.cards} />;

  return (
    <section className="published-topic">
      <Compass size={36} />
      {item.content.introduction.split(/\n{2,}/).map((paragraph) => (
        <p key={paragraph}>{paragraph}</p>
      ))}
      {item.content.objectives.length > 0 && (
        <div>
          <h3>Objetivos de aprendizaje</h3>
          <ul>
            {item.content.objectives.map((objective) => (
              <li key={objective}><CheckCircle size={19} />{objective}</li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
}

type GuideItem = Extract<ContentItem, { kind: "guide" }>;
type QuizQuestion = Extract<ContentItem, { kind: "quiz" }>["content"]["questions"][number];
type OutlineNode = { item: NumberedGuideOutlineItem; children: OutlineNode[] };

function buildOutlineTree(items: readonly NumberedGuideOutlineItem[]): OutlineNode[] {
  const roots: OutlineNode[] = [];
  const parents: OutlineNode[] = [];
  for (const item of items) {
    const node: OutlineNode = { item, children: [] };
    let parent = parents.at(-1);
    while (parent && parent.item.displayLevel >= item.displayLevel) {
      parents.pop();
      parent = parents.at(-1);
    }
    if (parent) parent.children.push(node);
    else roots.push(node);
    parents.push(node);
  }
  return roots;
}

export function PublishedGuideReader({
  back,
  sourceId,
  asset,
  content,
  title,
}: {
  back: ReactNode;
  sourceId?: string;
  asset?: GuideItem["asset"];
  content: GuideItem["content"];
  title: string;
}) {
  const guideDocument = useMemo(
    () => normalizeMarkdownHighlights(content.document ?? sectionsToRichTextDocument(content.sections)),
    [content.document, content.sections],
  );
  const outline = useMemo(() => extractGuideOutline(guideDocument), [guideDocument]);
  const numberedOutline = useMemo(() => numberGuideOutline(outline), [outline]);
  const outlineTree = useMemo(() => buildOutlineTree(numberedOutline), [numberedOutline]);
  const studyKeyPoints = useMemo(
    () => mergeGuideKeyPoints(content.keyPoints, extractGuideKeyPoints(guideDocument)),
    [content.keyPoints, guideDocument],
  );
  const articleRef = useRef<HTMLElement>(null);
  const [fontScale, setFontScale] = useState(100);
  const [highlightImportant, setHighlightImportant] = useState(false);
  const [headerHidden, setHeaderHidden] = useState(false);
  useEffect(() => {
    let previous = window.scrollY;
    function onScroll() {
      const y = Math.max(0, window.scrollY);
      if (y > 0 && Math.abs(y - previous) < 6) return;
      setHeaderHidden(y > 0 && y > previous);
      previous = y;
    }
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);
  const [outlineVisible, setOutlineExpanded] = useState(false);
  const [expandedHeadingIds, setExpandedHeadingIds] = useState<Set<string>>(() => new Set());
  const [supportVisible, setSupportExpanded] = useState(false);
  const [pointsExpanded, setPointsExpanded] = useState(false);
  const [supportWide, setSupportWide] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [mobileDrawer, setMobileDrawer] = useState<"outline" | "support" | null>(null);
  useEffect(() => {
    if (!mobileDrawer) return;
    const mobile = window.matchMedia("(max-width: 760px)");
    const close = () => setMobileDrawer(null);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    mobile.addEventListener("change", close);
    window.addEventListener("keydown", onKey);
    return () => {
      mobile.removeEventListener("change", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [mobileDrawer]);
  const [studyModal, setStudyModal] = useState<"quiz" | "flashcards" | null>(null);
  const outlineExpanded = outlineVisible || mobileDrawer === "outline";
  const supportExpanded = supportVisible || mobileDrawer === "support";
  const outlineLinksRef = useRef<HTMLDivElement | null>(null);
  const mobileSupportButtonRef = useRef<HTMLButtonElement>(null);
  const drawerActionTimerRef = useRef<number | null>(null);
  useBodyScrollLock(mobileDrawer !== null || studyModal !== null);
  const { active, jump } = useGuideOutline(articleRef, outline);
  const headingHighlightTimerRef = useRef<number | null>(null);
  const highlightedHeadingRef = useRef<HTMLElement | null>(null);
  // Keep the closest visible ancestor shaded when a branch is folded.
  let ancestor = numberedOutline[active];
  let visibleActiveHeadingId = ancestor?.id;
  for (let i = active - 1; ancestor && ancestor.displayLevel > 1 && i >= 0; i--) {
    const candidate = numberedOutline[i];
    if (!candidate || candidate.displayLevel >= ancestor.displayLevel) continue;
    ancestor = candidate;
    if (!expandedHeadingIds.has(ancestor.id)) visibleActiveHeadingId = ancestor.id;
  }
  useRevealOutlineEntry(outlineLinksRef, visibleActiveHeadingId, outlineExpanded, mobileDrawer === "outline");
  const hasGuideContent = content.document !== null || content.sections.length > 0;
  const readerStyle = {
    "--reader-font-size": `${(0.91 * fontScale / 100).toFixed(3)}rem`,
  } as CSSProperties;

  function launchStudy(mode: "quiz" | "flashcards") {
    // The drawer closes when practice starts; return focus to its visible trigger.
    if (mobileDrawer === "support") mobileSupportButtonRef.current?.focus({ preventScroll: true });
    setMobileDrawer(null);
    setStudyModal(mode);
  }

  useEffect(
    () => () => {
      if (drawerActionTimerRef.current !== null) window.clearTimeout(drawerActionTimerRef.current);
      if (headingHighlightTimerRef.current !== null) window.clearTimeout(headingHighlightTimerRef.current);
      highlightedHeadingRef.current?.classList.remove("is-navigation-target");
    },
    [],
  );

  function runAfterClosingDrawer(action: () => void) {
    setMobileDrawer(null);
    if (drawerActionTimerRef.current !== null) window.clearTimeout(drawerActionTimerRef.current);
    // The scroll lock restores the saved page position during effect cleanup.
    // Run the requested jump just after that restoration has completed.
    drawerActionTimerRef.current = window.setTimeout(() => {
      drawerActionTimerRef.current = null;
      window.requestAnimationFrame(action);
    }, 80);
  }

  function goToHeading(index: number) {
    const beginNavigation = () => {
      const target = jump(index);
      if (!target) return;
      if (headingHighlightTimerRef.current !== null) window.clearTimeout(headingHighlightTimerRef.current);
      highlightedHeadingRef.current?.classList.remove("is-navigation-target");
      highlightedHeadingRef.current = target;
      target.classList.add("is-navigation-target");
      headingHighlightTimerRef.current = window.setTimeout(() => {
        target.classList.remove("is-navigation-target");
        highlightedHeadingRef.current = null;
      }, 1500);
    };

    if (window.matchMedia("(max-width: 760px)").matches && mobileDrawer) {
      runAfterClosingDrawer(beginNavigation);
    } else beginNavigation();
  }

  function toggleFavorite() {
    setFavorite((current) => !current);
  }

  function toggleOutlinePanel() {
    if (window.matchMedia("(max-width: 760px)").matches) {
      setMobileDrawer((current) => (current === "outline" ? null : "outline"));
      return;
    }
    setOutlineExpanded((current) => !current);
  }

  function toggleHeading(id: string) {
    setExpandedHeadingIds((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  }

  function renderOutlineNodes(nodes: OutlineNode[]): ReactNode {
    return <ul className="outline-tree">
      {nodes.map(({ item, children }) => {
        const hasChildren = children.length > 0;
        const expanded = expandedHeadingIds.has(item.id);
        return <li className={`outline-node is-level-${item.displayLevel}`} key={item.id}>
          <div className="outline-node-row">
            <a
              aria-current={visibleActiveHeadingId === item.id ? "location" : undefined}
              className={visibleActiveHeadingId === item.id ? "is-active" : ""}
              href={`#${item.id}`}
              aria-controls={hasChildren ? `outline-children-${item.id}` : undefined}
              aria-expanded={hasChildren ? expanded : undefined}
              onClick={(event) => {
                event.preventDefault();
                if (hasChildren) toggleHeading(item.id);
                goToHeading(item.index);
              }}
            >
              <span>{item.label}</span>
              {hasChildren && <CaretDown aria-hidden="true" size={16} />}
            </a>
          </div>
          {hasChildren && <div aria-hidden={!expanded} inert={!expanded} id={`outline-children-${item.id}`} className={"outline-node-children" + (expanded ? " is-expanded" : "")}>{renderOutlineNodes(children)}</div>}
        </li>;
      })}
    </ul>;
  }

  function toggleSupportPanel() {
    if (window.matchMedia("(max-width: 760px)").matches) {
      setMobileDrawer((current) => (current === "support" ? null : "support"));
      return;
    }
    setSupportExpanded((current) => !current);
  }

  return (
    <div
      className={`published-rich-guide-reader${highlightImportant ? " is-highlighting" : ""}`}
      data-header-hidden={headerHidden || undefined}
      style={readerStyle}
    >
      <header className="reading-header">
        <div className="reading-title">{back}<h2>{title}</h2></div>
        <button
          aria-label="Resaltar lo importante"
          aria-pressed={highlightImportant}
          className="published-reader-toggle"
          type="button"
          onClick={() => setHighlightImportant((current) => !current)}
        >
          <Highlighter aria-hidden="true" size={18} />
          <span>Resaltar lo importante</span>
          <span aria-hidden="true" className="published-reader-switch" />
        </button>
        <div className="reading-size" role="group" aria-label="Tamaño de texto">
          <span aria-hidden="true" className="published-reader-tool-title" title="Tamaño de texto">
            <TextAa aria-hidden="true" size={17} />
          </span>
          <span className="reading-scale">
            <button
              aria-label="Reducir tamaño de texto"
              disabled={fontScale <= 90}
              type="button"
              onClick={() => setFontScale((current) => Math.max(90, current - 10))}
            >
              A−
            </button>
            <output aria-live="polite">{fontScale}%</output>
            <button
              aria-label="Aumentar tamaño de texto"
              disabled={fontScale >= 130}
              type="button"
              onClick={() => setFontScale((current) => Math.min(130, current + 10))}
            >
              A+
            </button>
          </span>
        </div>

        <button className="reading-favorite"
          aria-pressed={favorite}
          aria-label="Favorito"
          title="Marcar durante esta lectura"
          type="button"
          onClick={toggleFavorite}
        >
          <Star aria-hidden="true" size={18} weight={favorite ? "fill" : "regular"} />
          <span>Favorito</span>
        </button>
      </header>

      <section className="published-reader-mobile-toolbar" aria-label="Herramientas de lectura móvil">

        <div className="published-reader-mobile-toolbar-row">
          <button
            aria-controls="published-guide-outline-links"
            aria-expanded={mobileDrawer === "outline"}
            aria-label="Abrir índice"
            className="published-reader-mobile-side-button"
            type="button"
            onClick={toggleOutlinePanel}
          >
            <ListBullets aria-hidden="true" size={19} />
            <span>Índice</span>
          </button>

          <button
            aria-controls="published-guide-support-content"
            aria-expanded={mobileDrawer === "support"}
            aria-label="Abrir recursos de estudio"
            className="published-reader-mobile-side-button"
            ref={mobileSupportButtonRef}
            type="button"
            onClick={toggleSupportPanel}
          >
            <BookOpen aria-hidden="true" size={19} />
            <span>Recursos</span>
          </button>
        </div>
      </section>

      {mobileDrawer && (
        <button
          aria-label="Cerrar panel lateral"
          className="published-reader-drawer-backdrop"
          type="button"
          onClick={() => setMobileDrawer(null)}
        />
      )}

      <div
        className={`published-rich-guide-layout${outlineExpanded ? "" : " is-outline-collapsed"}${supportExpanded ? "" : " is-support-collapsed"}${supportWide ? " is-support-wide" : ""}`}
      >
        <nav
          className={"published-rich-guide-outline" + (outlineExpanded ? "" : " is-collapsed") + (mobileDrawer === "outline" ? " is-mobile-open" : "")}
          aria-label="Índice de la guía"
        >
          <div className="published-rich-guide-outline-heading">
            <span>
              <strong>Índice de la guía</strong>
            </span>
            <button
              aria-controls="published-guide-outline-links"
              aria-expanded={outlineExpanded}
              aria-label={outlineExpanded ? "Contraer índice de la guía" : "Expandir índice de la guía"}
              className="published-rich-guide-outline-toggle"
              title={outlineExpanded ? "Contraer índice" : "Expandir índice"}
              type="button"
              onClick={toggleOutlinePanel}
            >
            {outlineExpanded ? (
              <CaretLeft aria-hidden="true" className="published-rich-guide-outline-caret" size={17} />
            ) : (
              <><ListBullets aria-hidden="true" size={17} /><CaretRight aria-hidden="true" size={14} /></>
            )}
            </button>
          </div>
          <div
            className="published-rich-guide-outline-content"
            hidden={!outlineExpanded}
            id="published-guide-outline-links"
            ref={outlineLinksRef}
          >
            <div className="published-rich-guide-outline-links">
              {renderOutlineNodes(outlineTree)}
              {outline.length === 0 && (
                <p className="published-rich-guide-outline-empty">La guía no contiene apartados.</p>
              )}
            </div>
            {asset?.downloadUrl && (
              <a className="published-rich-guide-download" href={asset.downloadUrl}>
                <DownloadSimple aria-hidden="true" size={18} />
                <span>Descargar guía</span>
              </a>
            )}
          </div>
        </nav>

        <section ref={articleRef} className="published-rich-guide-article" aria-label="Contenido de la guía">
        {hasGuideContent ? (
          <RichTextRenderer document={guideDocument} />
        ) : asset?.downloadUrl ? (
          <div className="published-asset-callout">
            <BookOpen size={38} />
            <h3>Esta guía está disponible como documento.</h3>
            <a href={asset.downloadUrl}>
              <DownloadSimple size={19} /> Abrir {asset.fileName}
            </a>
          </div>
        ) : (
          <div className="published-rich-guide-empty">
            <BookOpen aria-hidden="true" size={34} />
            <h3>El contenido de esta guía aún no está disponible.</h3>
          </div>
        )}
        </section>

        <aside
          className={"published-rich-guide-support" + (supportExpanded ? "" : " is-collapsed") + (mobileDrawer === "support" ? " is-mobile-open" : "")}
          aria-label="Recursos de estudio"
        >
          <div className="published-rich-guide-support-heading">
            <span>
              <BookOpen aria-hidden="true" size={18} />
              <strong>Recursos de estudio</strong>
            </span>
            <button
              aria-label={supportWide ? "Restaurar tamaño de recursos" : "Ampliar recursos de estudio"}
              aria-pressed={supportWide}
              className="published-rich-guide-support-expand"
              title={supportWide ? "Restaurar tamaño" : "Ampliar recursos"}
              type="button"
              onClick={() => setSupportWide((current) => !current)}
            >
              {supportWide ? <ArrowsInSimple aria-hidden="true" size={16} /> : <ArrowsOutSimple aria-hidden="true" size={16} />}
            </button>
            <button
              aria-controls="published-guide-support-content"
              aria-expanded={supportExpanded}
              aria-label={supportExpanded ? "Contraer recursos de estudio" : "Expandir recursos de estudio"}
              className="published-rich-guide-support-toggle"
              title={supportExpanded ? "Contraer recursos" : "Expandir recursos"}
              type="button"
              onClick={toggleSupportPanel}
            >
            {supportExpanded ? (
              <CaretRight aria-hidden="true" className="published-rich-guide-support-caret" size={17} />
            ) : (
              <><CaretLeft aria-hidden="true" size={14} /><BookOpen aria-hidden="true" size={17} /></>
            )}
            </button>
          </div>
          <div
            className="published-rich-guide-support-content"
            hidden={!supportExpanded}
            id="published-guide-support-content"
          >
            <div className="published-rich-guide-support-grid">
              {studyKeyPoints.length > 0 && <section className="published-rich-guide-resource published-rich-guide-resource-key-points">
                <button
                  aria-controls="published-guide-key-points"
                  aria-expanded={pointsExpanded}
                  className="published-rich-guide-resource-trigger"
                  onClick={() => setPointsExpanded((expanded) => !expanded)}
                  type="button"
                >
                  <span className="published-rich-guide-resource-icon"><Lightbulb aria-hidden="true" size={20} /></span>
                  <strong>Puntos clave <small>{studyKeyPoints.length} {studyKeyPoints.length === 1 ? "punto clave" : "puntos clave"}</small></strong>
                  <CaretDown aria-hidden="true" className="published-rich-guide-resource-caret" size={17} />
                </button>
                <div hidden={!pointsExpanded} id="published-guide-key-points">
                  <ul className="published-rich-guide-key-points">
                    {studyKeyPoints.map((point) => <li key={point}><Lightbulb aria-hidden="true" size={16} />{point}</li>)}
                  </ul>
                </div>
              </section>}
              <GuideNotes sourceId={sourceId} />
              {(["quiz", "flashcards"] as const).map((mode) => {
                const isQuiz = mode === "quiz";
                const count = isQuiz ? content.quiz.questions.length : content.cards?.length ?? 0;
                if (!count) return null;
                const Icon = isQuiz ? NotePencil : Lightning;
                const unit = isQuiz ? "pregunta" : "flashcard";
                return (
                  <button
                    aria-haspopup="dialog"
                    className={`published-rich-guide-resource-trigger published-rich-guide-resource-${mode}`}
                    key={mode}
                    onClick={() => launchStudy(mode)}
                    type="button"
                  >
                    <span className="published-rich-guide-resource-icon"><Icon aria-hidden="true" size={20} /></span>
                    <strong>{isQuiz ? "Cuestionario" : "Flashcards"} <small>{count} {unit}{count === 1 ? "" : "s"}</small></strong>
                    <span className="reading-practice">
                      {isQuiz ? <><Play size={14} /> Iniciar</> : <><BookmarkSimple size={14} /> Guardar</>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </aside>
      </div>
      {studyModal && createPortal(
        studyModal === "quiz" ? (
          <GuideQuizModal onClose={() => setStudyModal(null)} questions={content.quiz.questions} returnLabel="Volver a la guía" title={title} />
        ) : (
          <GuideCardDialog onClose={() => setStudyModal(null)} cards={content.cards ?? []} sourceId={sourceId} title={title} />
        ),
        document.body,
      )}
    </div>
  );
}

function QuizBody({
  item,
}: {
  item: ContentItem & { kind: "quiz" };
}) {
  const [practicing, setPracticing] = useState(false);
  useBodyScrollLock(practicing);
  return <section className="published-question-answer">
    <h3>Práctica libre</h3><p>El resultado dura hasta cerrar esta práctica. No suma XP ni programa repasos. Para guardar el avance de una ruta, abre su actividad guiada.</p>
    <button className="learning-primary-button" disabled={!item.content.questions.length} type="button" onClick={() => setPracticing(true)}>Practicar cuestionario</button>
    <details><summary>Consultar preguntas y respuestas</summary><QuestionAnswerCards questions={item.content.questions} /></details>
    {practicing ? createPortal(<GuideQuizModal questions={item.content.questions} title={item.title} returnLabel="Volver al cuestionario" onClose={() => setPracticing(false)} />, document.body) : null}
  </section>;
}

function QuestionAnswerCards({ questions }: { questions: QuizQuestion[] }) {
  return (
    <section className="published-question-answer">
      <div className="published-tool-heading">
        <ClipboardText size={34} />
        <div>
          <h3>Cuestionario</h3>
          <p>{questions.length} {questions.length === 1 ? "pregunta" : "preguntas"} de repaso</p>
        </div>
      </div>
      <div className="published-question-answer-list">
        {questions.map((question, questionIndex) => (
          <article className="published-question-answer-card" key={`${question.prompt}-${questionIndex}`}>
            <header>
              <span>{String(questionIndex + 1).padStart(2, "0")}</span>
              <div>
                <small>Pregunta</small>
                <h4>{question.prompt}</h4>
              </div>
            </header>
            <div className="published-question-answer-response">
              <span><CheckCircle aria-hidden="true" size={16} weight="fill" /> Respuesta</span>
              <p>{questionAnswer(question)}</p>
            </div>
            {question.explanation && (
              <p className="published-question-answer-context">{question.explanation}</p>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
