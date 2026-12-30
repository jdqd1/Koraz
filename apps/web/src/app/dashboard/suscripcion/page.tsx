import Link from "next/link";
import { redirect } from "next/navigation";
import { BillingSchema, CheckoutSchema, plans } from "@cediah/contracts";
import { getApiRequestCookie } from "@/lib/server/api-session";
import { requestContentApi } from "@/lib/server/content-api";
import styles from "./subscription.module.css";

const path = "/dashboard/suscripcion";

async function billing(body?: object) {
  const session = await getApiRequestCookie();
  if (session.status !== "ready") redirect("/acceder?next=" + path);
  const response = await requestContentApi({
    cookie: session.cookie, method: body ? "POST" : "GET", path: "/v1/billing", body, timeoutMs: 30000,
  });
  return BillingSchema.safeParse(response.body).data;
}

async function change(form: FormData) {
  "use server";
  const [plan, cycle] = String(form.get("offer")).split("_");
  const parsed = CheckoutSchema.safeParse({ plan, cycle });
  const body = parsed.success ? parsed.data : form.get("cancel") === "yes" ? { cancel: true } : null;
  const result = body && await billing(body);
  redirect(result ? path : path + "?error=1");
}

export default async function SubscriptionPage({ searchParams }: {
  searchParams: Promise<{ plan?: string; cycle?: string; error?: string }>;
}) {
  const query = await searchParams;
  const data = await billing();
  const sub = data?.subscription;
  const planName = sub?.plan === "premium" ? "Premium" : plans.find(p => p.slug === sub?.plan)?.name;
  const selected = sub ?? query;
  return <main className={styles.panel}>
    <h1>Mi suscripción</h1>
    {data?.test && <strong>Modo de prueba · Sin cobros reales</strong>}
    {query.error && <p role="alert">No pudimos confirmar el cambio. Verifica el estado antes de reintentar.</p>}
    {!data ? <p>Las suscripciones no están disponibles en este momento. Puedes seguir usando el material gratuito.</p>
    : sub?.plan === "premium" && sub.status === "creating" ? <p>Tu solicitud de Premium sigue pendiente. Contacta con soporte para revisarla.</p>
    : sub && sub.status !== "creating" && sub.status !== "canceled" ? <>
      <h2>{planName} · {sub.cycle}</h2>
      <p role="status">{sub.status === "paid" && sub.paidUntil
        ? "Activa hasta el " + new Date(sub.paidUntil).toLocaleDateString("es-VE", { dateStyle: "long", timeZone: "America/Caracas" })
        : sub.status === "pending" ? "Pago pendiente" : "Suscripción vencida"}</p>
      {sub.invoice && <small>Factura {sub.invoice}</small>}
      {sub.url && <a className="button button-primary" href={sub.url} target="_blank" rel="noopener noreferrer">Pagar en VEX Pay ↗</a>}
      <a href={path}>Actualizar estado</a>
      {sub.ending ? <p>La suscripción terminará al cerrar el período.</p> :
        <details><summary>Cancelar renovación</summary>
          <form action={change}><button name="cancel" value="yes">Confirmar cancelación al final del período</button></form>
        </details>}
    </> : <>
      <p>{sub?.status === "creating" ? "Reanuda la creación de tu factura." : "Tu plan Gratis incluye el material gratuito. Básico y Pro dan acceso a las guías, cuestionarios y flashcards de pago."}</p>
      {data.available.length ? <form action={change}>
        <fieldset>
          <legend>Plan y facturación</legend>
          {plans.flatMap(p => (["mensual","anual"] as const).map(cycle => {
            const id = p.slug + "_" + cycle;
            if (!data.available.includes(id) || (sub?.status === "creating" && (sub.plan !== p.slug || sub.cycle !== cycle))) return null;
            return <label key={id}>
              <input required type="radio" name="offer" value={id}
                defaultChecked={selected.plan === p.slug && selected.cycle === cycle} />
              {p.name} {cycle}
              {sub?.status !== "creating" && <b>USD {(cycle === "anual" ? p.annualPrice : p.monthlyPrice).toFixed(2)}</b>}
            </label>;
          }))}
        </fieldset>
        <small>Recibirás una factura cada período. El pago es manual, sin débito automático.</small>
        <button className="button button-primary">Generar factura</button>
      </form> : <p>No hay precios configurados.</p>}
    </>}
    <Link href="/guias">Ver guías</Link>
  </main>;
}
