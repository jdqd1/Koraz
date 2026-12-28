import type { RouteActivity } from "@cediah/contracts";
import { presetSizeV2 } from "./visual-presets";
import { activityTypesV2, type ActivityPresetV2 } from "./activity-model";

export const activityCatalogV2: Record<ActivityPresetV2, { purpose: string; count: number }> = {
  study: { purpose: "Introduce un concepto o muestra un ejemplo resuelto antes de que el estudiante practique.", count: 1 },
  single_choice: { purpose: "Pide elegir entre alternativas parecidas para detectar una confusión concreta.", count: 1 },
  short_answer: { purpose: "Pide recordar un término sin pistas y comparar la respuesta con el modelo.", count: 1 },
  constructed_response: { purpose: "Pide que explique su razonamiento y lo compare con un modelo y criterios de revisión.", count: 1 },
  card: { purpose: "Para repasar de memoria, el estudiante escribe la respuesta, revela el modelo y se autoevalúa.", count: 1 },
  match: { purpose: "Asocia pares, como estructuras y funciones.", count: 1 },
  image_target: { purpose: "Pide localizar o etiquetar estructuras en una imagen.", count: 1 },
  sequence: { purpose: "Pide ordenar las etapas de un proceso cuando importa qué ocurre antes y qué ocurre después.", count: 1 },
  case: { purpose: "Presenta datos por etapas y vincula una pregunta a cada una para practicar decisiones.", count: 1 },
  comparison: { purpose: "Para contrastar conceptos parecidos, pide elegir un rasgo para cada fila de la tabla.", count: 1 },
  causal_map: { purpose: "Pide asociar cada causa con su efecto mediante pares unidos por flechas.", count: 1 },
  mechanism: { purpose: "Pide ordenar un proceso, explicar el mecanismo y predecir qué cambia si se interrumpe un paso.", count: presetSizeV2("mechanism") },
  error: { purpose: "Pide identificar un error, corregirlo y aplicar la corrección en un caso distinto.", count: presetSizeV2("error") },
  guided: { purpose: "Muestra un ejemplo resuelto, retira parte de la ayuda y termina con un problema nuevo.", count: presetSizeV2("guided") },
  reasoning: { purpose: "Guía la elección del dato y la regla, pide justificar el resultado y compruébalo con otro caso.", count: presetSizeV2("reasoning") },
  prediction: { purpose: "Pide predecir un efecto, justificarlo y revisar la decisión cuando cambia un dato.", count: presetSizeV2("prediction") },
};

export const activityPresetGroupsV2: { label: string; presets: RouteActivity["kind"][] }[] = [
  { label: "Aprender", presets: ["study"] },
  { label: "Preguntas", presets: ["single_choice", "short_answer"] },
  { label: "Visuales y casos", presets: ["match", "image_target", "sequence", "case"] },
];

export const activityModesV2: Partial<Record<ActivityPresetV2, ActivityPresetV2[]>> = {
  study: ["study", "guided"],
  short_answer: ["short_answer", "constructed_response", "card"],
  match: ["match", "comparison", "causal_map"],
  sequence: ["sequence", "mechanism"],
  case: ["case", "reasoning", "prediction", "error"],
};

export function activityGroupLabelV2(kind: RouteActivity["kind"]) {
  return kind === "short_answer" ? "Respuesta abierta" : activityTypesV2[kind];
}

export const modeLabelsV2: Partial<Record<ActivityPresetV2, string>> = {
  study: "Lectura", match: "Pares", causal_map: "Causa y efecto",
  sequence: "Solo ordenar", case: "Personalizado",
};

// Examples belong only to the picker. Creation always uses the existing empty presets.
export function activityExampleV2(preset: ActivityPresetV2): RouteActivity[] {
  const base = { key: "example", objectiveKey: "example-objective", relatedObjectiveKeys: [], phase: "retrieve" as const,
    required: true, sourceKeys: [], representation: "text" as const, equivalenceKey: "example-family", hints: [], use: "learning" as const,
    prompt: "", feedback: { explanation: "Recuperar de memoria permite comprobar qué recuerdas antes de volver a leer.", commonError: "", sourceKeys: [] }, misconceptionMappings: [], alternativeActivityKey: null };
  const choice: Extract<RouteActivity, {kind: "single_choice"}> = { ...base, key: "example-choice", kind: "single_choice", prompt: "¿Qué acción te ayuda a comprobar qué recuerdas?", payload: { options: [{ key: "a", text: "Responder sin consultar la guía" }, { key: "b", text: "Volver a leer antes de responder" }], correctKey: "a", distractorFeedback: { b: "Primero intenta recuperar la respuesta." } } };
  const constructed: Extract<RouteActivity, {kind: "constructed_response"}> = { ...base, key: "example-constructed", kind: "constructed_response", prompt: preset === "card" ? "¿Qué significa recuperar un conocimiento de memoria?" : "Explica cómo combinarías lectura y práctica en una sesión de estudio.", payload: { modelAnswer: preset === "card" ? "Recordar una idea e intentar responder sin consultar el material. Después puedes comparar con el modelo y corregir errores." : "Primero lee para comprender. Después responde sin consultar el material y revisa la explicación para corregir errores.", rubric: [{ key: "criterion", criterion: "Incluye un intento sin consultar el material", example: "Responder una pregunta antes de volver a leer." }], verificationActivityKey: "example-choice" } };
  const sequence: RouteActivity = { ...base, kind: "sequence", prompt: "Ordena los pasos de una sesión de estudio.", payload: { items: [{ key: "review", text: "Revisar la explicación" }, { key: "read", text: "Leer para comprender" }, { key: "answer", text: "Responder de memoria" }], acceptedOrders: [["read", "answer", "review"]], whyActivityKey: preset === "mechanism" ? constructed.key : null } };
  function decision(key: string, prompt: string, correct: string, other: string, explanation: string): RouteActivity {
    return { ...choice, key, prompt, representation: "case", phase: "apply", feedback: { ...base.feedback, explanation },
      payload: { options: [{ key: "b", text: other }, { key: "a", text: correct }], correctKey: "a", distractorFeedback: { b: explanation } } };
  }
  function explain(prompt: string, modelAnswer: string, criterion: string, verificationActivityKey: string): RouteActivity {
    return { ...constructed, prompt, representation: "case", phase: "elaborate", feedback: { ...base.feedback, explanation: modelAnswer },
      payload: { modelAnswer, rubric: [{ key: "why", criterion, example: modelAnswer }], verificationActivityKey } };
  }
  function scenario(prompt: string, steps: [string, RouteActivity][]): RouteActivity[] {
    return [{ ...base, kind: "case", representation: "case", prompt, payload: {
      stages: steps.map(([narrative, item]) => ({ key: item.key, narrative, childActivityKey: item.key })),
    } }, ...steps.map(([, item]) => item)];
  }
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
    case "mechanism": return [sequence, explain("¿Por qué intentar responder antes de revisar la explicación?",
      "Sin pistas puedes distinguir lo que recuerdas de lo que solo reconoces.", "Distingue recordar de reconocer", "predict"),
      decision("predict", "Si ves la solución antes de responder, ¿qué será más difícil saber?", "Qué recordabas sin pistas", "Qué decía la solución",
        "Al ver el modelo ya tienes una pista.")];
    case "error": return scenario("Revisa el razonamiento de Ana.", [
      ["Ana reconoce la guía al releerla y cree que ya puede explicarla sin mirar.",
        decision("detect", "¿En qué se equivoca?", "Confunde reconocer con recordar", "Usa una guía para estudiar", "Reconocer algo al verlo no implica poder explicarlo de memoria.")],
      ["Ana quiere comprobar qué recuerda.", explain("¿Qué le propondrías y por qué?", "Cerrar la guía, explicar el tema y después comparar para detectar omisiones.", "Propone una prueba sin pistas", "verify")],
      ["Luis siempre ve ambas caras de sus tarjetas.", decision("verify", "¿Qué cambio pondría a prueba su memoria?", "Ocultar el reverso hasta responder", "Leer ambas caras dos veces", "Retrasar la solución permite responder sin pistas.")],
    ]);
    case "guided": {
      const example = (key: "worked_example" | "partial_example", prompt: string, body: string): RouteActivity => ({
        ...base, key: key.replace("_", "-"), kind: "study", phase: "learn", representation: "case", prompt, payload: { body, assetKey: null, focusSpans: [], scaffold: key },
      });
      return scenario("Calcula una proporción.", [
        ["De 20 estudiantes, 5 aciertan.", example("worked_example", "Observa el cálculo.", "Divido los 5 aciertos entre los 20 participantes y multiplico por 100. El resultado es 25 %.")],
        ["Ahora aciertan 12 de 30.", example("partial_example", "Identifica el total.", "El denominador es 30. Completa el cálculo con la cantidad de aciertos.")],
        ["Aciertan 12 de 30.", explain("¿Qué porcentaje acertó? Explica tu cálculo.", "12 dividido entre 30 y multiplicado por 100 da 40 %.", "Divide entre el total", "transfer")],
        ["En otro grupo fallan 6 de 24.", decision("transfer", "¿Qué porcentaje acertó?", "75 %", "25 %", "Acertaron 18 de 24.")],
      ]);
    }
    case "reasoning": return scenario("Interpreta los resultados de un grupo.", [
      ["De 50 inscritos, 40 participaron y 30 aprobaron.", decision("data", "¿Cuál es el total de participantes?", "40", "50", "Diez personas no participaron.")],
      ["Aprobaron 30 de 40 participantes.", decision("rule", "¿Qué fracción representa los aprobados entre participantes?", "30/40", "30/50", "La pregunta se refiere a quienes participaron.")],
      ["Un informe afirma que aprobó el 60 % de los participantes.", explain("¿Cómo corregirías el informe?", "Aprobó el 75 % de los participantes. El 60 % corresponde a los inscritos.", "Justifica el denominador", "transfer")],
      ["En otro grupo aprobaron 9 de 12 participantes y había 20 inscritos.", decision("transfer", "¿Qué porcentaje de inscritos aprobó?", "45 %", "75 %", "Entre los inscritos aprobaron 9 de 20.")],
    ]);
    case "prediction": return scenario("Predice cómo cambia una proporción.", [
      ["Hay 4 fichas rojas y 6 azules. Añades 2 rojas.", decision("predict", "¿Qué pasa con la proporción de rojas?", "Aumenta", "Se mantiene", "Las rojas pasan de 4 de 10 a 6 de 12.")],
      ["Ahora hay 6 fichas de cada color.", explain("¿Por qué cambió la proporción?", "Solo añadimos rojas. Su proporción pasó del 40 % al 50 %.", "Relaciona las rojas con el total", "change")],
      ["Desde las 6 de cada color duplicas ambas cantidades.", decision("change", "¿Qué ocurre ahora?", "Se mantiene en el 50 %", "Aumenta de nuevo", "Se duplicaron tanto las rojas como el total.")],
    ]);
    case "case": return [{ ...base, kind: "case", representation: "case", prompt: "Ayuda a organizar una sesión de estudio.", payload: { stages: [{ key: "first", narrative: "Tras releer la guía, Ana cree que recuerda todo.", childActivityKey: choice.key }, { key: "second", narrative: "Ahora quiere comprobar lo que recuerda y decidir qué necesita repasar.", childActivityKey: constructed.key }] } }, choice, constructed];
  }
}
