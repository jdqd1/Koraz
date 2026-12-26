import { SubjectDirectoryScreen } from "@/components/subject-directory-screen";
import { PracticeLibraryScreen } from "@/components/practice-library-screen";
import { isStudyContentKind } from "@/lib/content-navigation";
import { getAllPublishedStudyCatalog, getSubjects, getPaidContentAccess } from "@/lib/server/content-api";
import { currentUserIsAdministrator } from "@/lib/server/current-user";
import { getStudySummaryCatalog } from "@/lib/study-catalog";

export const dynamic = "force-dynamic";

type SubjectsPageProps = {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
};

export default async function SubjectsPage({ searchParams }: SubjectsPageProps) {
  const params = await searchParams;
  const requestedKind = Array.isArray(params.tipo) ? params.tipo[0] : params.tipo;
  const kind = isStudyContentKind(requestedKind) ? requestedKind : undefined;
  if (kind === "quiz" || kind === "flashcards") return <PracticeLibraryScreen kind={kind} params={params} isAdministrator={await currentUserIsAdministrator()} />;
  const [result, isAdministrator, canReadPaid, contentResult] = await Promise.all([
    getSubjects(),
    currentUserIsAdministrator(),
    kind ? getPaidContentAccess() : undefined,
    kind
      ? getAllPublishedStudyCatalog()
      : Promise.resolve(null),
  ]);

  return (
    <SubjectDirectoryScreen
      canReadPaid={canReadPaid}
      available={result.status === "ready" && (!kind || contentResult?.status === "ready")}
      initialKind={kind}
      isAdministrator={isAdministrator}
      items={contentResult?.status === "ready" && kind
        ? getStudySummaryCatalog(contentResult.catalog.items, kind)
        : []}
      subjects={result.status === "ready" ? result.subjects : []}
    />
  );
}
