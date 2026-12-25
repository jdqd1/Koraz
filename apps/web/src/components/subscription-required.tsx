import Link from "next/link";

export function SubscriptionRequired() {
  return <main className="content-unavailable-page">
    <h1>Contenido para suscriptores</h1>
    <p>Activa un plan para acceder a este material y sus actividades.</p>
    <Link className="button button-primary" href="/dashboard/suscripcion">Ver planes</Link>
    <p><Link href="/guias">Volver a las guías</Link></p>
  </main>;
}
