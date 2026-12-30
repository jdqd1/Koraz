# Probar suscripciones en Koraz

Usa una instancia de pruebas con su propia base y una API HTTPS accesible para VEX Pay. El usuario se puede registrar y entrar sin pagar. En esta prueba todos los planes habilitan el mismo material. Cada período requiere pagar una factura alojada en VEX Pay, sin autorizar débitos automáticos.

El [pago único de cursos](vexpay-cursos.md) funciona por separado. Ambos usan la misma clave y modo de VEX Pay. Cada webhook tiene su propio secreto. Si ambos están activos, reserva VEXPAY_WEBHOOK_SECRET para cursos y VEXPAY_BILLING_WEBHOOK_SECRET para suscripciones.

## Preparar la API

1. Compila contratos, API y web con Node 24. Aplica las migraciones del proyecto con el rol de migración antes de arrancar la API nueva. La migración 0042 conserva gratuitas las tres guías publicadas más recientes del catálogo. Si hay dos o tres deja una de pago. Si solo hay una, queda gratis. Marca los cuestionarios y mazos independientes ya publicados como de pago.
2. En el portal de VEX Pay selecciona **Test**. Crea una clave API de prueba y un producto con un precio recurrente. Para una primera prueba basta Básico mensual. Guarda el identificador de precio que empieza por `price_`, no el del producto. Ver [suscripciones](https://docs.vexpay.app/subscriptions).
3. En Claves y webhooks registra `https://<dominio-de-la-api>/v1/webhooks/vexpay`. Suscribe el endpoint a `notification.test`, `invoice.paid`, `invoice.payment_failed`, `customer.subscription.created`, `customer.subscription.updated`, `customer.subscription.deleted` y `customer.subscription.reactivated`. Guarda el secreto del endpoint en la API. Si utilizas un proxy, debe conservar el cuerpo original y las cabeceras VexPay-Signature y VexPay-Event-Id.
4. Configura estas variables en el servicio de API. Sustituye los ejemplos y conserva los secretos fuera del repositorio y del navegador.

```dotenv
VEXPAY_MODE=test
VEXPAY_ENFORCE_ACCESS=true
VEXPAY_TEST_EMAILS=estudiante@ejemplo.com
VEXPAY_API_KEY=<clave Test>
VEXPAY_BILLING_WEBHOOK_SECRET=<secreto del webhook Test>
VEXPAY_PRICE_BASICO_MENSUAL=price_...
```

La lista de correos separados por comas limita las cuentas que pueden facturar y recibir acceso Test. El bloqueo de material se aplica a todos los estudiantes de esa instancia. Con `VEXPAY_ENFORCE_ACCESS=false` los contenidos siguen abiertos, aun cuando el editor los marque de pago. No habilites Test en producción.

| Precio en USD | Mensual | Anual |
|---|---|---|
| Gratis | 0 | 0 |
| Básico | 7.99 | 76.70 |
| Pro | 9.99 | 95.90 |

Gratis corresponde al registro sin factura. Antes de publicar, configura los cuatro identificadores de precio de Básico y Pro con estos importes. La API rechaza los precios que no coincidan. Las suscripciones anteriores mantienen su precio registrado y Premium deja de admitir altas.

El resto de variables está en `apps/api/.env.example`. Se ofrecen únicamente precios configurados. Cada precio debe corresponder a un mes o un año, con cantidad de intervalos igual a uno. Reinicia la API y publica la web de prueba. Usa **Enviar prueba** en VEX Pay y comprueba una respuesta 200. Esta prueba solo confirma el canal.

## Probar con dos cuentas

1. Con permisos editoriales entra en **Panel → Publicar contenido**, abre una guía, cambia **Acceso**, guarda y vuelve a abrirla para verificar que se conservó. Prepara una gratuita y otra de suscripción. Los complementos integrados heredan el acceso de la guía.
2. En una ventana privada registra una cuenta de estudiante incluida en la lista Test. No le asignes roles editoriales. Abre la gratuita y prueba que la otra guía y sus actividades muestran el aviso de suscripción incluso por URL directa.
3. Abre **Mi suscripción** en el perfil o entra en `/dashboard/suscripcion`. Confirma que dice **Modo de prueba**, elige Básico mensual y pulsa **Generar factura**. En estado pendiente la guía debe continuar cerrada.
4. Abre **Pagar en VEX Pay**, elige Pago Móvil y pulsa **Simular pago recibido**. Nunca transfieras dinero. Si el método no aparece, revisa los habilitados en la cuenta y las [alternativas de prueba](https://docs.vexpay.app/playbook-test-mode). Los correos de prueba se restringen al correo del perfil comercial.
5. Comprueba en el portal que la factura figura pagada y que el evento `invoice.paid` recibió HTTP 200. Antes de actualizar la pantalla de facturación, abre de nuevo la guía en otra pestaña. Si ya abre, el webhook actualizó Koraz. **Actualizar estado** también consulta VEX Pay y puede recuperar una entrega fallida.
6. Comprueba la fecha de vencimiento y el número de factura en Koraz. Cierra sesión, vuelve a entrar y prueba guía, cuestionario y flashcards. Otra cuenta gratuita debe seguir bloqueada. Reenvía el mismo evento y comprueba que no cambia la fecha ni aparece una segunda suscripción.
7. **Cancelar renovación** mantiene el período pagado. Una vez vencido, la guía debe volver a bloquearse. Un fallo de renovación no agrega tiempo. Los administradores, coordinadores y creadores de contenido conservan acceso editorial.

## Comprobación opcional en PostgreSQL

En la base de pruebas, sustituye el identificador de suscripción por el de VEX Pay. La consulta no muestra correos ni secretos.

```sql
select subscription_id, invoice_id, plan, cycle, live, paid_until, ending, canceled,
       (not canceled and coalesce(paid_until > now(), false)) as periodo_pagado
from public.vexpay_subscriptions
where subscription_id = 'sub_...';

select title, requires_subscription
from public.content_items
where kind = 'guide' and status = 'published' and catalog_visibility = 'catalog'
order by published_at desc nulls last, id;
```

En Test debe verse `live=false`. Una factura pendiente no da acceso aunque la suscripción del proveedor ya diga activa. Si una creación queda incompleta más de 23 horas, comprueba el pedido en VEX Pay mediante el identificador de metadata antes de intervenir. La API evita repetir una creación fuera de la ventana de idempotencia.

## Paso a producción

Verifica primero la prueba completa. Crea precios, webhook y credenciales **Live** independientes, configura `VEXPAY_MODE=live` y revisa el catálogo antes de activar las restricciones. Conserva un respaldo anterior a la migración. El acceso se verifica con el último período pagado confirmado y el reloj del servidor. La integración no gestiona reembolsos, contracargos ni cambios de plan durante un período activo.
