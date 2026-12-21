# Pago único de Koraz

La página /pagos usa la sesión del usuario. La API valida el rol administrador en Test.
El precio se expresa en centavos de USD. La vigencia es de 30 días, sin renovación automática.
El checkout alojado mantiene los datos bancarios fuera de Koraz.

## Despliegue Test

1. Desplegar API y web con el mismo commit. Aplicar 20261221_vexpay.sql mediante el migrador del proyecto si las migraciones automáticas están desactivadas.
2. En la API de Coolify configurar en tiempo de ejecución VEXPAY_MODE=test, VEXPAY_ENABLED=true, VEXPAY_TEST_UI_ENABLED=true y VEXPAY_API_KEY de Test. VEXPAY_PRICE_CENTS es opcional en Test y por defecto vale 700. El host de API está fijado a https://api.vexpay.app. La web utiliza API_BASE_URL y NEXT_PUBLIC_SITE_URL=https://koraz.app.
3. En el portal Test crear https://koraz.app/api/webhooks/vexpay para payment.completed, payment.reversed, payment.failed y payment.canceled. Guardar el secreto en VEXPAY_WEBHOOK_SECRET en la API. Redesplegar la API y enviar una prueba. La consulta autenticada de sesión permite probar sin webhook, pero no valida entregas de eventos.
4. Abrir https://koraz.app/pagos como administrador. Elegir Pago Móvil y pulsar Simular pago recibido en VEX Pay. Nunca transferir fondos a datos de prueba. Volver a Koraz y consultar el estado. Comprobar tanto Simulación confirmada como Webhook verificado. El botón de C2P usa el código vigente de Sandbox si el método está habilitado.
5. Comprobar que la orden de Test tiene valid_until nulo y que no otorga cursos. En caso de interrupción, consultar estado para recuperar la sesión. Una orden abierta se reutiliza hasta que vence o termina.

## Activación posterior

Primero validar el catálogo y sus permisos en una copia aislada. El acceso pagado complementa las matrículas del panel de cursos y el progreso de lecciones de postgres-learning. No cambia las rutas guiadas, el catálogo abierto ni los permisos de edición. No vender acceso a esas otras áreas sin definir sus reglas. Comprobar además que cada recurso privado del plan respete los permisos de compra.

Tras la aprobación de VEX Pay y una prueba de aceptación, configurar el webhook Live, sustituir ambas credenciales por las de Live y establecer en la API VEXPAY_MODE=live, VEXPAY_TEST_UI_ENABLED=false, VEXPAY_PRICE_CENTS con el precio aprobado, VEXPAY_COURSE_IDS con los identificadores de courses separados por coma y VEXPAY_LIVE_CONFIRMED=true. Validar permisos, entrega de eventos, reverso y conciliación antes de anunciar la página. La clave del proveedor determina el entorno y el servidor contrasta livemode al recibir la sesión.

Si falla la recepción de eventos, reenviar desde el portal y consultar la orden desde /pagos. No repetir cobros a ciegas. Conservar las tablas y el historial en cualquier reversión de versión. Evitar desactivar el receptor si quedan pagos en curso.

## Documentación

- https://docs.vexpay.app/es/playbook-test-mode
- https://docs.vexpay.app/es/recipe-online-store
- https://docs.vexpay.app/es/webhooks
- https://docs.vexpay.app/openapi.json

Para pausar nuevas ventas, configurar VEXPAY_PAUSE_NEW=true en la API. Las consultas y el receptor de eventos siguen operativos.
