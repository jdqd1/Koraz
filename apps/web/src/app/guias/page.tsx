import { GuideDashboardScreen } from "@/components/guide-dashboard-screen";
import { getAllPublishedStudyCatalog, getSubjects, getPaidContentAccess } from "@/lib/server/content-api";
import { currentUserIsAdministrator } from "@/lib/server/current-user";
import { getStudySummaryCatalog } from "@/lib/study-catalog";

export const dynamic = "force-dynamic";

export default async function GuidesPage() {
  const [result, subjectsResult, isAdministrator, canReadPaid] = await Promise.all([
    getAllPublishedStudyCatalog("guide"),
    getSubjects(),
    currentUserIsAdministrator(),
    getPaidContentAccess(),
  ]);
  const guides =
    result.status === "ready"
      ? getStudySummaryCatalog(result.catalog.items, "guide")
      : [];

  return (
    <GuideDashboardScreen
      canReadPaid={canReadPaid}
      available={result.status === "ready"}
      guides={guides}
      isAdministrator={isAdministrator}
      subjects={subjectsResult.status === "ready" ? subjectsResult.subjects : []}
    />
  );
}
