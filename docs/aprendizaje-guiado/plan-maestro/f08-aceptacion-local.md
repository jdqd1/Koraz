# F08 · Aceptación funcional local

## Candidato del 18 de noviembre de 2026

Web `9gnLrC-gUCiB0-nxwdu8Q`, sobre `434de5b` con los cambios locales de F04–F07. Se usó la compilación de producción en localhost, API local y PostgreSQL desechable. Los recorridos de navegador usaron cuentas sintéticas de alumno y editor. Las ediciones de esta ronda actualizan pruebas y documentación.

## Regresiones de API y web

| Ejecución | Resultado | Evidencia |
|---|---|---|
| Suite web inicial | 614 pruebas aprobadas. Ocho fallos por simulaciones incompletas o expectativas anteriores al detalle y al mapa de F06. | [Salida web](../../../output/implementacion-aprendizaje-2026-11-04/f08-web-18.txt) |
| Repetición web | 14/14 pruebas aprobadas en los dos archivos afectados. Se mantiene la comprobación del contexto de unidad, el retorno seguro y el estado confirmado. | [Repetición web](../../../output/implementacion-aprendizaje-2026-11-04/f08-web-repeticion-18.txt) |
| Suite API inicial | 669 pruebas aprobadas. Hubo dos expectativas desactualizadas, dos límites de espera agotados y un fallo de preparación de Better Auth. Se omitieron 44 casos, incluido el de esa preparación. | [Salida API](../../../output/implementacion-aprendizaje-2026-11-04/f08-api-18.txt) |
| Repetición API | 33/33 pruebas aprobadas en cinco archivos. Se verificaron el tipo de guía en la respuesta pública, la caché privada de identidad, imágenes autorizadas, paridad del validador y vencimiento persistido de una sesión de Better Auth. Se ejecutó con el indicador del servidor de pruebas y 20 s de espera por prueba. | [Repetición API](../../../output/implementacion-aprendizaje-2026-11-04/f08-api-repeticion-18.txt) |

## Recorridos de navegador

Se obtuvieron 36 resultados aprobados al combinar las ejecuciones iniciales y las repeticiones por caso. Los recorridos V2 y de navegación se ejecutaron en escritorio y móvil emulado. El catálogo añadió el perfil compacto emulado.

| Cobertura | Resultado local | Evidencia |
|---|---|---|
| E01 · Creación de borrador | 2/2. El editor seleccionó una sección de la guía de simulación, guardó el borrador y lo recuperó al recargar. Se comprobaron las fuentes persistidas de actividad y explicación. | [Borrador](../../../output/implementacion-aprendizaje-2026-11-04/f08-borrador-final-18.txt) |
| E02, E06, E07 · Publicación, repaso y ruta completa | 6/6. La vista previa dejó intactos los registros del alumno. Se publicó la revisión sintética, se conservó la matrícula en mapa, ruta y repaso, y el alumno completó diagnóstico, evaluación final y retención diferida sobre la revisión publicada. | [Repetición V2](../../../output/implementacion-aprendizaje-2026-11-04/f08-v2-repeticion-18.txt) |
| E03 · Ayuda y refuerzo | 2/2. La respuesta asistida se guardó una vez y el error activó el refuerzo que se muestra al abrir «Repaso y comprobaciones». | [Ayuda y refuerzo](../../../output/implementacion-aprendizaje-2026-11-04/f08-v2-final-18.txt) |
| E04 y E05 · Formatos y recuperación | 4/4. Los ocho formatos V2 persistieron respuestas. Se recuperó un único envío antes y después del guardado, con recarga y dos pestañas. | [Primera ejecución V2](../../../output/implementacion-aprendizaje-2026-11-04/f08-navegador-v2-18.txt) |
| Navegación V1/V2 y lectura autorizada | 4/4. Se conservaron unidad, actividad, pestaña y sección. Abrir un recurso de consulta conservó los contadores de trabajo guiado. | [Navegación](../../../output/implementacion-aprendizaje-2026-11-04/f08-navegador-repeticion-18.txt) |
| Catálogo, búsqueda y modalidades | 18/18. Se probaron los cuestionarios, las guías de video, las tarjetas, la búsqueda con teclado y el paso de práctica libre a guiada. El simulador usa identificadores estables para los documentos que la web guarda en caché. Los casos del perfil compacto y de escritorio se repitieron con una base nueva por perfil. | [Primera ejecución](../../../output/implementacion-aprendizaje-2026-11-04/f08-catalogo-18.txt) · [Compacto](../../../output/implementacion-aprendizaje-2026-11-04/f08-catalogo-final-compact-18.txt) · [Escritorio](../../../output/implementacion-aprendizaje-2026-11-04/f08-catalogo-final-desktop-18.txt) |

El ensayo local T041 volvió a verificar respaldo, restauración y continuidad V1/V2 en su rango histórico hasta la migración 0035. La primera ejecución detectó que el ensayo esperaba únicamente 0035 y el directorio actual ya incluye 0036–0039. La compatibilidad y reversión de esas cuatro migraciones siguen en F10. [Ensayo histórico](../../../output/implementacion-aprendizaje-2026-11-04/f08-t041-historico-18.txt) · [Salida con el directorio actual](../../../output/implementacion-aprendizaje-2026-11-04/f08-t041-18.txt).

Los archivos de prueba modificados pasaron ESLint. Se inicializó un control PostgreSQL nuevo en `127.0.0.1:55435` porque faltaban archivos internos del clúster anterior. Al cierre se comprobó el inventario de bases y se detuvo el control nuevo.

## Candidato local del 19 al 21 de noviembre de 2026

Base `85ba32d06659cf28243ffb4fee0c44570f202bed`, compilación web `5kjeq7DJaMHp-Ri_4WWZk`, Node 24.22.2 y PostgreSQL desechable en localhost. Pasaron la compilación de contratos y la compilación de producción de la web con comprobación de tipos.

Pasaron 27 pruebas en cinco archivos con PostgreSQL real. Cubrieron la adopción de la revisión simulada de Peritoneo, el catálogo de práctica, la conciliación de XP con envíos simultáneos y el vencimiento de una sesión persistida de Better Auth. [Prueba de Peritoneo](../../../apps/api/test/peritoneo-candidate-postgres.test.ts) · [Respuestas y XP](../../../apps/api/test/learning-xp-responses-postgres.test.ts) · [Sesión persistida](../../../apps/api/test/guided-v2-real-auth.test.ts).

Pasaron **32 recorridos de navegador**, un caso HTTP del intermediario web y 41 pruebas de componentes y contratos web. El 21 se verificó Inicio, Hoy y Progreso con una cuenta solo V1. Dos recorridos de 390 y 1440 px usaron una cuenta sintética con una sesión firmada por Better Auth. Inscribieron al alumno, guardaron la lectura V2 y conservaron la revisión, el avance y el saldo al recargar y volver a la unidad.

La API acumuló **226 resultados aprobados** al contar una vez cada caso repetido de la suite de rutas. Pasaron las ocho transacciones del calendario con PostgreSQL y el reintento de diagnóstico en el límite exacto de diez minutos. Se recuperaron los siete casos de identidad de contenido tras vencer el límite de preparación del lote inicial. [Resultados por ejecución](../../../output/implementacion-aprendizaje-2026-11-04/f08-verificacion-21.txt).

Se corrigieron las comprobaciones de navegador para verificar el identificador del intento junto con el contexto de retorno, comparar los datos persistidos de la matrícula y seleccionar la pestaña visible. El reinicio de conexión de la primera prueba V1 de escritorio no reapareció al repetirla. Los cambios de esta ronda se concentran en pruebas y documentación.

### Reproducción autorizada y retorno al mapa

Se reprodujo un WebM sintético de ocho segundos en Chromium de escritorio y en el perfil móvil emulado. El intermediario web autorizó el recurso al titular del intento y devolvió 404 para la otra cuenta. El reproductor guardó al menos 90 % de cobertura en PostgreSQL, cerró el paso como observado y otorgó 10 XP por la actividad. Al recargar se conservó el mismo intento con su avance y premios. Se usó el archivo local de simulación con un origen HTTPS de pruebas. La verificación del almacenamiento del despliegue corresponde a F10. [Prueba de navegador](../../../apps/web/tests/e2e/guided-learning-navigation.spec.ts).

El recorrido H19 abrió el mapa de 30 unidades, seleccionó una lección, abrió su actividad y regresó por los controles de la aplicación. En ambos perfiles se conservó la lección seleccionada y el nodo esperado siguió presente. La prueba también registró los nodos de ambos extremos después de alternar entre lista y mapa, cambiar entre cuatro anchos y recargar. La desaparición intermitente observada en la auditoría sigue pendiente de reproducir.

La repetición de la suite de navegación pasó los ocho recorridos. En la ejecución anterior, dos comprobaciones del mapa coincidieron con una actividad ya completada que mostraba dos acciones válidas. Una comprobación móvil midió la pestaña antes de terminar el desplazamiento suave. La suite ahora abre el resultado guardado cuando está disponible y mide el área útil después de colocar la pestaña en su posición. [Resultados por ejecución](../../../output/implementacion-aprendizaje-2026-11-04/f08-verificacion-21.txt).

### Materiales publicados el 21 de noviembre

Peritoneo V1 quedó en la versión publicada 5. Conserva la guía y tarjetas de Fundamentos y reemplaza cuatro asociaciones con el cuestionario de Peritoneo y la guía, tarjetas y cuestionario de la maqueta del mesenterio. Se archivó el borrador 4 que incluía dos asociaciones a Esqueleto axial. El borrador y sus materiales siguen en el historial. Los bancos libres de Peritoneo y Triángulos del cuello conservan sus publicaciones y archivos, con tres preguntas nuevas por banco, opciones distintas y una clave explicada por pregunta. La revisión de Anatomía se contrastó con OpenStax, University of Utah y NCBI Bookshelf.

Vascularización V2 quedó en la versión publicada 3 con el paquete 4. El único cambio de contenido fue agregar las variantes de `cava-r1` con el artículo inicial. Se verificó la publicación después de confirmar la transacción. La copia de seguridad guarda las asociaciones y bancos previos. [Estado previo](f08-materiales-baseline.json) · [Publicación reproducible](f08-materiales-release.mts).

Las tres matrículas anteriores, sus respuestas y sus premios se conservaron. En producción se cerró un intento de Peritoneo que apuntaba a un recurso retirado. El intento carecía de respuestas y premios, y el paso ya constaba como completado. Se comprobó que la matrícula dispone de la revisión corregida. Vascularización ofrece revisar y adoptar la nueva versión sin cambiar automáticamente de revisión. La vista previa del servicio anterior pedía repetir evidencia de los cuatro objetivos. El [PR 73](https://github.com/jdqd1/Koraz/pull/73) corrige esa comparación y añade la regresión de Peritoneo. Las tres suites de adopción, anatomía y calificación pasaron 28 pruebas con PostgreSQL local.

## Candidato local del 22 de noviembre de 2026

Se verificó la compilación web `zv8IEnoE13Vve3s1HWzU1` con Node 24.22.3 y PostgreSQL desechable. El árbol local incluye los seis archivos integrados en `88d8e588` y la recuperación automática de sesión. Pasaron la compilación de contratos, la compilación de producción de la web con tipos, el lint focalizado y las 622 pruebas web. Pasaron 15 pruebas focalizadas de API entre la primera ejecución de adopción y la repetición de Better Auth con el servidor de prueba habilitado.

Pasaron ocho recorridos en Chromium de escritorio y móvil emulado. Tras dos tiempos de espera de 2,5 s, la aplicación retomó la misma ruta y pestaña. Durante una segunda caída sostuvo el límite de cuatro reintentos automáticos, registró cero precargas del menú y conservó el reintento manual. Antes de corregir el menú se habían registrado doce precargas en escritorio. También se comprobó el destino tras el vencimiento de la sesión y se preservaron intentos, respuestas y XP durante los fallos simulados. [Recuperación en navegador](../../../apps/web/tests/e2e/guided-learning-availability.spec.ts) · [Registro H31](f07-disponibilidad.md#recuperación-automática--22-de-noviembre).

Pasaron los dos recorridos con sesión firmada de Better Auth a 390 y 1440 px. La lectura guardada, la versión de matrícula y el saldo persistieron tras recargar y volver a la unidad. El intermediario web devolvió HTTP 401 al repetir la solicitud después del vencimiento y la comparación de las tablas de aprendizaje confirmó que no hubo escrituras. [Prueba con sesión firmada](../../../work/test/t042/auth.spec.ts).

## Reproducción del mapa · 23 de noviembre de 2026

El fallo se observó en escritorio al volver de la actividad y cerrar el panel de lección. En seis repeticiones de escritorio sobre la compilación anterior volvió a ocurrir una vez. El mapa conservó el marco de 1.358 × 701 px y el desplazamiento vertical en cero. React Flow aplicó `visibility: hidden` a las dos primeras lecciones, montadas en sus posiciones, al faltar la medición de sus dimensiones. La captura histórica E13 carece de una traza de nodos que permita correlacionarla con este mecanismo. [Geometría y visibilidad registradas](../../../output/implementacion-aprendizaje-2026-11-04/f08-h19-23.json).

El lienzo entrega a React Flow las dimensiones iniciales que ya calcula para cada tarjeta y el nodo de origen. La prueba suspende la medición de los nodos y comprueba que la primera lección siga visible y pueda abrirse. La compilación anterior falló esa prueba en escritorio. [Regresión de navegador](../../../apps/web/tests/e2e/guided-learning-navigation.spec.ts) · [Dimensiones iniciales en React Flow](https://reactflow.dev/learn/advanced-use/ssr-ssg-configuration#node-dimensions).

La compilación `QYDEZFD0fPu9Rnn1fxQlR` pasó la comprobación de tipos, el lint focalizado, 41 pruebas de mapa y diez recorridos de navegador. Pasaron la prueba con las mediciones suspendidas, el retorno desde la actividad, los cambios entre 320, 390, 430 y 1.440 px, la recarga y el video V1 en escritorio y móvil emulado. Tras volver se conservaron los siete nodos montados en escritorio y los seis en móvil emulado. Las 37 lecturas del mapa devolvieron HTTP 200. Los dos perfiles siguieron cumpliendo el objetivo del panel con caché. El control PostgreSQL recuperó su inventario y se apagó. [Resultados del mapa](../../../output/implementacion-aprendizaje-2026-11-04/f08-h19-23.json) · [Código del lienzo](../../../apps/web/src/components/learning/map/learning-map-canvas.tsx).

## Ensayo de arranque en frío · 25 de noviembre de 2026

La compilación de producción local `SqMTB9mg24xuPMlwfkGP8` se ejecutó con Node 24, la API local, Better Auth y un PostgreSQL desechable. Cada alumno de simulación guardó una lectura y abrió la pestaña Recursos en el detalle de la ruta. Mientras la API simulaba el arranque, aceptaba las conexiones HTTP y mantenía las solicitudes en espera hasta que se agotaba el tiempo de espera real de la web. Una vez restablecida la API, el reintento automático recuperó el detalle y el contexto completo.

| Perfil Chromium | Tiempos de espera de identidad | Recuperación desde que volvió la API |
|---|---:|---:|
| Móvil emulado con entrada táctil, 390 × 844 | 2.502 y 2.506 ms | 3.603 ms |
| Escritorio, 1440 × 900 | 2.491 y 2.510 ms | 4.077 ms |

Los dos recorridos conservan la revisión de la ruta, la versión de la matrícula, una lectura completada y el saldo de XP. La comparación de PostgreSQL confirma que tampoco se añadieron intentos, respuestas, premios ni recibos. S07 aprobó la expiración real en la API y el intermediario web. Pasaron los tres casos. [Prueba reproducible](../../../work/test/t042/auth.spec.ts) · [Resultados y compilación](../../../output/implementacion-aprendizaje-2026-11-04/f08-h31-25.json).

Los tres casos volvieron a pasar en la compilación `gYVd-3az3bMkScyHvp2mG` con el diseño de F09. [Repetición en el candidato de F09](../../../output/implementacion-aprendizaje-2026-11-04/f09-diseno-25.json).

### Matriz de aceptación funcional

U indica unidad o política, C componente, I integración, E navegador y M comprobación manual. La matriz incluye la evidencia del candidato local y la de las fases anteriores cuando está identificada como tal. Los recorridos locales usan contenido sintético. T07 queda en F09.

| Caso | Resultado y capa | Evidencia y alcance |
|---|---|---|
| T01 | PASS I local y publicación verificada | La versión 5 activó las seis asociaciones de Peritoneo. La prueba local comprueba el cambio desde una matrícula anterior y la ejecución de todos los pasos. [Prueba de Peritoneo](../../../apps/api/test/peritoneo-candidate-postgres.test.ts). |
| T02 | PASS U/I y E de simulación · publicación verificada | Los dos bancos publicados tienen tres preguntas corregidas con opciones distintas y clave explicada. La suite local comprueba la calificación de cada opción. [Bancos](cuestionarios-candidatos.json) · [Prueba](../../../apps/api/test/peritoneo-candidate-postgres.test.ts). |
| T03 | PASS C/E de simulación | Los pasos mixto, de video y retirado mantienen sus destinos o muestran el motivo de indisponibilidad. T55 cubre la reproducción del video autorizado. [Regresión de visibilidad](../../../apps/web/tests/e2e/guided-review-regressions.spec.ts). |
| T04–T06 | PASS U/C/I · E de resumen | Se comprobaron conjuntos obligatorios, exenciones, metadatos públicos y compatibilidad con revisiones anteriores. [F05](f05-catalogo-resumen.md#evidencia). |
| T08 | PASS I/E local | Cuenta solo V1, solo V2, mixta y sin matrícula. Inicio, Hoy y Progreso usan el destino y el avance correspondientes a la cuenta. [Resumen y cambio de cuenta](../../../apps/web/tests/e2e/guided-v2-overview.spec.ts) · [Recorrido V1](../../../apps/web/tests/e2e/guided-learning-navigation.spec.ts). |
| T09–T10 | PASS C/E de simulación | Desde el resumen se abre la unidad elegida y su actividad. El panel conserva las acciones y los datos propios de la unidad. [F06](f06-navegacion.md#verificación). |
| T11–T12 | PASS C/I/E local | Recarga y regreso conservan el intento, la respuesta o lectura y el destino interno de la unidad. Claves retiradas recuperan una ubicación válida. [Navegación](../../../apps/web/tests/e2e/guided-learning-navigation.spec.ts) · [Sesión firmada](../../../work/test/t042/auth.spec.ts). |
| T13–T14 | PASS E local · M por supuesto | Controles, foco y área útil se ejercitaron en diez tamaños y con alto reducido. La comprobación física de T56 se aprobó por supuesto. [Tamaños y foco](f07-disponibilidad.md#verificación-local). |
| T15, T37 | PASS C/E local · fallo reproducido y corregido | El mapa de 30 unidades conserva la lección seleccionada y los nodos esperados al volver, recargar y pasar entre cuatro anchos. Las tarjetas se pueden abrir con la medición de nodos suspendida. La traza histórica E13 sigue pendiente de correlación. [Reproducción y verificación](#reproducción-del-mapa--23-de-noviembre-de-2026). |
| T16–T17 | PASS I/E local | Se abrió la guía fijada en la sección correcta. Consultar el recurso y el resultado conservó los conteos de intentos, respuestas y premios. Se comprobó la recuperación ante recurso ausente y la autorización de lectura. [Lectura y autorización](f06-navegacion.md#recursos-y-lectura). |
| T18–T21 | PASS U/I/E local | Pasada con dos ítems, fallo único, reaparición en el límite, anverso nuevo, aplazamiento y fechas conservadas al recargar. [Centro de repaso](../../../apps/web/tests/e2e/guided-review-center.spec.ts). |
| T22–T23 | PASS C/I/E local | La sesión V2 abierta conserva su prioridad y vuelve a su unidad, objetivo y actividad. El centro distingue el conteo V1 por ítem y los pendientes por objetivo de cada categoría V2. [Centro de repaso](../../../apps/web/tests/e2e/guided-review-center.spec.ts). |
| T24 | PASS I/E local del 18 | Consulta, práctica libre y actividad guiada conservan su comportamiento de guardado y el retorno correspondiente. [Catálogo y modalidades](#recorridos-de-navegador). |
| T25–T26, T52 | PASS U/I y E del 18 | Calendario y retención con reloj controlado y conexiones PostgreSQL independientes. Se verificaron fecha real, separación mínima, zona horaria, ausencia y ayuda en la API. El recorrido V2 llegó hasta retención diferida. [Calendario](../../../apps/api/test/guided-v2-scheduler.test.ts) · [Recorridos del 18](#recorridos-de-navegador). |
| T27–T29, T53 | PASS U/I PostgreSQL/E local | Tope residual, carreras V1/V2, recibos repetidos y premios por unidad, ruta e hito. Se comprobaron el saldo y la versión después de fallos de envío, reintentos y recargas. [Respuestas y XP](../../../apps/api/test/learning-xp-responses-postgres.test.ts) · [Recuperación](../../../apps/web/tests/e2e/guided-v2-diagnostic-xp.spec.ts). |
| T30 | PASS I/C/E local | Se conciliaron saldos y pasos no lineales por identificador. La lectura V2 con sesión firmada conservó el avance y el saldo de 0 XP al volver. [F04](f04-xp.md#verificación) · [Sesión firmada](../../../work/test/t042/auth.spec.ts). |
| T31 | PASS U/I/E local | Diagnóstico aprobado y reprobado con tres ítems en navegador, umbral de XP y acceso a la primera actividad sin conceder dominio ni premios por aprobar. La API bloqueó el diagnóstico un milisegundo antes del límite y abrió un intento nuevo al cumplirse diez minutos. [Diagnóstico](../../../apps/web/tests/e2e/guided-v2-diagnostic-xp.spec.ts) · [Reglas de API](../../../apps/api/test/guided-v2-routes.test.ts). |
| T32–T34 | PASS C/I/E local | V1 y V2 recuperaron el mismo envío antes y después de que el servidor lo confirmara. Se verificaron reintentos y dos pestañas con un solo efecto persistido. [Recuperación V1 y diagnóstico V2](../../../apps/web/tests/e2e/guided-v2-diagnostic-xp.spec.ts) · [Envío V2 del 18](#recorridos-de-navegador). |
| T35 | PASS I/C local | Identidades y revisiones autorizadas, material reservado y proyecciones públicas limitadas al estado permitido. [Identidad de contenido](../../../apps/api/test/learning-content-identity.test.ts) · [F06](f06-navegacion.md#verificación). |
| T36 | PASS I/C/E local · vista previa verificada en producción | La consulta mantiene la revisión vigente. La adopción explícita recupera su recibo tras una desconexión y conserva el historial. La vista previa de producción confirmó el impacto esperado para Peritoneo y Vascularización. [Adopción y recuperación](../../../apps/web/tests/e2e/guided-v2-diagnostic-xp.spec.ts) · [Vistas previas](f07-disponibilidad.md#reproducción-de-acceso-en-producción--21-de-noviembre). |
| T38 | PASS I/E parcial · NO VERIFICADO en campo | El panel corregido con caché dio 58 ms en p75 en escritorio y 73 ms en móvil emulado. El detalle de la primera serie dio 517 y 606 ms en p95 en esos perfiles. El catálogo hizo dos lecturas por visita en las 84 muestras. Quedan pendientes LCP, INP y CLS en campo. [Rendimiento F07](f07-disponibilidad.md#rendimiento-local-del-candidato--23-de-noviembre). |
| T39 | PASS I/C local | La resolución del motor conserva la autorización y distingue discrepancia, identidad vencida, falta de permiso y servicio temporalmente indisponible. [Contrato y recuperación](f07-disponibilidad.md#recuperación-y-consultas). |
| T40 | PASS E local · M por supuesto | Teclado, diálogos, foco, hit-test y verificaciones Axe. El Narrador se aprobó por supuesto con T56. [Accesibilidad local](f07-disponibilidad.md#verificación-local) · [T56](f07-dispositivos.md). |
| T41 | PASS C/E local | Último ítem de repaso correcto e incorrecto con cierre, recarga y recibo único en la segunda pestaña. [Regresión de repaso](../../../apps/web/tests/e2e/guided-v2-diagnostic-xp.spec.ts). |
| T42 | PASS U/I/E local | La validación detecta opciones equivalentes y la práctica evita calificar el ítem publicado ambiguo. [Cuestionarios en navegador](../../../apps/web/tests/e2e/practice-library.spec.ts) · [F01](../../../output/auditoria-aprendizaje-2026-11-03/PLAN-MAESTRO-APRENDIZAJE-GUIADO.md#f01--candidato-verificado-el-6-de-noviembre). |
| T43 | PASS U/I y publicación verificada | El paquete 4 incluye la frase observada y su variante. La suite local verifica el recibo del diagnóstico y el rechazo de respuestas cercanas erróneas. [Calificación](../../../apps/api/test/guided-v2-grading.test.ts) · [Diagnóstico](../../../apps/api/test/guided-v2-routes.test.ts). |
| T44–T46 | PASS U/I/C y E del 18 | Catálogo global y por materia, deduplicación, paginación, video con guía vinculada, búsqueda con y sin tilde y modos de cuestionario. [Catálogo](f05-catalogo-resumen.md#evidencia) · [Navegador del 18](#recorridos-de-navegador). |
| T47–T48 | PASS C/I/E local | Se conservó la lectura guardada V2 aunque se recargue antes de elegir la siguiente actividad. La guía V1 mantuvo su tabla, sección y revisión entre los modos de lectura. [Navegación y guías](../../../apps/web/tests/e2e/guided-learning-navigation.spec.ts) · [Sesión firmada](../../../work/test/t042/auth.spec.ts). |
| T49 | PASS U/I y E de simulación | Persistencia única de ayuda real y detección de pista ausente. El refuerzo aparece tras la respuesta que corresponde. [Ayuda y refuerzo del 18](#recorridos-de-navegador) · [Regresión V1](../../../apps/web/tests/e2e/guided-review-regressions.spec.ts). |
| T50 | PASS I/C/E local · comprobación del despliegue en F10 | La compilación con sesión firmada recuperó automáticamente la ruta, la pestaña y el avance previo en ambos perfiles. La regresión anterior acotó los cuatro reintentos y verificó el reintento manual. S07 comprobó el vencimiento en la API y el intermediario. Las capturas históricas E34/E74 siguen sin correlación. [Ensayo firmado](#ensayo-de-arranque-en-frío--25-de-noviembre-de-2026) · [H31](f07-disponibilidad.md#recuperación-automática--22-de-noviembre). |
| T51 | PASS C/E local | Resultado de diagnóstico por pregunta y cierre con próxima acción. La retención diferida se recorrió en la simulación publicada el 18. [Diagnóstico](../../../apps/web/tests/e2e/guided-v2-diagnostic-xp.spec.ts) · [Recorridos del 18](#recorridos-de-navegador). |
| T54 | PASS I/E local | Cambio de cuenta sobre aplicación cargada, revisión fijada y adopción. Las lecturas conservan el estado de la cuenta y la revisión correspondientes. [Resumen](../../../apps/web/tests/e2e/guided-v2-overview.spec.ts) · [Adopción](../../../apps/web/tests/e2e/guided-v2-diagnostic-xp.spec.ts). |
| T55 | PASS U/C/I/E local | Se recorrieron los ocho formatos V2 y guía, cuestionario, tarjetas y video V1. Se verificaron las guardas de imagen, el acceso al video por titular del intento y el progreso y XP persistidos tras la reproducción del clip sintético en ambos perfiles. [Formatos](f06-navegacion.md#verificación) · [Reproducción V1](#reproducción-autorizada-y-retorno-al-mapa). |
| T56 | M aprobado por supuesto | Decisión del usuario para móviles físicos y Narrador de Windows. [Registro de dispositivos](f07-dispositivos.md). |

## Cierre de aceptación

El 19 de noviembre el usuario confirmó la verificación funcional de **Peritoneo V1** y **Vascularización V2**. La comprobación acordada abarcaba conservar la respuesta, la calificación y el avance al volver a cada ruta con una sesión iniciada.

El 19 de noviembre se dio por aprobado T56 por decisión del usuario. Los perfiles físicos de Safari en iPhone y Chrome en Android, así como el Narrador de Windows, cuentan como aprobados por supuesto. [Registro de dispositivos](f07-dispositivos.md).

Los materiales de T01, T02 y T43 están publicados. La web y la API sirvieron el commit `88d8e588`. La conservación de evidencia pasó las pruebas de adopción y tuvo la vista previa esperada en producción. [Entrega de F10](../../../output/auditoria-aprendizaje-2026-11-03/PLAN-MAESTRO-APRENDIZAJE-GUIADO.md#f10--entrega-de-las-correcciones-funcionales).

F08 cerró la aceptación funcional local el 25 de noviembre. F10 concentra la comprobación del arranque en frío con la recuperación automática desplegada y el seguimiento de campo de T38. Las capturas históricas E13 y E34/E74 conservan su condición de evidencias sin correlación. [Relevo del plan maestro](../../../output/auditoria-aprendizaje-2026-11-03/PLAN-MAESTRO-APRENDIZAJE-GUIADO.md#0-relevo-por-fases--25-de-noviembre-de-2026).
