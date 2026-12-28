import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-shell";
import { BankManager } from "@/components/question-bank-admin";
import { getAdminRoleUser } from "@/lib/server/admin-role-api";
import { getCurrentUser } from "@/lib/server/current-user";

export default async function BankAdminPage() {
  const current = await getCurrentUser();
  if (current.status === "anonymous") redirect("/acceder?next=/panel/banco-de-preguntas");
  if (current.status !== "authenticated") return <p role="alert">Sesión no disponible.</p>;
  const admin = await getAdminRoleUser(current.user.email);
  if (admin.status !== "ready") return <p role="alert">{admin.status === "forbidden" ? "Acceso restringido." : "No se pudo comprobar el acceso."}</p>;
  return <AppShell activeKey="bank-admin" isAdministrator mainClassName="study-main" headerTitle="Banco de preguntas">
    <BankManager />
  </AppShell>;
}
