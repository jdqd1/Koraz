# Rutas de aprendizaje de Koraz

Implementación local para validar en preproducción. El panel reúne los dos motores. La autoría centrada en objetivos y el diagnóstico por pregunta se aplican a V2. Los materiales clásicos conservan su editor y sus inscripciones.

## Auditoría y decisiones

| Problema observado | Cambio y motivo |
| --- | --- |
| El listado cargaba detalles de cada ruta por separado y dejaba fuera rutas a partir del límite de 200. | Consulta agrupada, búsqueda por título o tema, filtros de estado y orden por fecha, nombre o tema. La fila muestra estado, fecha y tamaño. Vista previa, copia, publicación y archivo quedan en el menú. |
| Eliminar podía implicar una pérdida definitiva. | El panel usa una papelera reversible. La recuperación deja la ruta archivada hasta que se decida reactivarla. El servidor valida permisos y versión y registra cada operación. |
| Había que alternar entre datos, objetivos y recorrido para escribir la primera pregunta. | Una sola vista permite escribir, plegar, duplicar, arrastrar, mover por teclado y probar actividades dentro de cada objetivo. El banco y las unidades siguen disponibles para edición avanzada. |
| La bibliografía y los metadatos interrumpían la creación. | Se ocultan en un desplegable. Una fuente única se asigna al crear el objetivo y puede aplicarse donde falte. Reutilizar una lectura conserva su procedencia. Publicar sigue exigiendo revisión y cobertura. |
| El guardado manual dejaba expuestos cambios incompletos. | Copia local por pestaña, deshacer hasta 16 cambios y guardado de borradores válidos tras 1,8 s de inactividad, desde la primera actividad. Si otra sesión cambió la revisión, se permite descargar la copia. |
| Avanzar podía confundirse con dominar el tema. | El estudiante ve la actividad, su objetivo y el avance. El balance por concepto se actualiza durante la ruta, al cerrar objetivos y al finalizar. El motor existente conserva el control de XP, intentos, certificación y repasos. |

Se generan el identificador de URL, la descripción inicial, la primera unidad y la inclusión de objetivos obligatorios en el plan de repaso. El editor prepara evaluaciones pendientes a partir de preguntas elegibles sin inventar contenido ni reemplazar decisiones editoriales.

## Conceptos y recomendaciones

Cada pregunta, incluidas las de evaluación, puede heredar conceptos del objetivo o llevar una selección propia. Hay autocompletado, asignación múltiple y en bloque, y control de nombres equivalentes por mayúsculas, espacios y tildes. La materia y la unidad proceden de las relaciones de catálogo y de la estructura de la ruta. Los conceptos y referencias opcionales se guardan por UUID en el paquete versionado. Se resuelven los nombres y enlaces vigentes de guías, secciones, flashcards y cuestionarios. Sin etiquetas, se agrupa por objetivo.

El servidor cuenta respuestas válidas, calificadas sin ayuda. Excluye lecturas, autoevaluaciones, simulaciones y evaluaciones abiertas. Acepta una respuesta por familia de preguntas en 24 horas y considera las seis últimas evidencias. Los umbrales se definen en [concepts.ts](../../apps/api/src/guided-learning/v2/concepts.ts).

- **Sin evaluar** con menos de dos evidencias.
- **Prioridad alta** tras dos errores consecutivos.
- **Necesita repaso** si la última respuesta fue incorrecta o falló al menos la mitad.
- **Dominado** con cuatro o más evidencias, al menos 80 % de aciertos, tres familias diferentes, una aplicación acertada y última evidencia de hace 30 días como máximo.
- **En consolidación** para las demás combinaciones.

Se priorizan las dificultades, se muestra el error frecuente descrito por el autor y se ofrece un recurso relevante, con preferencia por la sección concreta. Solo se recomiendan materiales gratuitos publicados y visibles en el catálogo. Si falta un recurso, se puede ofrecer práctica correctiva cuando el servidor la habilita.

## Validación y mediciones

| Indicador | Antes | Ahora | Método |
| --- | --- | --- | --- |
| Vistas para llegar de los datos a la primera actividad V2 | 3 | 1 | Comparación del flujo y código |
| Campos iniciales que el autor debe completar, sin contar contenido académico | 4 | 2 | Título y tema. Se automatizaron descripción y nombre de la primera unidad |
| Consultas del listado clásico con N rutas clásicas | 1 + 5N | 5 si hay resultados | Inspección del proveedor, sin medición de latencia |

No se cronometró a autores ni se estimó un ahorro de tiempo. La segunda revisión corrigió el solapamiento de la barra de guardado en tablet, compactó controles en móvil y alineó los nombres accesibles de las pestañas. En Chromium se verificaron anchos de 320 a 1360 px sin desbordamiento horizontal en los casos revisados.

- Pasaron 391 pruebas web y 194 de API en las suites seleccionadas. Las 20 que requerían PostgreSQL se ejecutaron después en instancias desechables. Se verificaron tipos, contratos, esquema exportado y lint de los componentes revisados.
- En Playwright pasaron diez escenarios de usabilidad del editor de escritorio con datos simulados, incluidas comprobaciones con axe, y la creación por teclado en escritorio y móvil con la API local. Otra prueba de escritorio recorrió la simulación sin modificar los registros del estudiante, publicó la versión aprobada y verificó su identificador desde el servicio del estudiante. Se probaron también arrastre y recarga, etiquetas, recuperación de un fragmento incompleto, deshacer, copia clásica y V2, papelera y restauración.
- En PostgreSQL local se creó, revisó, aprobó y publicó una ruta sintética de vascularización. Una lectura y el primer fallo dejaron el concepto sin evaluar. El segundo fallo elevó Arteria maxilar a prioridad alta. Tras adelantar dos días el reloj de prueba, un acierto cambió a necesita repaso y conservó el avance en 3 de 9. El enlace abrió el encabezado de la guía de prueba a 150 px del borde superior.

[Panel](evidencias-redisenio/routes.png) · [Editor](evidencias-redisenio/studio-1360.png) · [Tablet](evidencias-redisenio/studio-768.png) · [Móvil](evidencias-redisenio/studio-320.png) · [Estudiante](evidencias-redisenio/student-m.png) · [Destino del repaso](evidencias-redisenio/guide-dest.png)

## Antes de producción

La [migración 0043](../../database/migrations/0043_learning_path_trash.sql) añade una fecha opcional de eliminación a learning_paths y exige que toda ruta en papelera esté archivada. No cambia las filas anteriores. Aplicarla antes de desplegar la API. Para revertir, recuperar la papelera, volver al código anterior y retirar la columna. Las referencias académicas usan el JSONB existente. No se añadió otro registro de respuestas.

El diagnóstico es formativo y sus umbrales requieren validación docente. Los conceptos se reutilizan dentro de la ruta y sus versiones. Falta un catálogo común para comparar rutas independientes. No hay un perfil longitudinal global. Conviene validar los permisos con sesiones reales, las suscripciones, la navegación en guías reales reeditadas y el rendimiento de catálogos grandes. El entorno sintético no cubrió el inicio de sesión ni el registro de vistas de guías. No se ejecutó toda la CI, una compilación de producción ni una auditoría WCAG completa. No se desplegó ni se modificó producción.
