"use client";

import Link from "next/link";
import {
  ArrowCounterClockwise,
  ArrowLeft,
  ArrowRight,
  ArrowsInSimple,
  ArrowsOutSimple,
  BookOpen,
  CaretDown,
  CaretLeft,
  CaretRight,
  CardsThree,
  Check,
  CheckCircle,
  ClipboardText,
  Compass,
  DownloadSimple,
  Highlighter,
  Lightbulb,
  ListBullets,
  Minus,
  PlayCircle,
  Plus,
  Sparkle,
  Star,
  TextAa,
  ThumbsDown,
  ThumbsUp,
  Trophy,
  X,
} from "@phosphor-icons/react";
import type { ContentItem, LearningLibraryOption } from "@cediah/contracts";
import { hasDuplicateOptionText } from "@cediah/contracts";
import { createPortal } from "react-dom";
import {
  type CSSProperties,
  type KeyboardEvent,
  type ReactNode,
  useEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
} from "react";
import { extractGuideOutline, numberGuideOutline, sectionsToRichTextDocument, type NumberedGuideOutlineItem } from "@/lib/guide-document";
import {
  extractGuideKeyPoints,
  mergeGuideKeyPoints,
} from "@/lib/guide-key-points";
import { normalizeMarkdownHighlights } from "@/lib/guide-markdown";
import { questionAnswer } from "@/lib/question-answer";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import { quizPerformance, studyProgress } from "@/lib/study-progress";
import { useContentView } from "@/lib/use-content-view";
import { contentKindLabel } from "@/lib/content-navigation";
import { AppShell } from "./app-shell";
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
        <header className={`published-content-header${isGuideView ? " published-rich-guide-header" : ""}`}>
          <nav
            aria-label={backLabel}
            className={isGuideView ? "published-content-context" : "published-content-flow-navigation"}
          >
            <IconBackLink className="published-content-back" href={backHref} label={backLabel} />
          </nav>
          <div className="published-guide-title-row">
            <h2>{item.title}</h2>
          </div>
        </header>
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
        <ContentBody item={item} />
      </article>
    </AppShell>
  );
}

function ContentBody({
  item,
}: {
  item: ContentItem;
}) {
  if (item.kind === "guide") {
    return <PublishedGuideReader asset={item.asset} content={item.content} title={item.title} />;
  }


  if (item.kind === "quiz") return <QuizBody item={item} />;
  if (item.kind === "flashcards") return <FlashcardsBody item={item} />;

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

const subscribeToClientEnvironment = () => () => undefined;
const getClientEnvironmentSnapshot = () => true;
const getServerEnvironmentSnapshot = () => false;

function useClientEnvironment() {
  return useSyncExternalStore(
    subscribeToClientEnvironment,
    getClientEnvironmentSnapshot,
    getServerEnvironmentSnapshot,
  );
}

export function PublishedGuideReader({
  asset,
  content,
  title,
}: {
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
  const [activeHeadingId, setActiveHeadingId] = useState("");
  const [fontScale, setFontScale] = useState(100);
  const [highlightImportant, setHighlightImportant] = useState(false);
  const [outlineExpanded, setOutlineExpanded] = useState(true);
  const [expandedHeadingIds, setExpandedHeadingIds] = useState<Set<string>>(() => new Set());
  const [supportExpanded, setSupportExpanded] = useState(true);
  const [pointsExpanded, setPointsExpanded] = useState(false);
  const [supportWide, setSupportWide] = useState(false);
  const [favorite, setFavorite] = useState(false);
  const [fontMenuOpen, setFontMenuOpen] = useState(false);
  const [mobileDrawer, setMobileDrawer] = useState<"outline" | "support" | null>(null);
  const [studyModal, setStudyModal] = useState<"quiz" | "flashcards" | null>(null);
  const outlineLinksRef = useRef<HTMLDivElement | null>(null);
  const mobileSupportButtonRef = useRef<HTMLButtonElement>(null);
  const drawerActionTimerRef = useRef<number | null>(null);
  useBodyScrollLock(mobileDrawer !== null || studyModal !== null);
  const manualNavigationRef = useRef(false);
  const navigationFrameRef = useRef<number | null>(null);
  const headingHighlightTimerRef = useRef<number | null>(null);
  const highlightedHeadingRef = useRef<HTMLElement | null>(null);
  const visibleActiveHeadingId = outline.some(({ id }) => id === activeHeadingId)
    ? activeHeadingId
    : outline[0]?.id;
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

  useEffect(() => {
    if (typeof IntersectionObserver === "undefined" || outline.length === 0) return;

    const headings = outline
      .map(({ id }) => document.getElementById(id))
      .filter((heading): heading is HTMLElement => heading !== null);
    const observer = new IntersectionObserver(
      (entries) => {
        if (manualNavigationRef.current) return;
        const nearestVisibleHeading = entries
          .filter((entry) => entry.isIntersecting)
          .sort((first, second) => first.boundingClientRect.top - second.boundingClientRect.top)[0];

        if (nearestVisibleHeading?.target.id) {
          setActiveHeadingId(nearestVisibleHeading.target.id);
        }
      },
      { rootMargin: "-18% 0px -70% 0px", threshold: 0 },
    );

    headings.forEach((heading) => observer.observe(heading));
    return () => observer.disconnect();
  }, [outline]);

  useEffect(() => {
    if (!outlineExpanded || !visibleActiveHeadingId) return;
    const container = outlineLinksRef.current;
    const activeLink = container?.querySelector<HTMLElement>("a.is-active");
    if (!container || !activeLink) return;

    const linkTop = activeLink.offsetTop;
    const linkBottom = linkTop + activeLink.offsetHeight;
    const visibleTop = container.scrollTop;
    const visibleBottom = visibleTop + container.clientHeight;
    if (linkTop >= visibleTop + 8 && linkBottom <= visibleBottom - 8) return;

    const targetTop = linkTop - (container.clientHeight - activeLink.offsetHeight) / 2;
    container.scrollTo({
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth",
      top: Math.max(0, targetTop),
    });
  }, [outlineExpanded, visibleActiveHeadingId]);

  useEffect(
    () => () => {
      if (navigationFrameRef.current !== null) window.cancelAnimationFrame(navigationFrameRef.current);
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

  function goToHeading(id: string) {
    const target = document.getElementById(id);
    if (!target) return;
    const beginNavigation = () => {
      manualNavigationRef.current = true;
      if (navigationFrameRef.current !== null) window.cancelAnimationFrame(navigationFrameRef.current);
      if (headingHighlightTimerRef.current !== null) window.clearTimeout(headingHighlightTimerRef.current);
      highlightedHeadingRef.current?.classList.remove("is-navigation-target");
      setActiveHeadingId(id);
      target.scrollIntoView({ behavior: "smooth", block: "start" });

      let previousScrollY = window.scrollY;
      let stableFrames = 0;
      let frameCount = 0;
      let observedMovement = false;

      const monitorArrival = () => {
        frameCount += 1;
        const currentScrollY = window.scrollY;
        if (Math.abs(currentScrollY - previousScrollY) > 0.5) {
          observedMovement = true;
          stableFrames = 0;
        } else {
          stableFrames += 1;
        }
        previousScrollY = currentScrollY;

        const scrollMarginTop = Number.parseFloat(window.getComputedStyle(target).scrollMarginTop) || 0;
        const targetTop = target.getBoundingClientRect().top;
        const reachedRequestedOffset = Math.abs(targetTop - scrollMarginTop) <= 24;
        const targetIsVisible = targetTop >= scrollMarginTop - 24 && targetTop <= window.innerHeight * 0.82;
        const scrollingFinished = observedMovement && stableFrames >= 4 && targetIsVisible;
        const alreadyAtSection = !observedMovement && frameCount > 6 && stableFrames >= 4 && targetIsVisible;

        if ((reachedRequestedOffset && stableFrames >= 2) || scrollingFinished || alreadyAtSection || frameCount > 160) {
          navigationFrameRef.current = null;
          manualNavigationRef.current = false;
          target.classList.remove("is-navigation-target");
          void target.offsetWidth;
          target.classList.add("is-navigation-target");
          highlightedHeadingRef.current = target;
          headingHighlightTimerRef.current = window.setTimeout(() => {
            target.classList.remove("is-navigation-target");
            if (highlightedHeadingRef.current === target) highlightedHeadingRef.current = null;
            headingHighlightTimerRef.current = null;
          }, 1_500);
          return;
        }

        navigationFrameRef.current = window.requestAnimationFrame(monitorArrival);
      };

      navigationFrameRef.current = window.requestAnimationFrame(monitorArrival);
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
      if (mobileDrawer !== "outline") setOutlineExpanded(true);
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
                goToHeading(item.id);
              }}
            >
              <span aria-hidden="true">{item.number}</span>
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
      style={readerStyle}
    >
      <section className="published-reader-actionbar" aria-label="Herramientas de lectura">
        <div className="published-reader-actionbar-group">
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
        </div>

        <div className="published-reader-actionbar-group published-reader-tools-group" role="group" aria-label="Herramientas de lectura">
          <span aria-hidden="true" className="published-reader-tool-title" title="Tamaño de texto">
            <TextAa aria-hidden="true" size={17} />
          </span>
          <span className="published-reader-text-size">
            <button
              aria-label="Reducir tamaño de texto"
              disabled={fontScale <= 90}
              type="button"
              onClick={() => setFontScale((current) => Math.max(90, current - 10))}
            >
              <Minus aria-hidden="true" size={14} />
            </button>
            <output aria-live="polite">{fontScale}%</output>
            <button
              aria-label="Aumentar tamaño de texto"
              disabled={fontScale >= 130}
              type="button"
              onClick={() => setFontScale((current) => Math.min(130, current + 10))}
            >
              <Plus aria-hidden="true" size={14} />
            </button>
          </span>
        </div>

        <div className="published-reader-actionbar-group published-reader-actions">
          <button
            aria-pressed={favorite}
            aria-label="Favorito"
            title="Marcar durante esta lectura"
            type="button"
            onClick={toggleFavorite}
          >
            <Star aria-hidden="true" size={18} weight={favorite ? "fill" : "regular"} />
            <span>Favorito</span>
          </button>
        </div>
      </section>

      <section className="published-reader-mobile-toolbar" aria-label="Herramientas de lectura móvil">
        <div
          aria-hidden={!fontMenuOpen}
          className={"published-reader-mobile-font-menu" + (fontMenuOpen ? " is-open" : "")}
          id="published-reader-font-menu"
        >
          <button
            aria-label="Reducir tamaño de texto"
            disabled={!fontMenuOpen || fontScale <= 90}
            tabIndex={fontMenuOpen ? 0 : -1}
            type="button"
            onClick={() => setFontScale((current) => Math.max(90, current - 10))}
          >
            <Minus aria-hidden="true" size={15} />
          </button>
          <output aria-live="polite">{fontScale}%</output>
          <button
            aria-label="Aumentar tamaño de texto"
            disabled={!fontMenuOpen || fontScale >= 130}
            tabIndex={fontMenuOpen ? 0 : -1}
            type="button"
            onClick={() => setFontScale((current) => Math.min(130, current + 10))}
          >
            <Plus aria-hidden="true" size={15} />
          </button>
        </div>
        <div className="published-reader-mobile-toolbar-row">
          <button
            aria-controls="published-guide-outline-links"
            aria-expanded={mobileDrawer === "outline"}
            aria-label="Abrir índice"
            className="published-reader-mobile-side-button"
            type="button"
            onClick={() => {
              setOutlineExpanded(true);
              setMobileDrawer((current) => (current === "outline" ? null : "outline"));
            }}
          >
            <ListBullets aria-hidden="true" size={19} />
            <span>Índice</span>
          </button>
          <div className="published-reader-mobile-main-tools">
            <button
              aria-label="Resaltar"
              aria-pressed={highlightImportant}
              className={"published-reader-mobile-tool" + (highlightImportant ? " is-active" : "")}
              type="button"
              onClick={() => setHighlightImportant((current) => !current)}
            >
              <Highlighter aria-hidden="true" size={17} />
              <span>Resaltar</span>
            </button>
            <button
              aria-controls="published-reader-font-menu"
              aria-expanded={fontMenuOpen}
              aria-label="Fuente"
              className={"published-reader-mobile-tool" + (fontMenuOpen ? " is-active" : "")}
              type="button"
              onClick={() => setFontMenuOpen((current) => !current)}
            >
              <TextAa aria-hidden="true" size={17} />
              <span>Fuente</span>
            </button>
            <button
              aria-label="Favorito"
              aria-pressed={favorite}
              className={"published-reader-mobile-tool" + (favorite ? " is-active" : "")}
              type="button"
              onClick={toggleFavorite}
            >
              <Star aria-hidden="true" size={17} weight={favorite ? "fill" : "regular"} />
              <span>Favorito</span>
            </button>
          </div>
          <button
            aria-controls="published-guide-support-content"
            aria-expanded={mobileDrawer === "support"}
            aria-label="Abrir recursos de estudio"
            className="published-reader-mobile-side-button"
            ref={mobileSupportButtonRef}
            type="button"
            onClick={() => {
              setSupportExpanded(true);
              setMobileDrawer((current) => (current === "support" ? null : "support"));
            }}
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
              <ListBullets aria-hidden="true" size={19} />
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

        <section className="published-rich-guide-article" aria-label="Contenido de la guía">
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
              <BookOpen aria-hidden="true" size={19} />
            )}
            </button>
          </div>
          <div
            className="published-rich-guide-support-content"
            hidden={!supportExpanded}
            id="published-guide-support-content"
          >
            <div className="published-rich-guide-support-grid">
              <section className="published-rich-guide-resource published-rich-guide-resource-key-points">
                <button
                  aria-controls="published-guide-key-points"
                  aria-expanded={pointsExpanded}
                  className="published-rich-guide-resource-trigger"
                  onClick={() => setPointsExpanded((expanded) => !expanded)}
                  type="button"
                >
                  <span className="published-rich-guide-resource-icon"><Lightbulb aria-hidden="true" size={20} /></span>
                  <strong>Puntos clave <small>{studyKeyPoints.length}</small></strong>
                  <CaretDown aria-hidden="true" className="published-rich-guide-resource-caret" size={17} />
                </button>
                <div hidden={!pointsExpanded} id="published-guide-key-points">
                  {studyKeyPoints.length > 0 ? (
                    <ul className="published-rich-guide-key-points">
                      {studyKeyPoints.map((point) => <li key={point}>{point}</li>)}
                    </ul>
                  ) : (
                    <p className="published-rich-guide-resource-empty">Esta guía no incluye puntos clave.</p>
                  )}
                </div>
              </section>
              {(["quiz", "flashcards"] as const).map((mode) => {
                const count = content.quiz.questions.length;
                const isQuiz = mode === "quiz";
                const Icon = isQuiz ? ClipboardText : CardsThree;
                const unit = isQuiz ? "pregunta" : "tarjeta";
                return (
                  <button
                    aria-haspopup="dialog"
                    className={`published-rich-guide-resource-trigger published-rich-guide-resource-${mode}`}
                    disabled={!count}
                    key={mode}
                    onClick={() => launchStudy(mode)}
                    type="button"
                  >
                    <span className="published-rich-guide-resource-icon"><Icon aria-hidden="true" size={20} /></span>
                    <strong>{isQuiz ? "Cuestionario" : "Flashcards"} <small>{count} {unit}{count === 1 ? "" : "s"}</small></strong>
                    {count > 0 && <PlayCircle aria-hidden="true" size={21} />}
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
          <GuideFlashcardModal onClose={() => setStudyModal(null)} questions={content.quiz.questions} returnLabel="Volver a la guía" title={title} />
        ),
        document.body,
      )}
    </div>
  );
}

function GuideQuizModal({
  onClose,
  questions,
  returnLabel = "Volver a la guía",
  title,
}: {
  onClose: () => void;
  questions: QuizQuestion[];
  returnLabel?: string;
  title: string;
}) {
  const [finished, setFinished] = useState(false);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const dialogRef = useDialogFocus();
  const question = questions[questionIndex];

  if (!question) return null;
  const correctOptionIndex = question.correctOptionIndex;

  function restart() {
    setFinished(false);
    setQuestionIndex(0);
    setScore(0);
    setSelectedOption(null);
    setSubmitted(false);
  }

  function selectAnswer(optionIndex: number) {
    if (submitted) return;
    setSelectedOption(optionIndex);
    setSubmitted(true);
    if (optionIndex === correctOptionIndex) setScore((current) => current + 1);
  }

  function continueQuiz() {
    if (!submitted) return;
    if (questionIndex === questions.length - 1) {
      setFinished(true);
      return;
    }
    setQuestionIndex((current) => current + 1);
    setSelectedOption(null);
    setSubmitted(false);
  }

  const performance = quizPerformance(score, questions.length);
  const progress = studyProgress(questionIndex + Number(submitted), questions.length);

  return (
    <div className="guide-study-modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        aria-labelledby="guide-quiz-modal-title"
        aria-modal="true"
        className="guide-study-modal guide-quiz-modal"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      >
        <header className="guide-study-modal-heading">
          <span className="guide-study-modal-mark"><ClipboardText aria-hidden="true" size={22} /></span>
          <div>
            <small>Cuestionario</small>
            <h2 id="guide-quiz-modal-title">{title}</h2>
          </div>
          <button aria-label="Cerrar cuestionario" type="button" onClick={onClose}><X aria-hidden="true" size={19} /></button>
        </header>
        <p>Práctica libre: el resultado dura hasta cerrar esta práctica. No suma XP ni programa repasos de tu ruta.</p>

        {questions.some((entry) => hasDuplicateOptionText(entry.options)) ? (
          <div className="guide-quiz-question"><p role="status">Este cuestionario está en revisión editorial porque hay opciones repetidas.</p>
            <button type="button" onClick={onClose}>{returnLabel}</button>
          </div>
        ) : !finished ? (
          <>
            <div className="guide-study-progress" data-tone={progress.tone}>
              <span>Pregunta {questionIndex + 1} de {questions.length}</span>
              <progress aria-label="Preguntas completadas" max={questions.length} value={progress.value} />
              <strong>{score} {score === 1 ? "acierto" : "aciertos"}</strong>
            </div>
            <div className="guide-quiz-question">
              <h3>{question.prompt}</h3>
              <div className="guide-quiz-options" role="group" aria-label="Opciones de respuesta">
                {question.options.map((option, optionIndex) => {
                  const isSelected = selectedOption === optionIndex;
                  const isCorrect = submitted && optionIndex === correctOptionIndex;
                  const isIncorrect = submitted && isSelected && !isCorrect;
                  return (
                    <button
                      aria-pressed={isSelected}
                      className={`${isSelected ? "is-selected" : ""}${isCorrect ? " is-correct" : ""}${isIncorrect ? " is-incorrect" : ""}`.trim()}
                      disabled={submitted}
                      key={`${option}-${optionIndex}`}
                      type="button"
                      onClick={() => selectAnswer(optionIndex)}
                    >
                      <span>{String.fromCharCode(65 + optionIndex)}</span>
                      <strong>{option}</strong>
                      {isCorrect && <CheckCircle aria-hidden="true" size={20} weight="fill" />}
                      {isIncorrect && <X aria-hidden="true" size={20} weight="bold" />}
                    </button>
                  );
                })}
              </div>
              {submitted && (
                <div className={`guide-quiz-feedback${selectedOption === correctOptionIndex ? " is-correct" : " is-incorrect"}`} role="status">
                  {selectedOption === correctOptionIndex
                    ? <CheckCircle aria-hidden="true" size={20} weight="fill" />
                    : <X aria-hidden="true" size={20} weight="bold" />}
                  <div>
                    <strong>{selectedOption === correctOptionIndex ? "Respuesta correcta" : "Sigue practicando"}</strong>
                    {question.explanation && <p>{question.explanation}</p>}
                  </div>
                </div>
              )}
            </div>
            {submitted && (
              <footer className="guide-study-modal-actions">
                <button className="is-primary" type="button" onClick={continueQuiz}>
                  {questionIndex === questions.length - 1 ? "Ver resultado" : "Siguiente"}
                  <ArrowRight aria-hidden="true" size={17} />
                </button>
              </footer>
            )}
          </>
        ) : (
          <div className={`guide-study-complete is-${performance.tone}`} role="status">
            <span>{performance.tone === "excellent"
              ? <Trophy aria-hidden="true" size={38} weight="fill" />
              : performance.tone === "developing"
                ? <Lightbulb aria-hidden="true" size={38} />
                : <BookOpen aria-hidden="true" size={38} />}</span>
            <h3>{performance.percentage}%</h3>
            <h4>{performance.title}</h4>
            <strong>{score} de {questions.length} respuestas correctas</strong>
            <div>
              <button type="button" onClick={restart}><ArrowCounterClockwise aria-hidden="true" size={17} /> Repetir</button>
              <button className="is-primary" type="button" onClick={onClose}>{returnLabel}</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function GuideFlashcardModal({
  onClose,
  questions,
  returnLabel = "Volver a la guía",
  title,
}: {
  onClose: () => void;
  questions: QuizQuestion[];
  returnLabel?: string;
  title: string;
}) {
  const [finished, setFinished] = useState(false);
  const [flipped, setFlipped] = useState(false);
  const [index, setIndex] = useState(0);
  const [mastered, setMastered] = useState(0);
  const dialogRef = useDialogFocus();
  const question = questions[index];
  const progress = studyProgress(finished ? questions.length : index, questions.length);

  if (!question) return null;

  function rateCard(known: boolean) {
    if (known) setMastered((current) => current + 1);
    if (index === questions.length - 1) {
      setFinished(true);
      return;
    }
    setIndex((current) => current + 1);
    setFlipped(false);
  }

  function restart() {
    setFinished(false);
    setFlipped(false);
    setIndex(0);
    setMastered(0);
  }

  return (
    <div className="guide-study-modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (event.target === event.currentTarget) onClose();
    }}>
      <section
        aria-labelledby="guide-flashcard-modal-title"
        aria-modal="true"
        className="guide-study-modal guide-flashcard-modal"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "Escape") onClose();
        }}
      >
        <header className="guide-study-modal-heading">
          <span className="guide-study-modal-mark"><CardsThree aria-hidden="true" size={22} /></span>
          <div>
            <small>Flashcards</small>
            <h2 id="guide-flashcard-modal-title">{title}</h2>
          </div>
          <button aria-label="Cerrar flashcards" type="button" onClick={onClose}><X aria-hidden="true" size={19} /></button>
        </header>
        <p>Práctica libre: las respuestas duran hasta cerrar esta práctica. No suma XP ni programa repasos de tu ruta.</p>

        {!finished ? (
          <>
            <div className="guide-study-progress" data-tone={progress.tone}>
              <span>Tarjeta {index + 1} de {questions.length}</span>
              <progress aria-label="Tarjetas completadas" max={questions.length} value={progress.value} />
              <strong>{progress.value} completadas</strong>
            </div>
            <div className="guide-flashcard-stage-wrap">
              <button
                aria-label={flipped ? "Ver pregunta" : "Revelar respuesta"}
                className={`guide-flashcard-stage${flipped ? " is-flipped" : ""}`}
                type="button"
                onClick={() => setFlipped((current) => !current)}
              >
                <span className="guide-flashcard-face guide-flashcard-front">
                  <small>Pregunta</small>
                  <strong>{question.prompt}</strong>
                  <span>Mostrar respuesta</span>
                </span>
                <span className="guide-flashcard-face guide-flashcard-back">
                  <small>Respuesta</small>
                  <strong>{questionAnswer(question)}</strong>
                  {question.explanation && <span>{question.explanation}</span>}
                </span>
              </button>
            </div>
            <footer className="guide-flashcard-actions">
              <button disabled={!flipped} type="button" onClick={() => rateCard(false)}>Repasar otra vez</button>
              <button className="is-primary" disabled={!flipped} type="button" onClick={() => rateCard(true)}>
                <Check aria-hidden="true" size={17} weight="bold" /> Lo sabía
              </button>
            </footer>
          </>
        ) : (
          <div className="guide-study-complete is-excellent" role="status">
            <span><Sparkle aria-hidden="true" size={42} weight="fill" /></span>
            <small>Práctica completada</small>
            <h3>{questions.length}/{questions.length}</h3>
            <strong>tarjetas completadas</strong>
            <p>{mastered} recordadas · {questions.length - mastered} para repasar</p>
            <div>
              <button type="button" onClick={restart}><ArrowCounterClockwise aria-hidden="true" size={17} /> Repetir</button>
              <button className="is-primary" type="button" onClick={onClose}>{returnLabel}</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}

function QuizBody({
  item,
}: {
  item: ContentItem & { kind: "quiz" };
}) {
  const [practicing, setPracticing] = useState(false);
  return <section className="published-question-answer">
    <h3>Práctica libre</h3><p>El resultado dura hasta cerrar esta práctica. No suma XP ni programa repasos. Para guardar el avance de una ruta, abre su actividad guiada.</p>
    <button className="learning-primary-button" disabled={!item.content.questions.length} type="button" onClick={() => setPracticing(true)}>Practicar cuestionario</button>
    <details><summary>Consultar preguntas y respuestas</summary><QuestionAnswerCards questions={item.content.questions} /></details>
    {practicing ? createPortal(<GuideQuizModal questions={item.content.questions} title={item.title} returnLabel="Volver al cuestionario" onClose={() => setPracticing(false)} />, document.body) : null}
  </section>;
}

function QuestionAnswerCards({
  mode = "expanded",
  questions,
}: {
  mode?: "expanded" | "flashcards";
  questions: QuizQuestion[];
}) {
  if (mode === "flashcards") return <QuestionAnswerFlashcards questions={questions} />;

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

function QuestionAnswerFlashcards({ questions }: { questions: QuizQuestion[] }) {
  const [revealed, setRevealed] = useState<number | null>(null);

  return (
    <section className="guide-question-flashcards" aria-label="Cuestionario de repaso">
      <div className="guide-question-flashcards-list">
        {questions.map((question, index) => {
          const isRevealed = revealed === index;
          return (
            <article className={`guide-question-flashcard${isRevealed ? " is-revealed" : ""}`} key={`${question.prompt}-${index}`}>
              <button
                aria-controls={`guide-question-answer-${index}`}
                aria-expanded={isRevealed}
                type="button"
                onClick={() => setRevealed((current) => current === index ? null : index)}
              >
                <span className="guide-question-flashcard-number">{String(index + 1).padStart(2, "0")}</span>
                <span className="guide-question-flashcard-prompt">
                  <small>Pregunta</small>
                  <strong>{question.prompt}</strong>
                </span>
                <span aria-hidden="true" className="guide-question-flashcard-action">
                  <CaretDown aria-hidden="true" size={15} />
                </span>
              </button>
              <div
                aria-hidden={!isRevealed}
                className={`guide-question-flashcard-answer${isRevealed ? " is-expanded" : ""}`}
                id={`guide-question-answer-${index}`}
              >
                <div className="guide-question-flashcard-answer-inner">
                  <span><CheckCircle aria-hidden="true" size={16} weight="fill" /> Respuesta</span>
                  <p>{questionAnswer(question)}</p>
                  {question.explanation && <small>{question.explanation}</small>}
                </div>
              </div>
            </article>
          );
        })}
      </div>
    </section>
  );
}

function FlashcardsBody({
  item,
}: {
  item: ContentItem & { kind: "flashcards" };
}) {
  const [index, setIndex] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const card = item.content.cards[index] ?? item.content.cards[0];
  if (!card) return null;

  return (
    <section className="published-flashcards">
      <div className="published-tool-heading">
        <CardsThree size={34} />
        <div>
          <h3>Práctica libre de tarjetas</h3>
          <p>Tarjeta {index + 1} de {item.content.cards.length}</p>
          <p>Esta consulta no guarda respuestas, suma XP ni programa repasos. El seguimiento se realiza desde tu ruta.</p>
        </div>
      </div>
      <button
        className={"flashcard-stage " + (flipped ? "is-flipped" : "")}
        onClick={() => setFlipped((value) => !value)}
        type="button"
      >
        <small>{flipped ? "Respuesta" : "Pregunta"}</small>
        <strong>{flipped ? card.back : card.front}</strong>
        <span>Haz clic para {flipped ? "ver la pregunta" : "revelar la respuesta"}</span>
      </button>
      <div className="flashcard-controls">
        <button
          disabled={index === 0}
          onClick={() => {
            setIndex((value) => value - 1);
            setFlipped(false);
          }}
          type="button"
        >
          <ArrowLeft size={18} /> Anterior
        </button>
        <progress max={item.content.cards.length} value={index + 1} />
        <button
          disabled={index === item.content.cards.length - 1}
          onClick={() => {
            setIndex((value) => value + 1);
            setFlipped(false);
          }}
          type="button"
        >
          Siguiente <ArrowRight size={18} />
        </button>
      </div>
    </section>
  );
}
