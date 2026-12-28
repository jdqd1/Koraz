import { AppShell } from "@/components/app-shell";
import { AuthenticatedAppLayout } from "@/components/authenticated-app-layout";
import { QuestionBankScreen } from "@/components/question-bank";
import { getCurrentUser } from "@/lib/server/current-user";

export default async function BankPage() {
  const current = await getCurrentUser();
  return <AuthenticatedAppLayout>
    {current.status === "authenticated" && (
      <AppShell activeKey="bank" mainClassName="study-main" headerTitle="Banco de preguntas">
        <QuestionBankScreen key={current.user.id} />
      </AppShell>
    )}
  </AuthenticatedAppLayout>;
}
