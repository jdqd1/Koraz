import { ReviewCenter } from "@/components/learning/review-center";
import { getLearningReviewCenter } from "@/lib/server/learning-review-center";
import { redirect } from "next/navigation";

export const dynamic = "force-dynamic";

export default async function LearningReviewPage({ searchParams }: {
  searchParams: Promise<{ minutos?: string; motor?: string; ruta?: string }>;
}) {
  const query = await searchParams;
  const requested = Number(query.minutos);
  const minutes = requested === 5 || requested === 20 ? requested : 10;
  if (query.motor === "guided-v2") redirect("/flashcards");
  return <ReviewCenter {...await getLearningReviewCenter(minutes)} minutes={minutes} />;
}
