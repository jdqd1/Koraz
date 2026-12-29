import { AppShell } from "@/components/app-shell";
import { AuthenticatedAppLayout } from "@/components/authenticated-app-layout";
import { FlashcardsScreen } from "@/components/flashcards/flashcards-screen";
import { getCurrentUser } from "@/lib/server/current-user";

export default async function FlashcardsPage() {
  const current = await getCurrentUser();
  return <AuthenticatedAppLayout>
    {current.status === "authenticated" && (
      <AppShell activeKey="flashcards" mainClassName="study-main" headerTitle="Flashcards">
        <FlashcardsScreen userId={current.user.id} key={current.user.id} guided={current.features.guidedLearning} />
      </AppShell>
    )}
  </AuthenticatedAppLayout>;
}
