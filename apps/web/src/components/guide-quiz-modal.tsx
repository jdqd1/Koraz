"use client";

import { ArrowCounterClockwise, ArrowRight, BookOpen, CheckCircle, Lightbulb, Trophy, X } from "@phosphor-icons/react";
import { hasDuplicateOptionText, type ContentItem } from "@cediah/contracts";
import { useEffect, useRef, useState } from "react";
import { useDialogFocus } from "@/lib/use-dialog-focus";
import { quizPerformance, studyProgress } from "@/lib/study-progress";

type QuizQuestion = Extract<ContentItem, { kind: "quiz" }>["content"]["questions"][number];

export function GuideQuizModal({
  exam,
  onClose,
  questions,
  returnLabel = "Volver a la guía",
  title,
}: {
  exam?: {
    save: (answers: number[]) => Promise<void>;
    restart: () => void;
  };
  onClose: () => void;
  questions: QuizQuestion[];
  returnLabel?: string;
  title: string;
}) {
  const answers = useRef<number[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [finished, setFinished] = useState(false);
  const [questionIndex, setQuestionIndex] = useState(0);
  const [score, setScore] = useState(0);
  const [selectedOption, setSelectedOption] = useState<number | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const dialogRef = useDialogFocus();
  const question = questions[questionIndex];
  const target = useRef<HTMLHeadingElement>(null);
  const feedback = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (submitted && !finished) feedback.current?.focus();
    else {
      dialogRef.current?.scrollTo(0, 0);
      target.current?.focus({ preventScroll: true });
    }
  }, [dialogRef, finished, questionIndex, submitted]);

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
    if (exam) answers.current[questionIndex] = optionIndex;
    setSelectedOption(optionIndex);
    setSubmitted(true);
    if (optionIndex === correctOptionIndex) setScore((current) => current + 1);
  }

  async function continueQuiz() {
    if (!submitted || saving) return;
    if (questionIndex === questions.length - 1) {
      if (exam) {
        setSaving(true);
        setError("");
        try {
          await exam.save(answers.current);
        } catch (e) {
          setError(e instanceof Error ? e.message : "No se pudo guardar el resultado.");
          return;
        } finally {
          setSaving(false);
        }
      }
      setFinished(true);
      return;
    }
    setQuestionIndex((current) => current + 1);
    setSelectedOption(null);
    setSubmitted(false);
  }

  const performance = quizPerformance(score, questions.length);
  const progress = studyProgress(questionIndex + Number(submitted), questions.length);

  function close() {
    if (saving) return;
    if (exam && !finished && answers.current.length && !window.confirm("¿Salir del examen sin guardar las respuestas?")) return;
    onClose();
  }

  return (
    <div className="guide-study-modal-backdrop" role="presentation" onMouseDown={(event) => {
      if (!exam && event.target === event.currentTarget) close();
    }}>
      <section
        aria-labelledby="guide-quiz-modal-title"
        aria-modal="true"
        className="guide-study-modal guide-quiz-modal"
        ref={dialogRef}
        role="dialog"
        tabIndex={-1}
        onKeyDown={(event) => {
          if (event.key === "Escape") close();
        }}
      >
        <header className="guide-study-modal-heading">
          <h2 id="guide-quiz-modal-title">{title}</h2>
          <button aria-label="Cerrar cuestionario" type="button" disabled={saving} onClick={close}><X aria-hidden="true" size={19} /></button>
        </header>

        {!exam && questions.some((entry) => hasDuplicateOptionText(entry.options)) ? (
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
              <h3 className="guide-quiz-prompt" ref={target} tabIndex={-1}>{question.prompt}</h3>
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
                <div ref={feedback} tabIndex={-1} className={`guide-quiz-feedback${selectedOption === correctOptionIndex ? " is-correct" : " is-incorrect"}`} role="status">
                  {selectedOption === correctOptionIndex
                    ? <CheckCircle aria-hidden="true" size={20} weight="fill" />
                    : <X aria-hidden="true" size={20} weight="bold" />}
                  <div>
                    <strong>{selectedOption === correctOptionIndex ? "Respuesta correcta" : "Respuesta incorrecta"}</strong>
                    {selectedOption !== correctOptionIndex && <p>La respuesta correcta es {question.options[correctOptionIndex]}.</p>}
                    {question.explanation && <p>{question.explanation}</p>}
                  </div>
                </div>
              )}
            </div>
            {submitted && (
              <footer className="guide-study-modal-actions">
                {error && <p role="alert">{error}</p>}
                <button className="is-primary" type="button" disabled={saving} onClick={continueQuiz}>
                  {saving ? "Guardando…" : error ? "Reintentar" : questionIndex === questions.length - 1 ? "Ver resultado" : "Siguiente"}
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
            <h3 ref={target} tabIndex={-1}>{performance.percentage}%</h3>
            <h4>{performance.title}</h4>
            <strong>{score} de {questions.length} respuestas correctas</strong>
            <p>{exam ? "Resultado guardado en el banco de preguntas." : "Práctica libre. El resultado se borra al cerrar y no cambia tu ruta."}</p>
            <div>
              <button type="button" onClick={exam?.restart ?? restart}><ArrowCounterClockwise aria-hidden="true" size={17} /> Repetir</button>
              <button className="is-primary" type="button" onClick={onClose}>{returnLabel}</button>
            </div>
          </div>
        )}
      </section>
    </div>
  );
}
