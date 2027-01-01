"use client";

import "@/app/flashcards-nav.css";

import {
  ArrowRight,
  Bell,
  BookOpen,
  CardsThree,
  ClipboardText,
  Compass,
  House,
  GraduationCap,
  Path,
  List,
  Notebook,
  PencilSimpleLine,
  UserCircle,
  ShieldCheck,
  SidebarSimple,
  X,
} from "@phosphor-icons/react";
import { CaretDown } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";
import Image from "next/image";
import { usePathname, useSearchParams } from "next/navigation";
import { createContext, useContext, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { authClient } from "@/lib/auth/client";
import { useBodyScrollLock } from "@/lib/use-body-scroll-lock";
import { useAccessRoles } from "./access-context";
import { usePendingFlashcards } from "./flashcards/use-pending-flashcards";
import { CediahLogo } from "./cediah-logo";
import { GlobalContentSearch } from "./global-content-search";
import { RouteMain, useNavigationIntent } from "./route-navigation";
import {
  setSidebarCollapsedPreference,
  useSidebarCollapsedPreference,
} from "./sidebar-preference";

type AppShellProps = {
  activeKey: string;
  isAdministrator?: boolean;
  viewer?: {
    email: string;
  };
  children: ReactNode;
  headerSubtitle?: string;
  headerTitle: string;
  includeCourses?: boolean;
  mainClassName?: string;
  breadcrumbs?: string[];
  welcome?: boolean;
  profilePending?: boolean;
  guidedLearningEnabled?: boolean;
};

type NavIcon = typeof House;
const PersistentShellContext = createContext(false);
const SidebarOverride = createContext<((collapsed: boolean | null) => void) | null>(null);

export function useCollapsedSidebar(scope: string | null) {
  const setOverride = useContext(SidebarOverride);
  useLayoutEffect(() => {
    if (!scope || !setOverride) return;
    setOverride(true);
    return () => setOverride(null);
  }, [scope, setOverride]);
}

export const useReaderSidebar = useCollapsedSidebar;

export function PersistentAppShell({ children, guidedLearningEnabled = false, viewer, profilePending }: { children: ReactNode; guidedLearningEnabled?: boolean; viewer?: { email: string }; profilePending?: boolean }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const kind = searchParams.get("tipo");
  const activeKey = pathname.startsWith("/panel/banco-de-preguntas") ? "bank-admin"
    : pathname.startsWith("/panel/administracion") ? "roles"
    : pathname.startsWith("/panel/rutas") ? "learning-editor"
    : pathname.startsWith("/panel") ? "editor"
      : pathname.startsWith("/banco-de-preguntas") ? "bank"
      : pathname.startsWith("/flashcards") || pathname.startsWith("/aprendizaje/repaso") ? "flashcards"
      : pathname.startsWith("/aprendizaje") ? "learning"
      : pathname.startsWith("/guias") ? "guides"
        : pathname.startsWith("/contenido") ? kind === "guide" ? "guides" : kind ?? "subjects"
          : pathname.startsWith("/asignaturas") ? kind === "guide" ? "guides" : kind ?? "subjects"
            : "dashboard";
  const visibleMainNavigation = getMainNavigation(guidedLearningEnabled);
  const title = visibleMainNavigation.find((item) => item.key === activeKey)?.label ?? "Koraz";
  return (
    <PersistentShellContext.Provider value={true}>
      <ShellChrome activeKey={activeKey} guidedLearningEnabled={guidedLearningEnabled} headerTitle={title} viewer={viewer} profilePending={profilePending}>
        {children}
      </ShellChrome>
    </PersistentShellContext.Provider>
  );
}

export function AppShell(props: AppShellProps) {
  const persistent = useContext(PersistentShellContext);
  const content = <RouteMain className={props.mainClassName ?? ""}>{props.children}</RouteMain>;
  return persistent ? content : <ShellChrome {...props}>{content}</ShellChrome>;
}

type NavItem = {
  key: string;
  label: string;
  href: string;
  icon: NavIcon;
};

function getMainNavigation(guidedLearningEnabled: boolean): NavItem[] {
  return [
    { key: "dashboard", label: "Inicio", href: "/dashboard", icon: House },
    ...(guidedLearningEnabled
      ? [{ key: "learning", label: "Aprendizaje guiado", href: "/aprendizaje", icon: Path }]
      : []),
    { key: "guides", label: "Guías", href: "/guias", icon: Notebook },
    { key: "bank", label: "Banco de preguntas", href: "/banco-de-preguntas", icon: ClipboardText },
    { key: "flashcards", label: "Flashcards", href: "/flashcards", icon: CardsThree },
    { key: "subjects", label: "Materias", href: "/asignaturas", icon: GraduationCap },
  ];
}

function getProfileInitials(email: string) {
  const localPart = email.split("@", 1)[0]?.replace(/[^a-z0-9]/gi, "") ?? "";
  return (localPart.slice(0, 2) || "US").toUpperCase();
}

const profileRoleLabels = {
  administrator: "Administrador",
  coordinator: "Coordinador",
  content_creator: "Creador de contenido",
  student: "Estudiante",
} as const;

function FlashcardsIcon({ pending, size, active }: { pending: boolean; size: number; active: boolean }) {
  return (
    <span className="flashcards-nav-icon" aria-hidden="true">
      <CardsThree size={size} weight={active ? "fill" : "regular"} />
      {pending && <span className="flashcards-nav-dot" />}
    </span>
  );
}

function NavigationItem({
  pendingFlashcards = false,
  item,
  activeKey,
  onNavigate,
  prefetch,
}: {
  pendingFlashcards?: boolean;
  item: NavItem;
  activeKey: string;
  onNavigate: () => void;
  prefetch?: false;
}) {
  const Icon = item.icon;
  const active = item.key === activeKey;
  return (
    <Link
      className={`sidebar-link ${active ? "is-active" : ""}`.trim()}
      href={item.href}
      prefetch={prefetch}
      aria-label={pendingFlashcards ? "Flashcards, tarjetas pendientes" : item.label}
      aria-current={active ? "page" : undefined}
      onNavigate={onNavigate}
    >
      {item.key === "flashcards" ? <FlashcardsIcon pending={pendingFlashcards} size={21} active={active} />
        : <Icon size={21} weight={active ? "fill" : "regular"} />}
      <span className="sidebar-link-label">{item.label}</span>
      <span aria-hidden="true" className="sidebar-item-tooltip">{item.label}</span>
    </Link>
  );
}

function NavigationGroup({
  activeKey,
  childItems,
  icon: Icon,
  label,
  onNavigate,
  onToggle,
  open,
  groupKey,
  prefetch,
}: {
  activeKey: string;
  childItems: NavItem[];
  icon: NavIcon;
  label: string;
  onNavigate: () => void;
  onToggle: () => void;
  open: boolean;
  groupKey: string;
  prefetch?: false;
}) {
  const active = activeKey === groupKey || childItems.some((item) => item.key === activeKey);
  const groupClassName = "sidebar-nav-group-item" + (active ? " is-active" : "");
  const labelClassName = "sidebar-group-link" + (active ? " is-active" : "");

  return (
    <section className={groupClassName}>
      <div className="sidebar-group-heading">
        <button
          aria-controls={"sidebar-submenu-" + groupKey}
          aria-label={label}
          aria-expanded={open}
          className={labelClassName}
          type="button"
          onClick={onToggle}
        >
          <Icon size={21} weight={active ? "fill" : "regular"} />
          <span className="sidebar-link-label">{label}</span>
          <CaretDown aria-hidden="true" className="sidebar-group-caret" size={16} />
          <span aria-hidden="true" className="sidebar-item-tooltip">{label}</span>
        </button>
      </div>
      <div
        aria-hidden={!open}
        className={"sidebar-submenu" + (open ? " is-open" : "")}
        id={"sidebar-submenu-" + groupKey}
        inert={!open}
      >
        {childItems.map((item) => (
          <NavigationItem key={item.key} item={item} activeKey={activeKey} onNavigate={onNavigate} prefetch={prefetch} />
        ))}
      </div>
    </section>
  );
}

function ShellChrome({
  activeKey,
  breadcrumbs,
  isAdministrator = false,
  viewer: initialViewer,
  children,
  headerSubtitle,
  headerTitle,
  guidedLearningEnabled = false,
  profilePending = false,
  welcome = false,
}: AppShellProps) {
  const pathname = usePathname();
  const [sidebarOpen, setSidebarOpen] = useState(false);
  const [adminOpen, setAdminOpen] = useState(["editor", "learning-editor", "roles", "bank-admin"].includes(activeKey));
  const [isDesktopSidebar, setIsDesktopSidebar] = useState(false);
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [mobileMaterialsOpen, setMobileMaterialsOpen] = useState(false);
  const [isSigningOut, setIsSigningOut] = useState(false);
  const accessRoles = useAccessRoles();
  const savedCollapsed = useSidebarCollapsedPreference();
  const [readerCollapsed, setReaderCollapsed] = useState<boolean | null>(null);
  const sidebarCollapsed = readerCollapsed ?? savedCollapsed;
  const setSidebarCollapsed = readerCollapsed === null ? setSidebarCollapsedPreference : setReaderCollapsed;
  const session = authClient.useSession();
  const viewer = session.isPending || session.error
    ? initialViewer ?? null
    : session.data?.user.email
      ? { email: session.data.user.email }
      : null;
  const pendingFlashcards = usePendingFlashcards(viewer?.email);
  const menuTriggerRef = useRef<HTMLButtonElement>(null);
  const sidebarMenuTriggerRef = useRef<HTMLButtonElement>(null);
  const sidebarRef = useRef<HTMLElement>(null);
  const notificationsRef = useRef<HTMLDivElement>(null);
  const profileMenuRef = useRef<HTMLDivElement>(null);
  const profileTabRef = useRef<HTMLButtonElement>(null);
  const mobileMaterialsRef = useRef<HTMLDivElement>(null);
  useNavigationIntent(!profilePending);
  const prefetch = profilePending ? false : undefined;
  const lastSessionCheck = useRef(0);
  useEffect(() => {
    if (lastSessionCheck.current === 0) { lastSessionCheck.current = Date.now(); return; }
    if (document.visibilityState !== "visible" || Date.now() - lastSessionCheck.current < 3_600_000) return;
    lastSessionCheck.current = Date.now();
    void authClient.getSession();
  }, [pathname]);

  const drawerOpen = !isDesktopSidebar && sidebarOpen;
  useBodyScrollLock(drawerOpen);
  function closeSidebar() {
    setSidebarOpen(false);
  }

  function collapseSidebarOnNavigate() {
    closeSidebar();
    if (!isDesktopSidebar) return;

    if (!savedCollapsed) setSidebarCollapsedPreference(true);
    if (readerCollapsed === false) setReaderCollapsed(true);
  }
  const showBreadcrumbs = Boolean(breadcrumbs && breadcrumbs.length > 0);
  const accessIsAdministrator = accessRoles.includes("administrator");
  const effectiveIsAdministrator = isAdministrator || accessIsAdministrator;
  const showContentManagement =
    effectiveIsAdministrator ||
    accessRoles.includes("coordinator") ||
    accessRoles.includes("content_creator");
  const showRoleManagement = effectiveIsAdministrator;
  const flashcardsPage = pathname === "/flashcards";
  const mobileSelection = mobileMaterialsOpen || ["subjects", "quiz", "bank"].includes(activeKey)
    ? "materials"
    : activeKey;
  const profileRole = (["administrator", "coordinator", "content_creator", "student"] as const)
    .find((role) => accessRoles.includes(role));
  const administrationItems: NavItem[] = [
    ...(guidedLearningEnabled && (effectiveIsAdministrator || accessRoles.includes("coordinator") || accessRoles.includes("content_creator"))
      ? [{ key: "learning-editor", label: "Rutas de aprendizaje", href: "/panel/rutas", icon: Path }]
      : []),
    ...(showContentManagement
      ? [{ key: "editor", label: "Publicar contenido", href: "/panel/contenido", icon: PencilSimpleLine }]
      : []),
    ...(showRoleManagement
      ? [{ key: "bank-admin", label: "Banco de preguntas", href: "/panel/banco-de-preguntas", icon: ClipboardText },
         { key: "roles", label: "Roles", href: "/panel/administracion/roles", icon: ShieldCheck }]
      : []),
  ];

  const menuExpanded = isDesktopSidebar ? !sidebarCollapsed : sidebarOpen;
  const menuButtonLabel = isDesktopSidebar
    ? sidebarCollapsed
      ? "Expandir menú principal"
      : "Contraer menú principal"
    : sidebarOpen
      ? "Cerrar menú principal"
      : "Abrir menú principal";

  function toggleAdmin() {
    const expanding = window.matchMedia("(min-width: 961px)").matches && sidebarCollapsed;
    if (expanding) setSidebarCollapsed(false);
    setAdminOpen(current => expanding || !current);
  }

  function togglePrimaryMenu() {
    setProfileOpen(false);
    setNotificationsOpen(false);
    if (window.matchMedia("(min-width: 961px)").matches) {
      const nextCollapsed = !sidebarCollapsed;
      setSidebarCollapsed(nextCollapsed);
      window.requestAnimationFrame(() => {
        const trigger = nextCollapsed && menuTriggerRef.current?.offsetWidth ? menuTriggerRef : sidebarMenuTriggerRef;
        trigger.current?.focus();
      });
    } else {
      if (sidebarOpen) {
        setSidebarOpen(false);
        window.requestAnimationFrame(() => menuTriggerRef.current?.focus());
      } else {
        setSidebarOpen(true);
      }
    }
  }

  async function handleSignOut() {
    if (isSigningOut) return;
    setIsSigningOut(true);
    const { error } = await authClient.signOut();
    if (error) {
      setIsSigningOut(false);
      return;
    }

    window.location.replace("/");
  }

  useEffect(() => {
    const desktopMedia = window.matchMedia("(min-width: 961px)");
    const synchronizeViewport = () => {
      setIsDesktopSidebar(desktopMedia.matches);
      if (desktopMedia.matches) {
        setSidebarOpen(false);
        setMobileMaterialsOpen(false);
      }
    };

    synchronizeViewport();
    desktopMedia.addEventListener("change", synchronizeViewport);
    return () => desktopMedia.removeEventListener("change", synchronizeViewport);
  }, []);

  useEffect(() => {
    if (!profileOpen && !notificationsOpen) return;
    const menu = profileOpen ? profileMenuRef : notificationsRef;
    const close = () => {
      setProfileOpen(false);
      setNotificationsOpen(false);
    };
    const closeOutsideMenu = (event: PointerEvent) => {
      if (event.target instanceof Node && !menu.current?.contains(event.target) && !profileTabRef.current?.contains(event.target)) {
        close();
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      close();
      menu.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", closeOutsideMenu);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutsideMenu);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [profileOpen, notificationsOpen]);

  useEffect(() => {
    if (!mobileMaterialsOpen) return;
    const closeOutsideMaterials = (event: PointerEvent) => {
      if (event.target instanceof Node && !mobileMaterialsRef.current?.contains(event.target)) {
        setMobileMaterialsOpen(false);
      }
    };
    const closeOnEscape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setMobileMaterialsOpen(false);
      mobileMaterialsRef.current?.querySelector("button")?.focus();
    };
    document.addEventListener("pointerdown", closeOutsideMaterials);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutsideMaterials);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, [mobileMaterialsOpen]);

  useEffect(() => {
    if (!drawerOpen) return;

    const focusable = Array.from(
      sidebarRef.current?.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ) ?? [],
    ).filter((element) => !element.closest("[inert]") && element.getClientRects().length > 0);
    const first = focusable[0];
    const last = focusable[focusable.length - 1];
    (sidebarMenuTriggerRef.current ?? first)?.focus();

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        setSidebarOpen(false);
        window.requestAnimationFrame(() => menuTriggerRef.current?.focus());
        return;
      }

      if (event.key !== "Tab" || !first || !last) return;
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [drawerOpen, isDesktopSidebar]);
  return (
    <div
      className={`app-shell ${activeKey === "dashboard" ? "dashboard-shell" : ""} ${sidebarOpen ? "sidebar-open" : ""} ${sidebarCollapsed ? "sidebar-collapsed" : ""}`.trim()}
    >
      <aside className="app-sidebar" id="app-sidebar" aria-label="Navegación principal" aria-modal={drawerOpen || undefined} role={drawerOpen ? "dialog" : undefined} inert={!isDesktopSidebar && !sidebarOpen} ref={sidebarRef}>
        <div className="sidebar-topline">
          <Link
            className="sidebar-brand"
            href="/dashboard"
            prefetch={prefetch}
            aria-label="Koraz, inicio"
            onClick={closeSidebar}
            title="Ir al inicio"
          >
            <CediahLogo variant="dark" priority={activeKey === "dashboard"} />
          </Link>
          <button
            aria-controls="app-sidebar"
            aria-expanded={isDesktopSidebar ? !sidebarCollapsed : sidebarOpen}
            aria-label={menuButtonLabel}
            className="sidebar-menu-trigger"
            ref={sidebarMenuTriggerRef}
            title={menuButtonLabel}
            type="button"
            onClick={togglePrimaryMenu}
          >
            {isDesktopSidebar ? <SidebarSimple aria-hidden size={22} /> : menuExpanded
              ? <X aria-hidden="true" size={24} />
              : <List aria-hidden="true" size={25} />}
          </button>
        </div>
        <nav className="sidebar-nav">
          <div className="sidebar-nav-group">
            {getMainNavigation(guidedLearningEnabled).map((item) => (
              <NavigationItem key={item.key} item={item} pendingFlashcards={item.key === "flashcards" && pendingFlashcards} activeKey={activeKey} onNavigate={collapseSidebarOnNavigate} prefetch={prefetch} />
            ))}
            {administrationItems.length > 0 && (
              <NavigationGroup
                activeKey={activeKey}
                childItems={administrationItems}
                groupKey="admin"
                icon={ShieldCheck}
                label="Administrar"
                onNavigate={collapseSidebarOnNavigate}
                onToggle={toggleAdmin}
                open={adminOpen}
                prefetch={prefetch}
              />
            )}
          </div>
        </nav>

        <div className="sidebar-watermark" aria-hidden="true">
          <Image src="/anatomy/skull.png" alt="" width={220} height={220} />
        </div>
      </aside>

      {drawerOpen && (
        <button
          aria-label="Cerrar menú"
          className="sidebar-backdrop"
          onClick={() => {
            closeSidebar();
            window.requestAnimationFrame(() => menuTriggerRef.current?.focus());
          }}
          tabIndex={-1}
          type="button"
        />
      )}

      <div className="app-body">
        <header className={`app-topbar app-topbar-simplified ${welcome ? "app-topbar-welcome" : ""} ${effectiveIsAdministrator ? "app-topbar-admin" : ""}`.trim()} data-active-key={activeKey}>
          <div className="topbar-leading">
            <button
              className="menu-trigger"
              ref={menuTriggerRef}
              type="button"
              aria-label={menuButtonLabel}
              aria-controls="app-sidebar"
              aria-expanded={isDesktopSidebar ? !sidebarCollapsed : sidebarOpen}
              title={menuButtonLabel}
              onClick={togglePrimaryMenu}
            >
              {isDesktopSidebar ? <SidebarSimple aria-hidden size={23} /> : menuExpanded
                ? <X aria-hidden="true" size={25} />
                : <List aria-hidden="true" size={28} />}
            </button>
          </div>
          <GlobalContentSearch />
          {flashcardsPage ? <div className="flashcards-nav">
            <h1>Flashcards</h1>
            <Link href="/asignaturas?tipo=flashcards">Explorar <ArrowRight size={17} /></Link>
            <Link href="/banco-de-preguntas">Mis exámenes</Link>
          </div> : <div className="topbar-page-context sr-only">
            {pathname.startsWith("/aprendizaje/rutas/") || pathname.startsWith("/aprendizaje/sesiones/")
              ? <p>{headerTitle || "Koraz"}</p>
              : <h1>{headerTitle || "Koraz"}</h1>}
            {headerSubtitle && <p>{headerSubtitle}</p>}
            {showBreadcrumbs && <p>Ruta actual: {breadcrumbs?.join(" / ")}</p>}
          </div>}
          <div className="topbar-actions">
            <Link className="topbar-guide-home" href="/dashboard" prefetch={prefetch} aria-label="Ir al inicio" title="Ir al inicio">
              <House aria-hidden="true" size={22} />
            </Link>
            <div className="topbar-popover-wrap topbar-notification-wrap" ref={notificationsRef}>
              <button
                aria-expanded={notificationsOpen}
                aria-label="Notificaciones"
                className={`notification-trigger ${notificationsOpen ? "is-active" : ""}`.trim()}
                onClick={() => {
                  setProfileOpen(false);
                  setNotificationsOpen((open) => !open);
                }}
                type="button"
              >
                <Bell aria-hidden="true" size={22} />
              </button>
              {notificationsOpen && (
                <div className="topbar-popover notification-popover" role="status">
                  <strong>Notificaciones</strong>
                  <p>No tienes notificaciones nuevas.</p>
                </div>
              )}
            </div>
            <div className="topbar-popover-wrap" ref={profileMenuRef}>
              {viewer ? (
                <>
                  <button
                    className="profile-trigger"
                    type="button"
                    aria-label={"Abrir menú de perfil de " + viewer.email}
                    aria-expanded={profileOpen}
                    onClick={() => {
                      setNotificationsOpen(false);
                      setProfileOpen((open) => !open);
                    }}
                  >
                    <span className="profile-avatar">{getProfileInitials(viewer.email)}</span>
                    {flashcardsPage && profileRole && <span className="flashcards-role">{profileRoleLabels[profileRole]}</span>}
                    <CaretDown size={17} weight="bold" />
                  </button>
                  {profileOpen && (
                    <div className="topbar-popover profile-popover" role="group" aria-label="Información del usuario">
                      <div className="profile-popover-identity">
                        <span className="profile-avatar" aria-hidden="true">{getProfileInitials(viewer.email)}</span>
                        <span className="profile-popover-details">
                          <strong>{viewer.email}</strong>
                          {profileRole && (
                            <span className="dashboard-admin-badge profile-role-badge">
                              <ShieldCheck size={14} weight="fill" />
                              {profileRoleLabels[profileRole]}
                            </span>
                          )}
                        </span>
                      </div>
                      {flashcardsPage && <>
                        <Link href="/dashboard" onClick={() => setProfileOpen(false)}>Inicio</Link>
                        <Link href="/guias" onClick={() => setProfileOpen(false)}>Guías</Link>
                        {guidedLearningEnabled && <Link href="/aprendizaje" onClick={() => setProfileOpen(false)}>Rutas</Link>}
                      </>}
                      {showContentManagement && <Link href="/panel/contenido" prefetch={prefetch} onClick={() => setProfileOpen(false)}>Administrar contenido</Link>}
                      {showRoleManagement && <Link href="/panel/banco-de-preguntas" prefetch={prefetch} onClick={() => setProfileOpen(false)}>Administrar banco de preguntas</Link>}
                      {showRoleManagement && <Link href="/panel/administracion/roles" prefetch={prefetch} onClick={() => setProfileOpen(false)}>Administrar roles</Link>}
                      <Link href="/dashboard/suscripcion" prefetch={false} onClick={() => setProfileOpen(false)}>Mi suscripción</Link>
                      <Link href="/dashboard/seguridad" prefetch={prefetch} onClick={() => setProfileOpen(false)}>Seguridad de la cuenta</Link>
                      <button
                        className="profile-sign-out"
                        disabled={isSigningOut}
                        onClick={handleSignOut}
                        type="button"
                      >
                        {isSigningOut ? "Cerrando sesión..." : "Cerrar sesión"}
                      </button>
                    </div>
                  )}
                </>
              ) : profilePending ? (
                <span className="profile-avatar" aria-label="Cargando perfil"><UserCircle size={20} /></span>
              ) : (
                <Link className="profile-trigger profile-sign-in" href="/acceder" aria-label="Acceder">
                  <span className="profile-avatar" aria-hidden="true">
                    <UserCircle size={20} weight="fill" />
                  </span>
                  <span>Acceder</span>
                </Link>
              )}
            </div>
          </div>
        </header>
        <SidebarOverride.Provider value={setReaderCollapsed}>{children}</SidebarOverride.Provider>
        {flashcardsPage && <nav className="flashcards-tabs" aria-label="Flashcards">
          <Link href="#mazos" aria-current="page"><CardsThree size={22} weight="fill" />Mazos</Link>
          <Link href="/asignaturas?tipo=flashcards"><Compass size={22} />Explorar</Link>
          <Link href="/banco-de-preguntas"><ClipboardText size={22} />Exámenes</Link>
          {viewer ? <button ref={profileTabRef} aria-expanded={profileOpen} onClick={() => { setNotificationsOpen(false); setProfileOpen(!profileOpen); }}><UserCircle size={22} />Perfil</button>
            : <Link href="/acceder"><UserCircle size={22} />Acceder</Link>}
        </nav>}
        <nav className="mobile-primary-nav" aria-label="Navegación móvil">
          <Link className={mobileSelection === "dashboard" ? "is-active" : ""} href="/dashboard" prefetch={prefetch} aria-current={activeKey === "dashboard" ? "page" : undefined} onClick={() => setMobileMaterialsOpen(false)}>
            <House aria-hidden="true" size={24} weight={mobileSelection === "dashboard" ? "fill" : "regular"} /><span>Inicio</span>
          </Link>
          <Link className={mobileSelection === "guides" ? "is-active" : ""} href="/guias" prefetch={prefetch} aria-current={activeKey === "guides" ? "page" : undefined} onClick={() => setMobileMaterialsOpen(false)}>
            <BookOpen aria-hidden="true" size={24} weight={mobileSelection === "guides" ? "fill" : "regular"} /><span>Guías</span>
          </Link>
          <div className="mobile-materials-nav" ref={mobileMaterialsRef}
            onBlur={(event) => {
              if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) setMobileMaterialsOpen(false);
            }}>
            <button className={mobileSelection === "materials" ? "is-active" : ""} type="button" aria-expanded={mobileMaterialsOpen} aria-controls={mobileMaterialsOpen ? "mobile-materials-menu" : undefined} onClick={() => setMobileMaterialsOpen((open) => !open)}>
              <GraduationCap aria-hidden="true" size={24} weight={mobileSelection === "materials" ? "fill" : "regular"} /><span>Materiales</span>
            </button>
            {mobileMaterialsOpen && <div className="mobile-materials-menu" id="mobile-materials-menu">
              <Link href="/asignaturas" prefetch={prefetch} onClick={() => setMobileMaterialsOpen(false)}><GraduationCap size={21} aria-hidden="true" />Materias</Link>
              <Link href="/guias" prefetch={prefetch} onClick={() => setMobileMaterialsOpen(false)}><BookOpen size={21} aria-hidden="true" />Guías</Link>
              <Link href="/banco-de-preguntas" prefetch={prefetch} onClick={() => setMobileMaterialsOpen(false)}><ClipboardText size={21} aria-hidden="true" />Banco de preguntas</Link>
              <Link href="/flashcards" prefetch={prefetch} onClick={() => setMobileMaterialsOpen(false)}><CardsThree size={21} aria-hidden="true" />Flashcards</Link>
            </div>}
          </div>
          <Link className={mobileSelection === "flashcards" ? "is-active" : ""} href="/flashcards" prefetch={prefetch} aria-label={pendingFlashcards ? "Flashcards, tarjetas pendientes" : undefined} aria-current={activeKey === "flashcards" ? "page" : undefined} onClick={() => setMobileMaterialsOpen(false)}>
            <FlashcardsIcon pending={pendingFlashcards} size={24} active={mobileSelection === "flashcards"} /><span>Flashcards</span>
          </Link>
          {guidedLearningEnabled && <Link className={mobileSelection === "learning" ? "is-active" : ""} href="/aprendizaje" prefetch={prefetch} aria-current={activeKey === "learning" ? "page" : undefined} onClick={() => setMobileMaterialsOpen(false)}>
            <Path aria-hidden="true" size={24} weight={mobileSelection === "learning" ? "fill" : "regular"} /><span>Rutas<span className="sr-only"> de aprendizaje</span></span>
          </Link>}
          <span className="mobile-nav-indicator" aria-hidden="true" />
        </nav>
      </div>
    </div>
  );
}
