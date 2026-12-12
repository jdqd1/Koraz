import { redirect } from "next/navigation";
import { LearningFallback } from "@/components/learning/learning-home-screen";
import { getCurrentUser } from "@/lib/server/current-user";
import { getLearningOverview } from "@/lib/server/learning-overview";

export const dynamic = "force-dynamic";

export default async function LearningPage() {
  const current = await getCurrentUser();
  if (current.status !== "authenticated" || !current.features.guidedLearning) return null;
  if (current.features.guidedLearningMap) redirect("/aprendizaje/mapa");

  const overview = await getLearningOverview();
  return (
    <LearningFallback
      paths={overview.paths}
      unavailable={overview.v1Unavailable || overview.v2Unavailable}
      states={overview.v2Routes.flatMap(route => route.state ? [route.state] : [])}
    />
  );
}
