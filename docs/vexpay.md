# Pago único de Koraz

La página /pagos usa la sesión del usuario. La API valida el rol administrador en Test.
El precio se expresa en centavos de USD. La vigencia es de 30 días, sin renovación automática.
El checkout alojado mantiene los datos bancarios fuera de Koraz.

## Despliegue Test

1. Mantener API y web en el mismo commit. Verificar en la base efectiva el registro y el checksum de `20261221_vexpay.sql` antes de considerar cambios. El migrador general puede incluir otras migraciones pendientes.
2. En la API de Coolify configurar en tiempo de ejecución VEXPAY_MODE=test, VEXPAY_ENABLED=true, VEXPAY_TEST_UI_ENABLED=true y VEXPAY_API_KEY de Test. VEXPAY_PRICE_CENTS es opcional en Test y por defecto vale 700. El host de API está fijado a https://api.vexpay.app. La web utiliza API_BASE_URL y NEXT_PUBLIC_SITE_URL=https://koraz.app.
3. En el portal Test revisar el endpoint https://koraz.app/api/webhooks/vexpay para payment.completed, payment.reversed, payment.failed y payment.canceled. Crearlo solo si falta. Guardar el secreto en VEXPAY_WEBHOOK_SECRET en la API. Una notificación genérica requiere suscribirse a notification.test. Para validar la entrega de un pago, verificar payment.completed en el historial del portal y en Koraz.
4. Abrir https://koraz.app/pagos como administrador. Elegir Pago Móvil y pulsar Simular pago recibido en VEX Pay. Nunca transferir fondos a datos de prueba. Volver a Koraz y consultar el estado. Comprobar tanto Simulación confirmada como Webhook verificado. El botón de C2P usa el código vigente de Sandbox si el método está habilitado.
5. Comprobar que la orden de Test tiene valid_until nulo y que no otorga cursos. En caso de interrupción, consultar estado para recuperar la sesión. Una orden abierta se reutiliza hasta que vence o termina.

## Conciliación del checkout alojado

Koraz envía el UUID de la orden como `reference` y una `Idempotency-Key` estable al crear la sesión. El comprador paga en bolívares en VEX Pay. El proveedor verifica las transferencias en el checkout. La URL de retorno solo identifica la orden para el usuario autenticado.

1. Recuperar la sesión con `GET /v1/checkout/sessions/:id`. Comprobar sesión, referencia, entorno, método exclusivo y precio exacto en USD. Una transferencia parcial puede mantener la sesión abierta. Conservar la misma orden.
2. Para una sesión `paid`, consultar `GET /v1/payments/:paymentId` con el ID devuelto por esa sesión. Exigir coincidencia de ID, estado `COMPLETED`, método, monto en USD y bolívares positivos. En Pago Móvil, si el recibo incluye `requestedVesAmount`, comprobar que `vesAmount` cubre el importe solicitado y lo excede como máximo en Bs 500, incluso cuando coincide el precio en USD. Aceptar un monto en USD superior al precio solo si ambos campos prueban ese redondeo al alza. Si falta evidencia, revisar en el portal antes de repetir el cobro.
3. Al consultar una orden pagada, Koraz vuelve a leer el recibo por ID, con un intervalo mínimo de cuatro segundos entre consultas del comprador. Un recibo `REVERSED` o un reverso firmado del mismo pago retira el acceso. Un reverso anterior a la confirmación local requiere verificar el ID contra la sesión. El estado revertido es definitivo. La recuperación por consulta depende de abrir la orden.

La guía de activación recomienda `GET /v1/payments/by-ref/:externalRef`. La ruta de integración también admite recuperar la sesión. Según OpenAPI, `by-ref` devuelve el último pago con esa referencia y puede haber varios intentos. La documentación garantiza que el checkout devuelve `reference`, pero queda por comprobar si también aparece como `externalRef` del recibo.

**Pendiente en Sandbox.** Completar una simulación de administrador, confirmar la entrega firmada en el portal y contrastar sesión y recibo. Si el recibo incluye `externalRef`, consultar `by-ref` con ese valor en Test y comparar el ID, estado, método e importes. Ante otro ID, revisar los intentos por separado. Verificar también el formato del recibo de Pago Móvil con redondeo, el de C2P si se ofrece y el reverso. OpenAPI no garantiza la presencia de `requestedVesAmount` en la consulta por ID.

## Verificación del 24 de diciembre de 2026 UTC

- **Solo lectura.** Coolify mostró API y web saludables en `249fbe9`. En la base de la API se comprobó una única entrada de la migración con SHA-256 coincidente, las tablas `vex_orders` y `vex_events`, la vista `vex_active_courses` y los permisos de lectura y escritura requeridos de `cediah_runtime`.
- **Configuración.** Se comprobaron por nombre `VEXPAY_API_KEY`, `VEXPAY_API_URL`, `VEXPAY_ENABLED`, `VEXPAY_MODE`, `VEXPAY_TEST_UI_ENABLED` y `VEXPAY_WEBHOOK_SECRET`. En el contenedor de API faltaban `VEXPAY_PRICE_CENTS`, `VEXPAY_COURSE_IDS` y `VEXPAY_LIVE_CONFIRMED`. La web tenía `API_BASE_URL` y `NEXT_PUBLIC_SITE_URL`. El modo efectivo y la validez de las credenciales quedan por verificar.
- **Pruebas locales.** Pasaron ocho pruebas de integración con PostgreSQL 17.10 desechable y dos de protocolo. Se simularon las respuestas de VEX Pay y la identidad del usuario. Se comprobaron roles y permisos SQL, sesiones, firmas inválidas y fuera de ventana, duplicados concurrentes, montos, rechazo, reintentos, reversos en carrera y tardíos, aislamiento entre compradores y entornos, y concesión y retirada del acceso en Live simulado. Test mantuvo la vigencia nula. Con los servicios aislados de CI, ejecutar `pnpm --filter @cediah/api exec vitest run test/vex` y comprobar que se ejecuten las diez pruebas.

- **Interfaz local.** El administrador completó la simulación y vio la confirmación y el webhook verificado. PostgreSQL registró cero cursos concedidos. El estudiante recibió HTTP 403 y la interfaz ocultó el botón de pago. Las identidades y el proveedor eran simulados. El simulador local firmó el evento.

## Activación posterior

Primero validar el catálogo y sus permisos en una copia aislada. El acceso pagado complementa las matrículas del panel de cursos y el progreso de lecciones de postgres-learning. No cambia las rutas guiadas, el catálogo abierto ni los permisos de edición. No vender acceso a esas otras áreas sin definir sus reglas. Comprobar además que cada recurso privado del plan respete los permisos de compra.

Tras la aprobación de VEX Pay y una prueba de aceptación, configurar el webhook Live, sustituir ambas credenciales por las de Live y establecer en la API VEXPAY_MODE=live, VEXPAY_TEST_UI_ENABLED=false, VEXPAY_PRICE_CENTS con el precio aprobado, VEXPAY_COURSE_IDS con los identificadores de courses separados por coma y VEXPAY_LIVE_CONFIRMED=true. Validar permisos, entrega de eventos, reverso y conciliación antes de anunciar la página. La clave del proveedor determina el entorno y el servidor contrasta livemode al recibir la sesión.

Si falla la recepción de eventos, reenviar desde el portal y consultar la orden desde /pagos. No repetir cobros a ciegas. Conservar las tablas y el historial en cualquier reversión de versión. Evitar desactivar el receptor si quedan pagos en curso.

## Documentación

- https://docs.vexpay.app/es/playbook-test-mode
- https://docs.vexpay.app/es/going-live
- https://docs.vexpay.app/es/integration-path
- https://docs.vexpay.app/es/payments
- https://docs.vexpay.app/es/pago-movil
- https://docs.vexpay.app/es/recipe-online-store
- https://docs.vexpay.app/es/webhooks
- https://docs.vexpay.app/openapi.json

Para pausar nuevas ventas, configurar VEXPAY_PAUSE_NEW=true en la API. Las consultas y el receptor de eventos siguen operativos.
