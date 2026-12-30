"use client";

import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { Tabs } from "radix-ui";
import { plans } from "@cediah/contracts";
import {
  ArrowClockwise, BookOpen, CardsThree, Check, Exam, List, Path, X,
} from "@phosphor-icons/react";
import { CediahLogo } from "./cediah-logo";
import styles from "./landing.module.css";

const registerHref = "/acceder?modo=registro";
const resources = [
  { name: "Rutas de aprendizaje", detail: "Avanza tema a tema con un plan de estudio.", icon: Path, href: "/aprendizaje" },
  { name: "Guías de estudio", detail: "Consulta cada tema con ilustraciones y referencias.", icon: BookOpen, href: "/guias" },
  { name: "Banco de preguntas", detail: "Crea exámenes y revisa tus errores.", icon: Exam, href: "/banco-de-preguntas" },
  { name: "Flashcards", detail: "Repasa lo aprendido con repetición espaciada.", icon: CardsThree, href: "/flashcards" },
];

const cards = [
  {
    topic: "Hueso frontal", question: "¿Qué hueso forma la mayor parte del techo de la órbita?", answer: "El hueso frontal",
    lesson: "La porción orbitaria del frontal forma el techo de la órbita y, por encima, el piso de la fosa craneal anterior.",
    x: "67%", y: "34%",
  },
  {
    topic: "Hueso cigomático", question: "¿Qué hueso une el borde lateral de la órbita con el arco cigomático?", answer: "El hueso cigomático",
    lesson: "Sigue el borde lateral de la órbita hacia abajo. El cigomático forma parte de la pared lateral y del piso orbitario.",
    x: "78%", y: "52%",
  },
  {
    topic: "Maxilar", question: "¿Qué hueso forma la mayor parte del piso de la órbita?", answer: "El maxilar",
    lesson: "La cara orbitaria del maxilar forma gran parte del piso de la órbita. Justo debajo se encuentra el seno maxilar.",
    x: "63%", y: "55%",
  },
];
const ratings = ["Me costó", "Lo recordé parcialmente", "Lo recordé"] as const;
const skull = "/anatomy/craneo-anterior.jpeg";

function StudyPreview() {
  const [view, setView] = useState("cards");
  const [interacted, setInteracted] = useState(false);
  const [index, setIndex] = useState(0);
  const [revealed, setRevealed] = useState(false);
  const [step, setStep] = useState(0);
  const route = useRef<HTMLOListElement>(null);
  const revealButton = useRef<HTMLButtonElement>(null);
  const answer = useRef<HTMLHeadingElement>(null);
  const card = cards[index]!;
  const topic = cards[step]!;

  useEffect(() => {
    if (interacted) return;
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    const timer = window.setInterval(() => {
      if (!document.hidden && !reduced.matches) setView(current => current === "cards" ? "path" : "cards");
    }, 7000);
    return () => clearInterval(timer);
  }, [interacted]);

  function nextCard() {
    setIndex((index + 1) % cards.length);
    setRevealed(false);
    requestAnimationFrame(() => revealButton.current?.focus({ preventScroll: true }));
  }

  function openStep(position: number) {
    setStep(position);
    requestAnimationFrame(() => {
      const list = route.current;
      const point = list?.children[position];
      if (!list || !(point instanceof HTMLElement)) return;
      point.querySelector("h3")?.focus({ preventScroll: true });
      list.scrollTo({ top: point.offsetTop });
    });
  }

  function stopSwitching() {
    setInteracted(true);
  }

  return (
    <section className={styles.deck} aria-label="Prueba Koraz">
      <div className={styles.orbit} aria-hidden />
      <Tabs.Root className={styles.card} value={view} onValueChange={setView}
        onPointerEnter={stopSwitching} onPointerDown={stopSwitching} onFocus={stopSwitching} onClick={stopSwitching}>
        <Tabs.List className={styles.tabs} aria-label="Ejemplos de estudio">
          <Tabs.Trigger value="cards">
            <CardsThree size={21} weight="duotone" aria-hidden /> Flashcards
          </Tabs.Trigger>
          <Tabs.Trigger value="path">
            <Path size={21} weight="bold" aria-hidden /> Rutas de aprendizaje
          </Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="cards" forceMount inert={view !== "cards"} className={styles.study}>
          <div className={styles.flip} data-revealed={revealed} key={index}>
            <div className={styles.face} inert={revealed}>
              <Image src={skull} alt="Cráneo en vista anterior" width={130} height={157} loading="eager" />
              <h2 aria-live={interacted ? "polite" : "off"}>{card.question}</h2>
              <button ref={revealButton} onClick={() => {
                setRevealed(true);
                requestAnimationFrame(() => answer.current?.focus({ preventScroll: true }));
              }}>Ver respuesta</button>
            </div>
            <div className={styles.back} inert={!revealed}>
              <div className={styles.figure}>
                <Image src={skull} alt="" width={112} height={135} />
                <span style={{ left: card.x, top: card.y }} />
              </div>
              <h2 tabIndex={-1} ref={answer}>{card.answer}</h2>
              <button className={styles.review} onClick={() => {
                setRevealed(false);
                requestAnimationFrame(() => revealButton.current?.focus({ preventScroll: true }));
              }}>
                <ArrowClockwise size={18} weight="bold" aria-hidden /> Ver pregunta
              </button>
              <div className={styles.ratings} role="group" aria-label="¿Cómo te fue?">
                {ratings.map(grade => <button key={grade} onClick={nextCard}>{grade}</button>)}
              </div>
            </div>
          </div>
        </Tabs.Content>
        <Tabs.Content value="path" forceMount inert={view !== "path"} className={styles.path}>
          <div className={styles.pathTitle}>
            <div className={styles.figure}>
              <Image src={skull} alt="" width={56} height={68} />
              <span style={{ left: topic.x, top: topic.y }} />
            </div>
            <div className={styles.summary}>
              <h2>Huesos de la órbita</h2>
              <progress value={step + 1} max={cards.length} aria-label="Posición en la ruta" />
            </div>
          </div>
          <ol ref={route} aria-label="Temas del cráneo">
            {cards.map(({ topic, lesson }, position) => {
              const active = step === position;
              return (
                <li key={topic}>
                  <h3 className={styles.point} aria-current={active ? "step" : undefined} tabIndex={active ? -1 : undefined}>
                    <span>{position + 1}</span>
                    {topic}
                  </h3>
                  {active && (
                    <div className={styles.lesson}>
                      <p>{lesson}</p>
                      <button onClick={() => openStep((step + 1) % cards.length)}>
                        {step === cards.length - 1 ? "Volver al inicio" : "Siguiente paso"}
                      </button>
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </Tabs.Content>
      </Tabs.Root>
    </section>
  );
}
function Pricing() {
  const [cycle, setCycle] = useState<"mensual" | "anual">("mensual");
  const annual = cycle === "anual";

  return (
    <section className={styles.pricing} id="planes" aria-labelledby="plans-title">
      <h2 id="plans-title">Planes de estudio</h2>
      <div className={styles.toggle} role="group" aria-label="Frecuencia de facturación">
        <button aria-pressed={!annual} onClick={() => setCycle("mensual")}>Mensual</button>
        <button aria-pressed={annual} onClick={() => setCycle("anual")}>Anual <span>−20%</span></button>
      </div>
      <div className={styles.plans} aria-live="polite">
        <article>
          <h3>Gratis</h3>
          <p><strong>$0</strong> USD / mes</p>
          <p>Acceso al material gratuito<br />Sin datos de pago</p>
          <Link href={registerHref}>Crear cuenta gratis</Link>
        </article>
        {plans.map(({ slug, name, monthlyPrice, annualPrice }) => {
          const perMonth = annualPrice / 12;
          const next = `/dashboard/suscripcion?plan=${slug}&cycle=${cycle}`;
          return (
            <article key={slug} className={slug === "pro" ? styles.featured : undefined}>
              <h3>{name}</h3>
              <p><strong>${(annual ? perMonth : monthlyPrice).toFixed(2)}</strong> USD / mes</p>
              {annual ? (
                <p>Pago anual de ${annualPrice.toFixed(2)}<br />Ahorras ${(monthlyPrice * 12 - annualPrice).toFixed(2)} al año</p>
              ) : (
                <p>Pago mensual<br />Con el plan anual, ${perMonth.toFixed(2)} al mes</p>
              )}
              <Link href={`${registerHref}&next=${encodeURIComponent(next)}`}>Elegir {name}</Link>
            </article>
          );
        })}
      </div>
      <h3>Básico y Pro incluyen</h3>
      <ul>
        {["Todas las guías publicadas", "Flashcards de las guías", "Cuestionarios", "Seguimiento de progreso"].map(feature => (
          <li key={feature}><Check size={17} weight="bold" aria-hidden />{feature}</li>
        ))}
      </ul>
    </section>
  );
}

export function LandingScreen() {
  const [menuOpen, setMenuOpen] = useState(false);
  return (
    <main className={styles.page} id="inicio">
      <div className={styles.cover}>
        <header className={styles.header} onKeyDown={event => {
          if (event.key === "Escape" && menuOpen) {
            setMenuOpen(false);
            event.currentTarget.querySelector("button")?.focus();
          }
        }} onBlur={event => {
          if (!event.currentTarget.contains(event.relatedTarget)) setMenuOpen(false);
        }}>
          <Link href="/" aria-label="Koraz, inicio"><CediahLogo priority sizes="40px" /></Link>
          <button aria-label={menuOpen ? "Cerrar navegación" : "Abrir navegación"} aria-expanded={menuOpen}
            aria-controls="marketing-navigation" onClick={() => setMenuOpen(!menuOpen)}>
            {menuOpen ? <X size={24} /> : <List size={24} />}
          </button>
          <nav id="marketing-navigation" aria-label="Navegación principal" data-open={menuOpen}
            onClick={() => setMenuOpen(false)}>
            <a href="#inicio" aria-current="page">Inicio</a>
            <Link href="/acceder?next=/aprendizaje">Rutas</Link>
            <Link href="/acceder?next=/asignaturas">Materias</Link>
            <a href="#plataforma">Recursos</a>
            <a href="#planes">Planes</a>
          </nav>
          <Link className={styles.login} href="/acceder">Iniciar sesión</Link>
        </header>
        <div className={styles.hero}>
          <div className={styles.copy}>
            <h1 id="marketing-title">Aprende medicina <span>con claridad.</span></h1>
            <p>Organiza tu estudio con rutas guiadas, practica con preguntas y repasa con flashcards.</p>
            <div className={styles.actions}>
              <Link href={registerHref}>Comenzar gratis</Link>
              <a href="#planes">Ver planes</a>
            </div>
          </div>
          <StudyPreview />
        </div>
        <section className={styles.resources} id="plataforma" aria-label="Recursos de estudio">
          {resources.map(({ name, detail, icon: Icon, href }) => (
            <Link key={href} href={`/acceder?next=${href}`}>
              <Icon size={28} weight="duotone" aria-hidden />
              <h2>{name}</h2>
              <p>{detail}</p>
            </Link>
          ))}
        </section>
      </div>
      <Pricing />
      <footer className={styles.footer} id="instituciones">
        <Link href="#inicio" aria-label="Koraz, inicio"><CediahLogo sizes="40px" /></Link>
        <a href="#plataforma">Recursos</a>
        <a href="#planes">Planes</a>
        <Link href="/acceder">Iniciar sesión</Link>
        <small>© 2026 Koraz</small>
      </footer>
    </main>
  );
}
