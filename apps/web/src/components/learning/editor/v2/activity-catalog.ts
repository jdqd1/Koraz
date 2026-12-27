import type { RouteActivity } from "@cediah/contracts";
import type { ActivityPresetV2 } from "./activity-model";

export const activityCatalogV2: Record<ActivityPresetV2, { purpose: string; count: number }> = {
  study: { purpose: "Introduce un concepto o muestra un ejemplo resuelto antes de que el estudiante practique.", count: 1 },
  single_choice: { purpose: "Pide elegir entre alternativas parecidas para detectar una confusión concreta.", count: 1 },
  short_answer: { purpose: "Comprueba si recuerda un término o dato sin pistas. Indica qué variantes aceptarás.", count: 1 },
  constructed_response: { purpose: "Pide que explique su razonamiento y lo compare con un modelo y criterios de revisión.", count: 1 },
  card: { purpose: "Para repasar de memoria, el estudiante escribe la respuesta, revela el modelo y se autoevalúa.", count: 1 },
  match: { purpose: "Pide asociar elementos de dos grupos, como estructuras y funciones.", count: 1 },
  image_target: { purpose: "Pide localizar o etiquetar estructuras en una imagen.", count: 1 },
  sequence: { purpose: "Pide ordenar las etapas de un proceso cuando importa qué ocurre antes y qué ocurre después.", count: 1 },
  case: { purpose: "Presenta datos por etapas y vincula una pregunta a cada una para practicar decisiones.", count: 1 },
  comparison: { purpose: "Para contrastar conceptos parecidos, pide elegir un rasgo para cada fila de la tabla.", count: 1 },
  causal_map: { purpose: "Pide asociar cada causa con su efecto mediante pares unidos por flechas.", count: 1 },
  mechanism: { purpose: "Crea dos actividades para ordenar un proceso y explicar por qué un paso lleva al siguiente.", count: 2 },
  error: { purpose: "Crea un caso con dos preguntas para identificar un error frecuente y explicar cómo corregirlo.", count: 3 },
};

export const activityPresetGroupsV2: { label: string; presets: ActivityPresetV2[] }[] = [
  { label: "Estudio", presets: ["study"] },
  { label: "Preguntas", presets: ["single_choice", "short_answer", "constructed_response", "card"] },
  { label: "Visuales y casos", presets: ["match", "image_target", "sequence", "case", "comparison", "causal_map"] },
  { label: "Actividades guiadas", presets: ["mechanism", "error"] },
];

// Examples belong only to the picker. Creation always uses the existing empty presets.
export function activityExampleV2(preset: ActivityPresetV2): RouteActivity[] {
  const base = { key: "example", objectiveKey: "example-objective", relatedObjectiveKeys: [], phase: "retrieve" as const,
    required: true, sourceKeys: [], representation: "text" as const, equivalenceKey: "example-family", hints: [], use: "learning" as const,
    prompt: "", feedback: { explanation: "Recuperar de memoria permite comprobar qué recuerdas antes de volver a leer.", commonError: "", sourceKeys: [] }, misconceptionMappings: [], alternativeActivityKey: null };
  const choice: RouteActivity = { ...base, key: "example-choice", kind: "single_choice", prompt: "¿Qué acción te ayuda a comprobar qué recuerdas?", payload: { options: [{ key: "a", text: "Responder sin consultar la guía" }, { key: "b", text: "Volver a leer antes de responder" }], correctKey: "a", distractorFeedback: { b: "Primero intenta recuperar la respuesta." } } };
  const constructed: RouteActivity = { ...base, key: "example-constructed", kind: "constructed_response", prompt: preset === "card" ? "¿Qué significa recuperar un conocimiento de memoria?" : "Explica cómo combinarías lectura y práctica en una sesión de estudio.", payload: { modelAnswer: preset === "card" ? "Recordar una idea e intentar responder sin consultar el material. Después puedes comparar con el modelo y corregir errores." : "Primero lee para comprender. Después responde sin consultar el material y revisa la explicación para corregir errores.", rubric: [{ key: "criterion", criterion: "Incluye un intento sin consultar el material", example: "Responder una pregunta antes de volver a leer." }], verificationActivityKey: "example-choice" } };
  const sequence: RouteActivity = { ...base, kind: "sequence", prompt: "Ordena los pasos de una sesión de estudio.", payload: { items: [{ key: "review", text: "Revisar la explicación" }, { key: "read", text: "Leer para comprender" }, { key: "answer", text: "Responder de memoria" }], acceptedOrders: [["read", "answer", "review"]], whyActivityKey: preset === "mechanism" ? constructed.key : null } };
  switch (preset) {
    case "study": return [{ ...base, kind: "study", phase: "learn", prompt: "Lee antes de comenzar la práctica.", payload: { body: "Estudiar combina comprensión y práctica.\n\nLee una sección de la guía, intenta responder de memoria y revisa después la explicación. Así puedes identificar qué necesitas volver a practicar.", focusSpans: [{ start: 0, end: 40 }], assetKey: null, scaffold: "explanation" } }];
    case "single_choice": return [choice];
    case "short_answer": return [{ ...base, kind: "short_answer", prompt: "¿Cómo se llama el material de preguntas con anverso y reverso?", payload: { acceptedAnswers: ["tarjeta", "flashcard"], maxChars: 100, modelAnswer: "Tarjeta o flashcard", normalization: "nfkc-lower-space" } }];
    case "card": case "constructed_response": return [constructed];
    case "causal_map": return [{ ...base, kind: "match", prompt: "Relaciona cada acción con su efecto.", payload: { presentation: "causal_map",
      prompts: [{ key: "hide", text: "Ocultar la respuesta" }, { key: "check", text: "Comparar con el modelo" }],
      choices: [{ key: "gaps", text: "Detectar omisiones" }, { key: "recall", text: "Recordar sin pistas" }],
      correctByPrompt: { hide: "recall", check: "gaps" }, allowReuse: false, edges: [] } }];
    case "comparison": return [{ ...base, kind: "match", prompt: "¿Qué distingue a estas dos preguntas?", payload: { presentation: "comparison_table",
      prompts: [{ key: "short", text: "Respuesta breve" }, { key: "choice", text: "Elección única" }],
      choices: [{ key: "choose", text: "Se elige una opción" }, { key: "write", text: "Se escribe sin opciones" }],
      correctByPrompt: { short: "write", choice: "choose" }, allowReuse: false, edges: [] } }];
    case "match": return [{ ...base, kind: "match", prompt: "Relaciona cada material con su uso.", payload: { presentation: "pairs", prompts: [{ key: "guide", text: "Guía de estudio" }, { key: "card", text: "Tarjeta" }], choices: [{ key: "understand", text: "Comprender un tema" }, { key: "recall", text: "Recuperar de memoria" }], correctByPrompt: { guide: "understand", card: "recall" }, allowReuse: false, edges: [] } }];
    case "image_target": return [{ ...base, kind: "image_target", representation: "image", prompt: "Señala una zona de la imagen.", payload: { assetKey: "example-image", mode: "hotspot", targets: [{ key: "zone", prompt: "Señala una zona", polygon: [], label: "" }], labels: [], correctLabelByTarget: {}, accessibleAlternativeKey: choice.key, masking: "no_labels" } }];
    case "sequence": return [sequence];
    case "mechanism": return [sequence, {
      ...constructed, prompt: "¿Por qué conviene intentar responder antes de revisar la explicación?",
      payload: { ...constructed.payload, modelAnswer: "Sin la explicación a la vista puedes distinguir lo que recuerdas de lo que solo reconoces al leer. Después puedes corregir lo que faltó.",
        rubric: [{ key: "criterion", criterion: "Distingue recordar sin pistas de reconocer al leer", example: "Ver la respuesta puede dar una falsa sensación de dominio." }] },
    }];
    case "error": return [
      { ...base, kind: "case", representation: "case", prompt: "Revisa el razonamiento de Ana.", payload: { stages: [
        { key: "first", narrative: "Ana dice «Al releer la guía todo me resulta familiar, así que ya puedo explicarlo sin mirar».", childActivityKey: choice.key },
        { key: "second", narrative: "Ana quiere comprobar si puede explicar el tema por sí sola.", childActivityKey: constructed.key },
      ] } },
      { ...choice, prompt: "¿En qué se equivoca?", payload: { ...choice.payload,
        options: [{ key: "a", text: "Confunde reconocer con recordar" }, { key: "b", text: "Usa una guía para estudiar" }],
        distractorFeedback: { b: "La guía ayuda a estudiar. La duda es qué recuerda sin mirarla." } } },
      { ...constructed, prompt: "¿Qué le propondrías hacer y por qué?", payload: { ...constructed.payload,
        modelAnswer: "Que cierre la guía, explique el tema de memoria y luego compare. Así descubrirá qué ideas aún necesita repasar." } },
    ];
    case "case": return [{ ...base, kind: "case", representation: "case", prompt: "Ayuda a organizar una sesión de estudio.", payload: { stages: [{ key: "first", narrative: "Una estudiante vuelve a leer la guía y siente que recuerda todo, pero aún no ha intentado responder sin verla.", childActivityKey: choice.key }, { key: "second", narrative: "Ahora quiere comprobar lo que recuerda y decidir qué necesita repasar.", childActivityKey: constructed.key }] } }, choice, constructed];
  }
}
