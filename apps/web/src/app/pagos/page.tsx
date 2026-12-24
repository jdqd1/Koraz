"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import styles from "./pagos.module.css";

type Method = "pago_movil" | "c2p";
type Status = {live:boolean; cents:number; webhookConfigured:boolean; order?:{
  id:string; state:string; method:Method; cents:number; webhook:boolean; until:string|null; url?:string;
}};
const states:Record<string,string> = {
  creating:"Preparando el pago", open:"Pendiente de pago", processing:"El banco está procesando el pago",
  failed:"El intento falló. Puedes volver a intentarlo.", paid:"Pago confirmado", expired:"El pago venció",
  canceled:"Pago cancelado", reversed:"Pago reversado", rejected:"VEX Pay rechazó la solicitud. Revisa el método y la configuración."
};

export default function Payments() {
  const [data,setData] = useState<Status>();
  const [checkedAt,setCheckedAt] = useState(0);
  const [busy,setBusy] = useState(false);
  const [error,setError] = useState("");
  const lock = useRef(false);
  const load = useCallback(async (method?:Method)=>{
    if (lock.current) return;
    lock.current=true;
    setBusy(true);
    setError("");
    try {
      const id = new URLSearchParams(location.search).get("orden") || undefined;
      const response = await fetch("/api/pagos",{
        method:"POST",headers:{"content-type":"application/json","x-koraz-checkout":"1"},
        body:JSON.stringify(method ? {action:"start",method} : {action:"status",id})
      });
      if (!response.ok) {
        setError([401,403].includes(response.status) ? "Inicia sesión con una cuenta autorizada. Las pruebas son solo para administradores."
          : response.status===404 ? "Los pagos no están habilitados o la orden no está disponible."
          : "No pudimos verificar la operación. Consulta el estado antes de volver a pagar.");
        return;
      }
      const result:Status = await response.json();
      setCheckedAt(Date.now());
      setData(result);
      if (method && result.order) {
        history.replaceState(null,"","/pagos?orden="+result.order.id);
        if (result.order.url) location.assign(result.order.url);
      }
    } catch { setError("Conexión interrumpida. Vuelve a consultar el estado."); }
    finally { setBusy(false); lock.current=false; }
  },[]);
  useEffect(()=>{
    const timer = setTimeout(()=>void load(),0);
    return ()=>clearTimeout(timer);
  },[load]);
  const order=data?.order;
  const pending=!!order && ["creating","open","failed","processing"].includes(order.state);
  useEffect(()=>{
    if (!pending) return;
    let attempts=0;
    const interval=setInterval(()=>{
      if (!document.hidden) void load();
      if (++attempts>=12) clearInterval(interval);
    },6500);
    return ()=>clearInterval(interval);
  },[pending,load]);
  const paid = order?.state==="paid";
  const canStart = data && !pending && !(data.live && paid && order?.until && Date.parse(order.until)>checkedAt);
  return <main className={styles.wrapper}>
    <section className={styles.card}>
      <header><Link href="/">Koraz</Link><span>{data ? data.live ? "Pago seguro" : "Modo de prueba" : "Pagos"}</span></header>
      <h1>{paid ? data?.live ? "Pago confirmado" : "Simulación confirmada" : "Acceso por 30 días"}</h1>
      {data && <>
        <strong>US$ {((pending || paid ? (order?.cents ?? data.cents) : data.cents)/100).toFixed(2).replace(".",",")}</strong>
        <p>Pago único en bolívares. Verás el monto exacto en VEX Pay antes de confirmar.</p>
        {!data.live && !paid && <aside>Sin dinero real ni cambios de acceso. Elige Pago Móvil y pulsa <b>Simular pago recibido</b> en VEX Pay. Luego vuelve a Koraz.</aside>}
        {order && <div className={styles.receipt} role="status">
          <b>{paid && !data.live ? "Prueba completada sin activar acceso" : states[order.state]}</b>
          <small>{order.method==="c2p" ? "Débito inmediato" : "Pago Móvil"} · Orden {order.id.slice(0,8)}</small>
          {!data.live && <small>{order.webhook ? "Webhook verificado" : data.webhookConfigured ? "Webhook pendiente" : "Webhook sin configurar"}{paid && !order.webhook && " · Confirmado por API"}</small>}
          {order.until && <small>Acceso hasta el {new Date(order.until).toLocaleDateString("es-VE")}</small>}
        </div>}
        {pending && order?.url && <a className={styles.primary} href={order.url}>Continuar en VEX Pay</a>}
        {canStart && <>
          <button className={styles.primary} disabled={busy} onClick={()=>load("pago_movil")}>{data.live ? "Pagar con Pago Móvil" : "Simular Pago Móvil"}</button>
          <button disabled={busy} onClick={()=>load("c2p")}>Débito inmediato · C2P</button>
        </>}
      </>}
      {error && <p role="alert">{error}</p>}
      {(order || error || busy) && <button disabled={busy} onClick={()=>load()}>{busy ? "Consultando…" : "Consultar estado"}</button>}
    </section>
  </main>;
}
