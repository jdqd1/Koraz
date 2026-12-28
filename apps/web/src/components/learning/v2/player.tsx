"use client";

import { ConceptSummary } from "./concept-summary";
import Link from "next/link";
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowCounterClockwise, ArrowRight, BookOpen, CaretUp, CheckCircle, Lightbulb } from "@phosphor-icons/react";
import type { V2AttemptManifest, V2FeedbackSource, V2RouteState } from "@cediah/contracts";
import { safeLearningReturnHref, learningReturnLabel } from "@/lib/learning-navigation";
import { createV2PlayerClient, readV2AttemptImage, V2RequestError, type PlayerAction, type PlayerResult } from "./client";
import { RouteSignals } from "./signals";
import { ActivityComposition, SequenceRecap } from "./composition";
import { MaintenanceSessionSummary } from "./maintenance";
import { ActivityHeader } from "../activities/activity-header";
import { ContinueSession, hasNextActivity } from "./continue-session";
import ui from "../activities/activity-ui.module.css";

type Feedback = { activityKey: string; explanation: string; commonError: string; score01: number | null; sources?: V2FeedbackSource[]; partialScore01?: number };
function PartialFeedback({ value }: { value?: number }) {
  return value !== undefined && value > 0 && value < 1 ? <p>Acierto parcial: {Math.round(value * 100)} %. Aún falta una respuesta completamente correcta.</p> : null;
}
type Answer = Extract<PlayerAction, { operation: "response" }>["body"]["answer"];
function FeedbackSources({ sources }: { sources: V2FeedbackSource[] }) {
  if (!sources.length) return null;
  return <details className={ui.disclosure}><summary><BookOpen aria-hidden size={18} />Fuente de la respuesta</summary><div>{sources.map(source => <article key={source.key}>
    <h4>{source.title}</h4><p>{source.citation}</p>
    <p>{[...source.locator.sectionPath, source.locator.heading, source.locator.page === null ? "" : `Página ${source.locator.page}`].filter(Boolean).join(" · ")}</p>
    <blockquote style={{ whiteSpace: "pre-wrap", overflowWrap: "anywhere" }}>{source.excerpt}</blockquote>
    {source.url ? <a href={source.url} target="_blank" rel="noopener noreferrer">Consultar referencia</a> : null}
  </article>)}</div></details>;
}

function AnswerRecap({ attempt, activityKey, activity }: { attempt: V2AttemptManifest; activityKey: string; activity: V2AttemptManifest["activeActivity"] }) {
  const response = attempt.acceptedResponses.find(item => item.activityKey === activityKey);
  if (!response) return null;
  const answer = response.answer;
  const text = answer.kind === "short_answer" || answer.kind === "constructed_response" ? answer.text
    : answer.kind === "single_choice" && activity?.kind === "single_choice" ? activity.payload.options.find(item => item.key === answer.optionKey)?.text : null;
  return text ? <p className={ui.answerRecap}>{text}</p> : <SequenceRecap response={response} activity={activity} />;
}
type PlayerProps = { initialAttempt: V2AttemptManifest; initialState: V2RouteState | null; returnTo?: string | null } & (
  { preview?: false; transport?: ReturnType<typeof createV2PlayerClient>; readImage?: typeof readV2AttemptImage; onExit?: () => void }
  | { preview: true; transport: ReturnType<typeof createV2PlayerClient>; readImage: typeof readV2AttemptImage; onExit: () => void });
export function V2Player(props: PlayerProps) {
  const [nextSession, setNextSession] = useState<PlayerProps | null>(null);
  const session = nextSession ?? props;
  return <Session key={session.initialAttempt.attemptId} {...session}
    onNext={(initialAttempt, initialState, returnTo) => setNextSession({ initialAttempt, initialState, returnTo })} />;
}

function Session({ onNext, initialAttempt, initialState, returnTo, preview = false, transport, readImage, onExit }: PlayerProps & { onNext: (attempt: V2AttemptManifest, state: V2RouteState, returnTo: string) => void }) {
  const [attempt, setAttempt] = useState(initialAttempt);
  const [state, setState] = useState(initialState?.enrollmentId === initialAttempt.enrollmentId && initialState.pathVersionId === initialAttempt.pathVersionId ? initialState : null);
  const [client] = useState(() => { if (preview && !transport) throw new Error("La vista previa requiere un simulador aislado."); return transport ?? createV2PlayerClient(initialAttempt.attemptId); });
  const [busy, setBusy] = useState(false), lock = useRef(false);
  const pending = useSyncExternalStore(client.subscribe, () => Boolean(client.pending()), () => false);
  const [message, setMessage] = useState("");
  const [feedback, setFeedback] = useState<Feedback | null>(null);
  const [help, setHelp] = useState<{ activityKey: string; kind: "hint" | "source" | "reveal"; text: string } | null>(null);
  const [helpExpanded, setHelpExpanded] = useState(true);
  const heading = useRef<HTMLHeadingElement>(null);
  const [submittedActivity, setSubmittedActivity] = useState(initialAttempt.activeActivity);
  const activity = attempt.activeActivity;
  const comparison = attempt.constructedResponse?.activityKey === activity?.key ? attempt.constructedResponse : null;
  const disabled = busy || pending || attempt.status !== "open";
  const view = feedback ? `feedback:${feedback.activityKey}` : activity?.key ?? attempt.status;
  const previousView = useRef(view);
  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    if (!preview && previousView.current !== view) heading.current?.closest('[aria-label="Sesión de aprendizaje"]')?.scrollIntoView({ block: "start", behavior: "instant" });
    previousView.current = view;
  }, [view, preview]);

  function apply(result: PlayerResult) {
    if (result.value.attempt.enrollmentId !== initialAttempt.enrollmentId || result.value.attempt.pathVersionId !== initialAttempt.pathVersionId) throw new Error("La sesión recibida no corresponde a esta ruta.");
    if (result.value.attempt.rowVersion < attempt.rowVersion) {
      setMessage("Solicitud recuperada. Se conserva el estado más reciente de la sesión.");
      return;
    }
    setAttempt(result.value.attempt);
    if (result.operation === "help") {
      setHelp({ activityKey: result.body.activityKey, ...result.value.help });
      setHelpExpanded(true);
      setMessage(result.body.kind === "reveal" ? "Compara tu respuesta con el modelo." : "Consulta registrada por el servidor. Esta actividad se practica con ayuda.");
    } else if (result.operation === "alternative") {
      setState(result.value.state); setFeedback(null); setHelp(null); setMessage("Variante de texto o tabla confirmada. Es práctica formativa; la actividad espacial sigue pendiente.");
    } else {
      setState(result.value.state);
      if (result.operation === "response") {
        if (result.value.accepted) {
          setSubmittedActivity(activity?.key === result.body.activityKey ? activity : null);
          setHelp(null);
          if (result.body.answer.kind === "study") { setFeedback(null); }
          else if (result.value.attempt.placement) setFeedback(null);
          else setFeedback({ activityKey: result.body.activityKey, ...result.value.feedback });
          setMessage(preview ? "Respuesta simulada. No guarda progreso." : "Respuesta confirmada y guardada.");
        } else if ("selfRating" in result.body.answer && result.body.answer.selfRating === null) {
          setMessage("Texto guardado para comparar. Aún falta tu valoración formativa.");
        } else throw new Error("La respuesta sigue sin confirmarse.");
      } else { setFeedback(null); setHelp(null); setMessage("Progreso guardado."); }
    }
  }
  async function run(action?: PlayerAction) {
    if (lock.current) return;
    lock.current = true; setBusy(true); setMessage(preview ? "Confirmando en la vista previa…" : "Confirmando con el servidor…");
    try {
      const result = action ? await client.execute(action) : await client.retry();
      apply(result);
      if (result.operation === "response" && !result.value.accepted && result.body.answer.kind === "constructed_response"
        && result.value.attempt.constructedResponse?.stage === "submitted" && result.value.attempt.rowVersion >= attempt.rowVersion) {
        apply(await client.execute({ operation: "help", body: { activityKey: result.body.activityKey, kind: "reveal", expectedVersion: result.value.attempt.rowVersion } }));
      }
      if (!preview && result.operation === "response" && result.value.accepted && result.body.answer.kind === "study") {
        const saved = result.value.attempt;
        if (saved.status === "open" && !saved.activeActivity && saved.rowVersion >= attempt.rowVersion) {
          apply(await client.execute({ operation: "complete", body: { expectedVersion: saved.rowVersion } }));
        }
      }
    }
    catch (error) {
      const uncertain = Boolean(client.pending());
      setMessage(error instanceof V2RequestError && error.status === 401 ? "Vuelve a iniciar sesión con la misma cuenta para confirmar el envío pendiente."
        : error instanceof V2RequestError && error.status === 429 ? "Espera un momento antes de reintentar el envío pendiente."
        : uncertain ? "No pudimos confirmar la solicitud. Puede haberse guardado; reintenta con la misma solicitud. No hay acierto ni avance confirmado."
        : error instanceof V2RequestError && error.status === 409 ? "La sesión cambió en otra pestaña. Recarga para continuar con el estado del servidor."
          : error instanceof V2RequestError && [401, 403, 404].includes(error.status) ? "La sesión o el material no están disponibles para tu cuenta. Tu historial se conserva."
            : "El servidor rechazó la solicitud. Recarga para revisar el estado confirmado.");
    } finally { lock.current = false; setBusy(false); }
  }
  function respond(answer: Answer) { if (activity && !disabled) void run({ operation: "response", body: { activityKey: activity.key, answer, confidence: null, expectedVersion: attempt.rowVersion } }); }
  function requestHelp(kind: "hint" | "source" | "reveal") {
    if (help?.activityKey === activity?.key && help?.kind === kind && kind !== "reveal") { setHelpExpanded(value => !value); return; }
    if (activity && !disabled) void run({ operation: "help", body: { activityKey: activity.key, kind, expectedVersion: attempt.rowVersion } });
  }
  function next() {
    if (!activity) { void run({ operation: "complete", body: { expectedVersion: attempt.rowVersion } }); return; }
    setFeedback(null); setHelp(null);
  }
  // Opening completed history must never start another attempt.
  const advance = !preview && !attempt.placement && initialAttempt.status === "open"
    && attempt.status === "completed" && hasNextActivity(state);
  const Surface = preview ? "div" : "main";
  const returnHref = safeLearningReturnHref(returnTo) ?? "/aprendizaje/mapa";
  const hasError = !busy && (pending || /No pudimos|rechazó|Recarga|no están disponibles/.test(message));
  const visibleActivity = feedback ? submittedActivity : activity;
  // Only the authorized current narrative is present; later case stages never enter the DOM.
  const promptParts = visibleActivity?.representation === "case" && visibleActivity.kind !== "case" ? visibleActivity.prompt.split("\n\n") : [];
  const prompt = promptParts.length > 1 ? promptParts.at(-1)! : visibleActivity?.prompt;
  const narrative = promptParts.length > 1 ? promptParts.slice(0, -1).join("\n\n") : null;
  const tools = activity && attempt.purpose !== "assessment" && ["single_choice", "short_answer", "constructed_response", "sequence", "match"].includes(activity.kind) ? <div>
    <div className={ui.tools}>
      {activity.hasHint !== false ? <button type="button" disabled={disabled} aria-label="Necesito ayuda" aria-pressed={help?.kind === "hint" && helpExpanded} onClick={() => requestHelp("hint")}><Lightbulb aria-hidden size={19} />Pista</button> : null}
      <button type="button" disabled={disabled} aria-label="Consultar fuente con ayuda" aria-pressed={help?.kind === "source" && helpExpanded} onClick={() => requestHelp("source")}><BookOpen aria-hidden size={19} />Fuente</button>
    </div>
    {helpExpanded && help?.activityKey === activity.key && help.kind !== "reveal" ? <aside className={ui.help} role="status">
      <h3>{help.kind === "source" ? "Fuente para practicar con ayuda" : "Pista"}</h3><button type="button" aria-label="Ocultar ayuda" onClick={() => setHelpExpanded(false)}><CaretUp aria-hidden size={18} /></button>
      <p>{help.text}</p><small>Práctica con ayuda</small>
    </aside> : null}
  </div> : null;
  return <Surface className={preview ? ui.session : `${ui.session} ${ui.immersive} ${ui.guided}`}><section aria-label="Sesión de aprendizaje" data-engine-version="guided-v2">
    <ActivityHeader title={attempt.placement ? "Prueba de conocimientos" : attempt.purpose === "review" ? "Repaso" : attempt.purpose === "assessment" ? "Comprobación" : (visibleActivity ?? submittedActivity)?.kind === "study" ? "Lectura" : "Práctica"} sessionLabel={preview ? "Vista previa · sin guardar progreso" : undefined} returnHref={returnHref} returnLabel={learningReturnLabel(returnHref)} onExit={preview ? onExit : undefined} completed={state?.completedActivities} total={state?.plannedRequiredActivities} details={<>
      <p>{pending ? "Pendiente de confirmar" : busy ? "Guardando…" : preview ? "Estado simulado" : "Progreso guardado"}</p>
      {attempt.status === "open" ? <p>Puedes salir y retomar la sesión con tus respuestas guardadas.</p> : null}
      {state ? <><RouteSignals state={state} />{attempt.status === "completed" ? <p>{state.nextAction.reason}</p> : null}</> : <p>No pudimos cargar el resumen de progreso confirmado.</p>}
      {state?.motivation ? <p>{state.motivation.totalXp} XP acumulados</p> : null}
      {attempt.status === "completed" && attempt.earnedXp === 0 ? <p>{attempt.placement
        ? "La prueba permite avanzar sin otorgar XP ni dominio."
        : attempt.acceptedResponses.every(response => response.answer.kind === "study")
          ? "Ganas XP al recordar y aplicar lo aprendido."
          : "Cada logro se premia una vez. Los repasos suman hasta 20 XP al día."}</p> : null}
    </>} />
    <p className="sr-only" role="status" aria-live="polite">{message}</p>
    {hasError ? <div className={ui.notice} role="alert"><p>{pending && (message.startsWith("Vuelve a iniciar") || message.startsWith("Espera un momento")) ? message : pending ? "Pendiente de confirmar. Reintenta para recuperar el resultado antes de continuar." : message}</p>
      {pending && message.startsWith("Vuelve a iniciar") ? <Link className="learning-secondary-button"
        href={`/acceder?${new URLSearchParams({ next: window.location.pathname + window.location.search })}`}>Iniciar sesión</Link> : null}
      {pending ? <button type="button" className="learning-primary-button" disabled={busy} onClick={() => void run()}>Reintentar solicitud pendiente</button>
        : <button type="button" className="learning-secondary-button" onClick={() => window.location.reload()}>Recargar estado confirmado</button>}
    </div> : null}
    {pending && !busy ? null : feedback ? <section key={view} className={ui.content}>
      <h2 className={ui.prompt}>{prompt}</h2>
      <AnswerRecap attempt={attempt} activityKey={feedback.activityKey} activity={submittedActivity} />
      <div className={ui.feedback} data-tone={feedback.score01 === 0 ? "incorrect" : feedback.score01 === null ? "neutral" : "correct"} role="status" aria-live="polite">
        <h3 ref={heading} tabIndex={-1}>{feedback.score01 === 0 ? <ArrowCounterClockwise aria-hidden size={23} /> : <CheckCircle aria-hidden size={23} />}{feedback.score01 === 1 ? "Respuesta correcta" : feedback.score01 === 0 ? "Vamos a reforzar este punto" : "Práctica registrada"}</h3>
        <PartialFeedback value={feedback.partialScore01} />
        {attempt.earnedXp ? <p>+{attempt.earnedXp} XP ganados en esta sesión</p> : null}
        {feedback.explanation ? <p>{feedback.explanation}</p> : null}
      </div>
      {feedback.commonError ? <details className={ui.disclosure}><summary>Qué conviene recordar</summary><p>{feedback.commonError}</p></details> : null}
      <FeedbackSources sources={feedback.sources ?? []} />
      {state && attempt.purpose !== "assessment" && feedback.score01 === 0 && <ConceptSummary state={state} compact />}
      <div className={ui.action}><button className="learning-primary-button" type="button" disabled={busy || pending} onClick={next}>{busy ? "Guardando…" : "Continuar"}<ArrowRight aria-hidden size={19} /></button></div>
    </section> : advance ? <ContinueSession automatic onNext={onNext} state={state} returnTo={returnTo} />
      : attempt.status === "completed" ? <section className={ui.completion}>
      <CheckCircle aria-hidden size={56} weight="duotone" />
      <h2 ref={heading} tabIndex={-1}>{attempt.placement ? attempt.placement.status === "passed" ? "Puedes avanzar a tu objetivo" : "Refuerza los conocimientos previos" : "Sesión completada"}</h2>
      {attempt.placement ? <p>{attempt.placement.status === "passed" ? "Ya puedes empezar el objetivo elegido." : "Practica los temas pendientes antes de avanzar."}</p> : null}
      {attempt.earnedXp ? <strong className={ui.reward}>+{attempt.earnedXp} XP</strong> : null}
      {preview ? <button type="button" className="learning-primary-button" onClick={onExit}>Cerrar vista previa</button> : <ContinueSession onNext={onNext} state={state} returnTo={returnTo} preferredObjectiveKey={attempt.placement?.status === "passed" ? attempt.placement.objectiveKey : attempt.placement?.failedObjectiveKeys[0]} />}
      <div className={ui.results}>
        <details className={ui.disclosure}><summary>Respuestas confirmadas</summary><div>{attempt.acceptedResponses.map((response, index) => <article key={response.activityKey}><h3>{attempt.placement ? `Pregunta ${index + 1} · ${response.score01 === null ? "Guardada" : response.score01 === 1 ? "Correcta" : "Por reforzar"}` : response.answer.kind === "study" ? "Lectura registrada" : "Respuesta guardada"}</h3>{attempt.placement && response.answer.kind === "short_answer" ? <p>Tu respuesta: {response.answer.text}</p> : null}<p>{response.feedback.explanation}</p><p>{response.feedback.commonError}</p><PartialFeedback value={response.feedback.partialScore01} /><FeedbackSources sources={response.feedback.sources ?? []} /></article>)}</div></details>
        {state && !pending && <ConceptSummary state={state} compact={!state.completedAt} />}
        {state && !pending ? <details className={ui.disclosure}><summary>Progreso y próximos repasos</summary><div><MaintenanceSessionSummary state={state} objectiveKeys={state.maintenance?.agenda.map(item => item.objectiveKey) ?? []} /></div></details> : null}
      </div>
      {!preview && returnHref !== "/aprendizaje/repaso" ? <Link href="/aprendizaje/repaso">Ver repasos pendientes</Link> : null}
    </section> : attempt.status !== "open" ? <section className={ui.completion}><h2 ref={heading} tabIndex={-1}>{attempt.status === "paused" ? "Sesión pausada" : "Sesión cerrada"}</h2><p>Tu historial se conserva.</p><Link href={returnHref} className="learning-primary-button">{learningReturnLabel(returnHref)}</Link></section>
      : activity ? <section key={activity.key} className={ui.content} aria-busy={busy}>
        {narrative ? <p className={ui.context}>{narrative}</p> : null}
        {attempt.placement ? <p>Pregunta {attempt.acceptedResponses.length + 1} del diagnóstico</p> : null}
        <h2 ref={heading} tabIndex={-1} className={ui.prompt}>{prompt}</h2>
        {attempt.accessiblePractice ? <p className={ui.notice} role="status">Práctica de texto o tabla. Después volverás a la imagen pendiente.</p> : null}
        <ActivityComposition assessment={attempt.purpose === "assessment"} key={activity.key} activity={activity} attemptId={attempt.attemptId} rowVersion={attempt.rowVersion} disabled={disabled} comparison={comparison} readImage={readImage} tools={tools} onSubmit={respond} onReveal={() => requestHelp("reveal")} onAlternative={() => { if (!disabled) void run({ operation: "alternative", body: { activityKey: activity.key, expectedVersion: attempt.rowVersion } }); }} />
      </section> : busy ? <p role="status">Guardando…</p>
        : <section className={ui.completion}><CheckCircle aria-hidden size={48} weight="duotone" /><h2 ref={heading} tabIndex={-1}>Respuestas guardadas</h2><p>Todo listo para cerrar esta sesión.</p><button type="button" className="learning-primary-button" disabled={disabled} onClick={() => void run({ operation: "complete", body: { expectedVersion: attempt.rowVersion } })}>{busy ? "Guardando…" : "Finalizar sesión"}</button></section>}
  </section></Surface>;
}
