import { AccessProvider } from "@/components/access-context";
import { InteractiveTermEditorBridge } from "@/components/interactive-term-editor-bridge";
import { GuideDashboardScreen } from "@/components/guide-dashboard-screen";
import { summarizeContentItem } from "@/lib/study-catalog";
import { ContentStudio } from "@/components/content-studio";
import { ContentDetailScreen } from "@/components/content-detail-screen";
import { notFound } from "next/navigation";
import type { ContentItem, RichTextDocument, Subject } from "@cediah/contracts";
const visualSubjects: Subject[] = ["Fisiología", "Anatomía", "Histología", "Cardiología"].map((name, index) => ({
  contentCount: 0,
  id: `a1000000-0000-4000-8000-${String(201 + index).padStart(12, "0")}`,
  name,
  slug: name.toLocaleLowerCase("es").normalize("NFD").replace(/[\u0300-\u036f]/g, ""),
}));

const dashboardGuides: ContentItem[] = [
  ["Ventilación alveolar", "Fisiología", "Comprende el intercambio de gases y los factores que modifican la ventilación."],
  ["Columna vertebral", "Anatomía", "Organización general de la columna vertebral."],
  ["Potenciales de acción", "Fisiología", "Repasa las fases y los canales que sostienen la excitabilidad celular."],
  ["Tejido epitelial", "Histología", "Reconoce sus tipos, funciones y características microscópicas."],
  ["Ciclo cardíaco", "Cardiología", "Relaciona presiones, válvulas y eventos eléctricos durante cada fase."],
].map(([title, topic, summary], index) => ({
  asset: null,
  authorUserId: "a1000000-0000-4000-8000-000000000001",
  content: { document: null, keyPoints: [], quiz: { questions: [] }, regions: [], sections: [] },
  createdAt: `2026-09-${String(20 + index).padStart(2, "0")}T12:00:00.000Z`,
  estimatedMinutes: 8 + index * 2,
  featured: false,
  id: `a1000000-0000-4000-8000-${String(100 + index).padStart(12, "0")}`,
  kind: "guide" as const,
  publishedAt: `2026-09-${String(20 + index).padStart(2, "0")}T12:00:00.000Z`,
  slug: `guia-visual-${index + 1}`,
  status: "published" as const,
  subjectIds: visualSubjects.filter((subject) => subject.name === topic).map((subject) => subject.id),
  summary: summary!,
  title: title!,
  topic: topic!,
  updatedAt: `2026-09-${String(20 + index).padStart(2, "0")}T12:00:00.000Z`,
}));

function readerParagraph(text: string) {
  return {
    type: "paragraph",
    content: text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part) => part.startsWith("**")
      ? { type: "text", text: part.slice(2, -2), marks: [{ type: "bold" }] }
      : { type: "text", text: part }),
  };
}

const readerDocument = {
  type: "doc",
  content: [
    readerParagraph("La **columna vertebral o raquis** constituye el eje óseo del cuello y del tronco. Está formada por una sucesión de vértebras que combina dos propiedades aparentemente opuestas: **resistencia**, necesaria para sostener y transmitir cargas, y **movilidad**, indispensable para orientar la cabeza y el tronco. Además, la superposición de los forámenes vertebrales forma el **conducto vertebral**, que protege las estructuras nerviosas contenidas en su interior. En la disposición más frecuente se reconocen **7 vértebras cervicales, 12 torácicas, 5 lumbares y una porción pélvica formada por el sacro y el cóccix**; las piezas sacras y coccígeas se fusionan en grado variable con la edad."),
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Organización general y vértebra tipo" }] },
    readerParagraph("Las vértebras libres presentan caracteres regionales muy marcados, pero conservan un plan estructural común. Cada vértebra posee un **cuerpo vertebral**, situado anteriormente, y un **arco vertebral**, situado posteriormente. Ambos delimitan el **foramen vertebral**. El cuerpo es el principal elemento de sustentación y aumenta progresivamente de volumen hacia las regiones inferiores de la columna, donde debe soportar cargas mayores. El arco vertebral se une al cuerpo mediante los **pedículos** y se completa posteriormente por las **láminas**."),
    { type: "heading", attrs: { level: 3 }, content: [{ type: "text", text: "Partes de la vértebra" }] },
    readerParagraph("La relación entre el cuerpo y el arco vertebral permite reconocer las estructuras de una vértebra típica. [1]"),
    { type: "blockquote", content: [readerParagraph("Punto clave: el foramen vertebral está delimitado por el cuerpo y el arco vertebral.")] },
    { type: "table", content: [
      { type: "tableRow", content: [
        { type: "tableHeader", content: [readerParagraph("Elemento")] },
        { type: "tableHeader", content: [readerParagraph("Características generales")] },
        { type: "tableHeader", content: [readerParagraph("Papel principal")] },
      ] },
      { type: "tableRow", content: [
        { type: "tableCell", content: [readerParagraph("Cuerpo vertebral")] },
        { type: "tableCell", content: [readerParagraph("Masa ósea anterior con caras superior e inferior para los discos")] },
        { type: "tableCell", content: [readerParagraph("Sustentación y transmisión de cargas")] },
      ] },
      { type: "tableRow", content: [
        { type: "tableCell", content: [readerParagraph("Pedículos")] },
        { type: "tableCell", content: [readerParagraph("Unen el cuerpo y el arco vertebral")] },
        { type: "tableCell", content: [readerParagraph("Forman las paredes del conducto vertebral")] },
      ] },
    ] },
    { type: "heading", attrs: { level: 2 }, content: [{ type: "text", text: "Referencias" }] },
    { type: "orderedList", content: [{ type: "listItem", content: [readerParagraph("[1] Atlas de anatomía de la columna vertebral.")] }] },
  ],
} as RichTextDocument;


export default async function LocalPage({ searchParams }: { searchParams: Promise<{ reader?: string; ordering?: string }> }) {
  if (process.env.NODE_ENV !== "development") notFound();
  const items = structuredClone(dashboardGuides);
  const guide = items[1] as Extract<ContentItem, { kind: "guide" }>;
  guide.content.document = readerDocument;
  guide.content.keyPoints = [
    "Las vértebras libres presentan caracteres regionales muy marcados",
    "El foramen vertebral está delimitado por el cuerpo y el arco vertebral",
    ...Array.from({ length: 16 }, (_, i) => `Punto manual ${i + 1}. Ejemplo de una tarjeta con contenido extenso para comprobar el desplazamiento del panel.`),
  ];
  guide.content.cards = [
    { id: "a1000000-0000-4000-8000-000000000301", memoryVersion: 1, front: "¿Qué estructuras delimitan el foramen vertebral?", back: "El cuerpo y el arco vertebral." },
    { id: "a1000000-0000-4000-8000-000000000302", memoryVersion: 1, front: "¿Qué conecta el cuerpo con el arco vertebral?", back: "Los pedículos." },
  ];
  guide.content.quiz.questions = Array.from({ length: 8 }, (_, i) => ({
    prompt: `¿Qué elemento de la vértebra se muestra en la ilustración ${i + 1}?`,
    options: ["Cuerpo vertebral", "Pedículo de la vértebra y otras estructuras relacionadas"],
    correctOptionIndex: 0,
    explanation: "Ejemplo de explicación de la respuesta.",
  }));
  const { ordering } = await searchParams;
  if (ordering) {
    for (const [index, entry] of items.entries()) {
      entry.subjectIds = guide.subjectIds;
      entry.topic = ["Tórax", "Columna", "Tórax", "Cabeza", "Tórax"][index]!;
    }
    if (ordering === "student") {
      return <GuideDashboardScreen available subjects={visualSubjects} guides={items.map(summarizeContentItem)} />;
    }
  }
  guide.status = "draft";
  if ((await searchParams).reader) return <ContentDetailScreen item={guide} trackView={false} />;
  return (
    <AccessProvider roles={["administrator"]}>
      <InteractiveTermEditorBridge />
      <script id="mock-data" type="application/json">{JSON.stringify(guide)}</script>
      <ContentStudio initialWorkspace={{
        subjects: visualSubjects,
        roles: ["administrator"],
        items,
        topics: [],
        capabilities: {
          canCreate: true, canEditAll: true, canManageTaxonomy: true, canDeleteContent: true,
          canPublish: true, canReview: true, canUpload: true,
        },
      }} />
    </AccessProvider>
  );
}
