import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { ContentDraftSchema, PublishableContentDraftSchema, normalizeContentLearningIdentity, validateRoutePackage } from "../../../packages/contracts/src/index.js";
import { getLearningAdapter } from "../../../apps/api/src/guided-learning/adapters/registry.js";
import { hashLearningSnapshot } from "../../../apps/api/src/guided-learning/snapshot-hash.js";
import { abdominalCandidate } from "../../../apps/api/test/helpers/abdominal-candidate.js";

const read = (path: string) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const proposals = read("cuestionarios-candidatos.json") as {
  bancos: { title: string; items: { previousItemId: string; prompt: string; options: string[]; correctOptionIndex: number; explanation: string }[] }[];
};
const exercise = read("peritoneo-simulacion.json");
const normalized = (draft: unknown) => normalizeContentLearningIdentity(PublishableContentDraftSchema.parse(draft), randomUUID).value;
const banks = proposals.bancos.map(bank => {
  const slug = bank.title === "Peritoneo" ? "peritoneo" : "triangulos-del-cuello";
  const source = slug === "peritoneo"
    ? "https://openstax.org/books/anatomy-and-physiology-2e/pages/23-1-overview-of-the-digestive-system"
    : "https://anatomy.med.utah.edu/diganat/SOM/unit_3/lec/03_unit_2008.pdf";
  const draft = normalized({ kind: "quiz", slug, title: bank.title, summary: `Cuestionario de ${bank.title}`, topic: bank.title,
    content: { questions: bank.items.map(({ previousItemId, ...item }) => ({
      ...item, explanation: `${item.explanation}\n\nFuente: ${previousItemId === "14b4a46e-fee3-4f0c-811b-25aee3a68e77" ? "https://www.ncbi.nlm.nih.gov/books/NBK554488/" : source}`,
    })) },
  });
  assert(draft.kind === "quiz");
  return { slug, questions: draft.content.questions, oldIds: bank.items.map(item => item.previousItemId) };
});

const station = normalized({
  kind: "guide", slug: "maqueta-del-mesenterio", title: exercise.estacion.title,
  summary: exercise.estacion.objective, topic: "Peritoneo anatómico", catalogVisibility: "guided_only",
  content: { sections: [...exercise.estacion.sections.map((section: { heading: string; body: string }) => ({ ...section,
    body: section.body.replace("En esta estación ficticia, una cartulina", "Una cartulina"),
  })), { heading: "Fuente anatómica", body: exercise.fuente }], quiz: { questions: exercise.estacion.questions }, regions: ["Abdomen"] },
});
assert(station.kind === "guide");
const stationId = randomUUID();
const peritoneum = banks.find(bank => bank.slug === "peritoneo")!;
const peritoneumId = "84f082c4-6e64-4748-9a37-b89b6987ea03";
const { candidate, base } = abdominalCandidate();
const aliases = (route: typeof candidate) => {
  const activity = route.activities[13];
  assert(activity?.kind === "short_answer" && activity.key === "cava-r1");
  return activity.payload.acceptedAnswers;
};
assert(validateRoutePackage(candidate).publishable);

function revision(projection: "quiz" | "guide" | "flashcards", sourceContentId: string, sourceVersion: number, title: string, data: unknown) {
  const adapter = getLearningAdapter(projection);
  const payload = { content: adapter.parse(data), projection, sourceContentId, sourceVersion, title };
  return { projection, sourceContentId, sourceVersion, adapterKey: adapter.key, adapterVersion: adapter.version, payload, hash: hashLearningSnapshot(payload) };
}

const revisions = [
  revision("quiz", peritoneumId, 34, "Peritoneo", { questions: peritoneum.questions }),
  revision("guide", stationId, 1, station.title, station.content),
  revision("quiz", stationId, 1, station.title, station.content.quiz),
  revision("flashcards", stationId, 1, station.title, { cards: station.content.quiz.questions.map(question => ({
    id: question.id, itemKind: "question", memoryVersion: question.memoryVersion ?? 1, front: question.prompt,
    back: `${question.options[question.correctOptionIndex]}\n\n${question.explanation}`,
  })) }),
];
assert(ContentDraftSchema.safeParse(station).success);
const values = { banks, station: { id: stationId, ...station }, replacements: exercise.replacements,
  objective: { id: randomUUID(), title: exercise.estacion.objective, importance: 3 }, revisions,
  previousAliases: aliases(base), aliases: aliases(candidate) };
const sql = readFileSync(new URL("f08-materiales-release.sql", import.meta.url), "utf8");
const token = "__F08_JSON__";
assert(sql.includes(token) && !JSON.stringify(values).includes("$f08_values$"));
process.stdout.write(sql.replace(token, () => JSON.stringify(values)));
