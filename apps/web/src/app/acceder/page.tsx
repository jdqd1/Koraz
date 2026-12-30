import Link from "next/link";
import { AuthForm } from "@/components/auth-form";
import styles from "./access.module.css";
import { CediahLogo } from "@/components/cediah-logo";
import { getSafeNextPath } from "@/lib/auth/validation";

type AccessPageProps = {
  searchParams: Promise<{
    error?: string;
    mensaje?: string;
    next?: string;
    modo?: string;
  }>;
};

const callbackErrorMessages: Record<string, string> = {
  confirmacion: "El enlace de acceso no es válido o ya expiró. Solicita uno nuevo.",
  configuracion: "El acceso no está disponible en este ambiente.",
  sesion: "Tu sesión terminó. Inicia sesión de nuevo para continuar.",
};

const authMessages: Record<string, string> = {
  "sesiones-cerradas": "Cerramos todas tus sesiones. Inicia sesión para continuar.",
  "contrasena-actualizada":
    "Tu contraseña fue actualizada. Inicia sesión con la nueva contraseña.",
};

export default async function AccessPage({ searchParams }: AccessPageProps) {
  const { error, mensaje, modo, next } = await searchParams;
  const mode = modo === "registro" ? "sign-up" : "sign-in";
  const nextPath = getSafeNextPath(next);
  const toggleParameters = new URLSearchParams();
  if (mode !== "sign-up") toggleParameters.set("modo", "registro");
  if (nextPath !== "/dashboard") toggleParameters.set("next", nextPath);
  const toggleHref = `/acceder${toggleParameters.size ? `?${toggleParameters}` : ""}`;

  return (
    <main className={styles.page}>
      <Link className={styles.brand} href="/" aria-label="Koraz, inicio">
        <CediahLogo priority sizes="42px" />
      </Link>
      <section className={styles.panel} aria-label={mode === "sign-up" ? "Registro" : "Inicio de sesión"}>
        <AuthForm
          key={mode}
          initialMessage={error ? callbackErrorMessages[error] : mensaje ? authMessages[mensaje] : undefined}
          initialMessageTone={mensaje && !error ? "success" : "error"}
          mode={mode}
          nextPath={nextPath}
        />
        <p className={styles.switch}>
          {mode === "sign-up" ? "¿Ya tienes una cuenta?" : "¿Aún no tienes una cuenta?"}{" "}
          <Link href={toggleHref}>{mode === "sign-up" ? "Inicia sesión" : "Regístrate"}</Link>
        </p>
      </section>
    </main>
  );
}
