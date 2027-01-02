# Inicio y navegación de Koraz

## Portada pública · 29 de diciembre de 2026

En la [portada](src/components/landing-screen.tsx), «Comenzar gratis» lleva al registro. «Recursos» apunta a la demostración. La descripción aparece como texto entre el título y los indicadores. Los planes comparten beneficios y mantienen el precio y la frecuencia seleccionados. Se aplica la jerarquía de [acciones de Carbon](https://carbondesignsystem.com/components/button/usage/) (Overview, b341fcf) y la escala [expresiva](https://carbondesignsystem.com/elements/typography/overview/) (Productive and expressive type sets, 2a8ebd3) con Plus Jakarta Sans y los colores de Koraz.

La [demostración](src/components/landing.module.css) usa un [carrusel](https://ant.design/components/carousel/) con controles laterales y cuatro indicadores. Cada indicador tiene un centro fijo. Al confirmar la vista, el activo se alarga hacia ambos lados sin mover los demás. Flashcards, Rutas de aprendizaje, Guías y Banco de preguntas conservan su estado. La guía amplía la lámina original y su cita numérica abre una [ventana informativa](https://carbondesignsystem.com/components/modal/usage/#passive-modal) con un título, el número de cita y una explicación breve. Al cerrarla, el foco vuelve a la cita. El banco ofrece una respuesta única con explicación inmediata. En móvil, el deslizamiento lateral cambia de recurso y el vertical permite recorrer la página. Las vistas alternan cada siete segundos hasta recibir el puntero, un toque o el foco. La órbita y las tarjetas de fondo siguen en movimiento. Con movimiento reducido se elige la vista manualmente y se desactivan las animaciones.

En el [lector de guías](src/components/guide-figures.tsx), las imágenes agrupadas entran desde el lado de avance en 340 ms al usar las flechas. En el lector y la portada, el contenido sigue al dedo y muestra la vista contigua. Al soltar, el cambio se completa en 240 ms o vuelve al origen si el recorrido horizontal es menor de 32 px. El indicador activo se alarga desde su centro sin desplazarse, tanto en la lectura como al ampliar. Se respeta la preferencia de movimiento reducido.

La [lámina anterior del cráneo](public/anatomy/craneo-anterior.jpeg) es una copia estática de la fuente Sobotta del temario de Koraz. Las preguntas se contrastaron con [OpenStax, Anatomy and Physiology 2e, 7.2](https://openstax.org/books/anatomy-and-physiology-2e/pages/7-2-the-skull). Al valorar el recuerdo, la siguiente tarjeta pasa al frente. «Ver pregunta» recupera el anverso sin calificar. La ruta empieza en el hueso frontal y conserva su posición independientemente de la tarjeta. Cada punto abre una explicación y señala el hueso en la imagen. Solo «Siguiente paso» permite avanzar por los huesos de la órbita y lleva el foco al nuevo punto. El último permite volver al inicio. El progreso es local a la demostración.

En [registro y acceso](src/app/acceder/page.tsx) se mantienen juntos los campos con sus etiquetas, la recuperación de contraseña y el cambio de modo. Se adaptó [Carbon, Login, Anatomy](https://carbondesignsystem.com/patterns/login-pattern/) (98ae4e9) al formulario único de Koraz. El destino elegido se conserva al cambiar de modo.

En la [prueba de la portada](tests/e2e/landing.spec.ts) comprobar el carrusel, la guía y las respuestas del banco, el movimiento continuo del fondo, el foco y desplazamiento de la ruta, el acceso móvil sin menú, el registro gratuito y las cuatro combinaciones de suscripción. Revisar el [reflujo](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) a partir de 320 px y el cambio a dos columnas en 801 px.

El 30 de diciembre de 2026 se agruparon título, descripción y vista en una sola pista del carrusel. Las flechas quedan fijas. La comparación de planes aplica la jerarquía de Carbon indicada arriba. Básico lleva «Más vendido» y la acción principal. Comprobar el arrastre parcial, el regreso y la alineación de precios y acciones en ambas frecuencias.

## Estudio

Hasta 960 px, la [navegación móvil](src/components/app-shell.tsx) muestra de izquierda a derecha Inicio, Guías, Flashcards, QBank y Rutas cuando está habilitada. Arriba quedan perfil, buscador y notificaciones. Materias se abre desde el perfil. El lector conserva Inicio en su cabecera reducida porque oculta la navegación inferior. Comprobar el [reflujo a 320 px](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) y el acceso directo al banco en la [prueba de QBank](tests/e2e/question-bank.spec.ts).

En [Inicio](src/components/dashboard-screen.tsx), el estudiante puede retomar la última guía en un clic. Si no hay lectura, el mismo espacio permite explorar las guías. La materia se muestra junto a la acción y cada fila de la lista conserva título y materia.

[Mis rutas](src/components/learning/learning-dashboard-routes.tsx) conserva los destinos, actividades y progreso del servidor. Las secciones de aprendizaje dependen de la función habilitada para la sesión.

## Flashcards

La [biblioteca](src/components/flashcards/flashcards-screen.tsx) sigue las referencias aprobadas de escritorio y móvil. La franja reúne las tarjetas pendientes de mazos y rutas. En móvil, «al día» cuenta las tarjetas de la colección cuyo próximo repaso aún no vence. El total incluye también los repasos pendientes de rutas. En escritorio, la barra de cada mazo cuenta las tarjetas que ya pasaron por una sesión de repaso. El punto rojo señala pendientes.

La [prueba de Flashcards](tests/e2e/guided-v2-flashcards.spec.ts) comprueba que cambiar de vista conserva el mazo abierto. Los dos botones anuncian la vista activa según [Button Pattern, About This Pattern](https://www.w3.org/WAI/ARIA/apg/patterns/button/). Comprobar el [reflujo, criterio 1.4.10](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) a 320 px y las dos columnas desde 360 px.

Desde 1240 px, la cuadrícula muestra tres mazos por fila con la barra lateral colapsada y dos al expandirla. La vista de lista conserva una sola columna.

Dentro del mazo, la [prueba del editor](tests/e2e/flashcards-decks.spec.ts) cubre la lista y la cuadrícula de dos columnas. El buscador permanece abierto y las acciones de cada fila pasan a un menú en móvil, según [Open search e Inline actions de Carbon](https://carbondesignsystem.com/components/data-table/usage/). El selector de orden se comparte entre vistas. Practicar usa la selección o, si está vacía, los resultados visibles. Las tarjetas sin fecha de incorporación conservan su orden de repaso detrás de las fechadas.

La práctica libre y el repaso comparten la vista de estudio a pantalla completa. El título y el progreso quedan arriba. La tarjeta ocupa el alto restante y permite desplazar contenido largo. Solo el repaso actualiza el calendario. Sus cuatro respuestas muestran el plazo calculado por el contrato compartido. En pantallas de hasta 550 px se distribuyen en dos filas. Verificar el orden y la activación con teclado según [WAI, Button, Keyboard Interaction](https://www.w3.org/WAI/ARIA/apg/patterns/button/#keyboardinteraction) y el espacio táctil de Inicio según [WAI, Styling Menus](https://www.w3.org/WAI/tutorials/menus/styling/). La tarjeta es un [botón de dos estados](https://www.w3.org/WAI/ARIA/apg/patterns/button/) con nombre estable. Los ajustes usan [casillas independientes](https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/) y un [diálogo modal](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/) con salida por Escape según «About This Pattern» de WAI-ARIA APG. El editor agrupa los controles por cara. La [prueba de mazos](tests/e2e/flashcards-decks.spec.ts) verifica formato, selección, giro por teclado, práctica y transferencias.

## Mis rutas

El [catálogo](src/components/learning/learning-home-screen.tsx) muestra materias y unidades desplegables. La selección inicial prioriza la sesión abierta. La búsqueda y los filtros acotan las rutas visibles. El progreso se calcula sobre las actividades previstas y cuenta también las ya cubiertas. A partir de 1040 px útiles, el [detalle](src/components/learning/catalog-detail.tsx) aparece junto a la lista. Con menos espacio se abre un panel con «Volver». El título enlaza a la ruta completa. «Repetir completadas» muestra las actividades que el servidor permite practicar de nuevo.

Para el teclado se siguen los apartados Keyboard Interaction de [Disclosure](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/) y [Dialog (Modal)](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/). Comprobar [búsqueda, progreso, reintento, repetición y retorno del foco](tests/e2e/learning-catalog.spec.ts) en escritorio y móvil.

El [organizador](src/components/learning/editor/directory.tsx) comparte selectores con la creación de rutas e importación. Las altas se hacen en contexto y la administración requiere permisos de taxonomía. Se aplica [Forms, Respect the user](https://carbondesignsystem.com/patterns/forms-pattern/) (6edae6a). Los temas de ruta son contenidos académicos de tipo tema. Los términos editoriales de guías tienen otro ciclo de vida. Reubicar una ruta modifica su ubicación de catálogo y conserva la versión académica.

En la [ruta](src/components/learning/catalog-detail.tsx) se destaca comenzar o continuar. Diagnóstico y recursos se agrupan como acciones secundarias según [Button, When to use](https://carbondesignsystem.com/components/button/usage/) de Carbon. «Volver a la unidad» abre la ruta en Mis rutas y despliega la unidad de la actividad. En móvil se abre el panel de detalles. Las flashcards de la unidad enlazan directamente con su mazo.

En la [prueba de catálogo](tests/e2e/guided-v2-directory.spec.ts) comprobar creación, cambio de ubicación, búsqueda, regreso desde los recursos, sesión y estado en curso. Probar el [reflujo de W3C, criterio 1.4.10](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) desde 320 px hasta 1440 px. Revisar los dos esquemas de color y los nombres largos.

## Flashcards y cuestionarios

[Flashcards](src/components/flashcards/flashcards-screen.tsx) tiene acceso propio en la barra lateral. El estudiante puede crear tarjetas, estudiar las pendientes o abrir un mazo. El estudiante gira la tarjeta antes de calificarla. Estudiar ahora reúne los mazos y repasos de rutas seleccionados. La selección se guarda en la cuenta y se actualiza al recuperar el foco y cada 30 segundos en la biblioteca visible. Si otro dispositivo guardó cambios mientras el diálogo estaba abierto, se muestran los ajustes vigentes para revisarlos. Las tarjetas que se añaden desde una ruta conservan su unidad de origen y comparten el mismo calendario en ambas vistas.

En «Explorar» se busca por guía o tema. El detalle reutiliza «Ver mazo». La [casilla de grupo](https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/#aboutthispattern) refleja solo las filas visibles y conserva las selecciones al filtrar. El [diálogo de destino](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/#keyboardinteraction) admite Escape y permite elegir o crear un mazo. Comprobar ambas opciones en la [prueba de catálogo](tests/e2e/flashcards-decks.spec.ts).

En una guía, el [visor de tarjetas](src/components/flashcards/study.tsx) permite guardar una o todas. Cada recurso aparece solo si contiene material propio. El cuestionario presenta una pregunta con sus opciones alineadas, la explicación tras responder y una acción para avanzar.

El 28 de diciembre de 2026 se aplicaron los criterios de [navegación de Ant Design](https://ant.design/docs/spec/navigation/) (cb7d537) para evitar repetir enlaces de ubicación y de Carbon para [listas con acciones](https://carbondesignsystem.com/components/contained-list/usage/) (bdbfb3a) y [diálogos de tareas breves](https://carbondesignsystem.com/components/modal/usage/) (f741d29). Comprobar en móvil y escritorio la lectura de textos largos, el avance con teclado, el retorno del foco y que importar tarjetas no modifique las preguntas.

## Presentación

[El módulo de Inicio](src/components/study-home.module.css) limita la lectura a 1320 px, usa Plus Jakarta Sans y reserva el fondo azul intenso para la lectura en curso. Los iconos de Phosphor acompañan al texto. [La navegación](src/app/navigation.css) comparte superficies blancas y una selección azul. El panel lateral mantiene su preferencia guardada. En la cabecera, Escape cierra el menú y devuelve el foco a su botón.

## Decisiones y pruebas del 26 de diciembre de 2026

- La captura inicial mostraba un espacio vacío entre rutas y repaso. Se agruparon en una columna independiente y se mantuvo un enlace directo para explorar rutas. Se aplicó la orientación de [Carbon sobre estados vacíos](https://carbondesignsystem.com/patterns/empty-states-pattern/) en su sección Overview, revisión local bbc2e9d.
- Se mantuvieron los destinos y los grupos de navegación para evitar pasos adicionales, siguiendo los principios de [Ant Design sobre navegación](https://ant.design/docs/spec/navigation/), revisión local cb7d537. Se conservaron las convenciones de Koraz para el lector y la barra inferior móvil.
- En escritorio se muestran dos columnas bajo la lectura. Hasta 960 px, las rutas y el repaso preceden a las guías recientes. Hasta 680 px se apilan. Al probar cambios, revisar 360, 390, 768, 1024 y 1440 px, ambos estados de la barra lateral, títulos largos, progreso desplegable, errores y aprendizaje desactivado.

## Navegación inferior móvil

Hasta 960 px, la barra inferior y la cabecera flotan sobre el contenido. Ambas usan fondo blanco sólido sin degradado ni desenfoque. La barra inferior respeta el área segura. Inicio, Guías y Materiales conservan su orden. Rutas aparece cuando la sesión habilita el aprendizaje guiado. Se adaptó la recomendación de [Android sobre destinos estables](https://developer.android.com/develop/ui/compose/components/navigation-bar) a la navegación web existente. Materiales es un botón desplegable y no sustituye a la página actual.

La selección visual pasa al botón al abrir Materiales. Escape cierra el panel y devuelve el foco al botón. El lector conserva su barra propia. Probar el menú con teclado y tacto en 320, 360, 390, 768 y 960 px, además del cambio a escritorio en 961 px.
La cápsula compartida se desplaza en 340 ms al cambiar la selección. Toma el ancho de la primera columna para adaptarse a tres o cuatro destinos. Con movimiento reducido, el cambio es inmediato.

## Editor de rutas V2

El [editor](src/components/learning/editor/v2/editor-shell.tsx) comparte con el de guías el [modo de pantalla completa](src/app/guide-workspace.css). La barra mantiene la flecha para volver a Rutas, cuatro secciones y el estado del borrador. Unidades reúne los objetivos, sus requisitos y las actividades. Los comandos de fila aparecen con puntero o foco y se agrupan en pantallas estrechas.

El 27 de diciembre de 2026 se adaptó [Content switcher de Carbon, Overview](https://carbondesignsystem.com/components/content-switcher/usage/) (94e9ec1) para alternar entre Objetivos y Actividades en el [navegador lateral](src/components/learning/editor/v2/unit-navigator.tsx). Ambas vistas conservan la unidad y los grupos desplegados. Abrir, crear o duplicar una actividad desde un objetivo lleva directamente al [editor con vista previa](src/components/learning/editor/v2/activity-editor.tsx). La vista previa interactiva permite probar la actividad sin el panel de configuración. Al volver a Objetivos se resalta la actividad seleccionada. Los botones Añadir de las dos vistas y de Evaluaciones conservan el icono de 16 px a la izquierda, según la convención de Koraz.

El selector identifica la vista y cada unidad es un encabezado de segundo nivel. Añadir ocupa un pie independiente de la lista. El [selector de actividades](src/components/learning/editor/v2/activity-picker.tsx) muestra una frase sobre cuándo elegir cada actividad encima del ejemplo, también en móvil. Se mantiene una sola tarea en el diálogo según [Carbon, Modal, Overview](https://carbondesignsystem.com/components/modal/usage/), consultado el 27 de diciembre de 2026. Reiniciar se conserva en la vista previa del editor. Se aplicaron los apartados Sizing y Danger modal de [Carbon](https://carbondesignsystem.com/components/modal/usage/) (f741d29). Las siete actividades principales agrupan las variantes en el selector de modalidad. Respuesta abierta reúne Respuesta breve, Explicación propia y Tarjeta de recuperación. En las evaluaciones solo se ofrece Respuesta breve de este grupo. En práctica y repaso se compara la respuesta escrita con la referencia antes de valorarla. Comprobar los ejemplos de cada modalidad sin desplazar la vista inicial, el acceso a la papelera con teclado y tacto, la confirmación del contenido afectado y la protección de vínculos externos.

Las unidades se distinguen por el fondo y el peso del título. Solo las actividades llevan iconos de color. Los elementos de cada grupo llevan sangría e icono. Hay un solo nivel de anidación, por lo que se usan listas de botones siguiendo el criterio de [Carbon sobre vistas de árbol](https://carbondesignsystem.com/components/tree-view/usage/). Los paneles desplegados alternan blanco y gris azulado según el [modelo de capas de Carbon](https://carbondesignsystem.com/elements/color/overview/).

Se aplicaron los criterios de visibilidad de [Carbon, Accordion, Overview](https://carbondesignsystem.com/components/accordion/usage/) y la agrupación de comandos de [Fluent, Toolbar](https://github.com/microsoft/fluentui/blob/55f124b509338a3000a68f6a57176282e0a96f98/packages/react-components/react-toolbar/stories/src/Toolbar/ToolbarDescription.md). Se mantienen visibles el título de la actividad, la solución y los errores. Las opciones secundarias se agrupan por función y la validación puede abrirlas. Se conservan los colores, la tipografía y los iconos de Koraz.

El título se edita en la cabecera. Detalles reúne catálogo, descripción, disciplina y fuentes. El estado de cada objetivo se conserva mientras se edita la ruta. La acción principal de Añadir actividad repite el último tipo elegido, empezando por Elección única. La flecha permite escoger otro tipo según el patrón [Combo button de Carbon](https://carbondesignsystem.com/components/menu-buttons/usage/#combo-button), revisión local bc22bcd, consultada el 27 de diciembre de 2026.

En [Evaluación y repaso](src/components/learning/editor/v2/assessment-editor.tsx), la navegación agrupa los controles por momento de la ruta y separa el plan de repaso. Se adaptó [Side Navigation de Ant Design](https://ant.design/docs/spec/navigation/), revisión local cb7d537, a la selección de una evaluación a la vez. En escritorio el panel de objetivos muestra cuántas preguntas incluye cada uno y permite crear una directamente. Hasta 1000 px, los objetivos van después del banco con acceso directo desde la cabecera.

El 27 de diciembre de 2026 se reutilizó la vista de estudiante de Actividades. Se aplicó la sección Overview de Carbon sobre [selección única](https://carbondesignsystem.com/components/radio-button/usage/) (e2dccff) para marcar la respuesta junto al texto y [selección múltiple](https://carbondesignsystem.com/components/checkbox/usage/) (adadd76) para los objetivos y las preguntas incluidas. En la prueba del editor, cambiar la respuesta correcta y volver a la anterior, probar la pregunta, regresar a la fila y cancelar la retirada de un objetivo con preguntas vinculadas.

En la [prueba del editor](tests/e2e/route-editor-v2-usability.spec.ts), comprobar la salida con cambios, el foco al volver, la conservación de vínculos y la amplitud de la vista previa a 1440 px, el tamaño de los iconos y la apertura del panel correcto al localizar errores. Revisar también títulos largos, contadores de dos cifras, cambio de unidad, teclado, repetición del tipo de actividad y edición independiente de los controles y del plan de repaso.

## Navegación y lectura

El 27 de diciembre de 2026 se adoptó la interacción de [acordeón de Fluent](https://github.com/microsoft/fluentui/blob/master/packages/react-components/react-accordion/stories/src/Accordion/AccordionDescription.md) para los grupos laterales. En Koraz se permite un solo grupo abierto. Comprobar que al colapsar el panel los iconos conservan su posición horizontal durante toda la transición.

En el [lector](src/components/content-detail-screen.tsx), la cabecera de escritorio incluye búsqueda e Inicio. Al bajar desaparece y al subir vuelve. El foco en la cabecera la mantiene visible. En móvil, el título y Favorito van sobre los controles de lectura. Índice y Recursos permanecen al pie.

Las [pestañas laterales](src/app/guide-reader.css) arrancan cerradas. Con puntero se extienden 12 px hacia el centro sin mover la hoja. Un clic, Intro o Espacio alternan el panel según [W3C Disclosure, Keyboard Interaction y WAI-ARIA](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/). Se omite el movimiento si el sistema lo solicita según [W3C C39, Description](https://www.w3.org/WAI/WCAG22/Techniques/css/C39). Comprobar ambos lados, el centrado de la hoja y la navegación en [escritorio y móvil](tests/e2e/publishing-guide.spec.ts).

## Administración de rutas

El 27 de diciembre de 2026 se agruparon búsqueda, estado y orden en el [listado](src/components/learning/editor/learning-paths-editor-index.tsx), siguiendo la sección Toolbar de [Carbon Data table](https://carbondesignsystem.com/components/data-table/usage/) (024d1f2). La creación y la importación comparten cabecera. Hasta 700 px de ancho disponible, el estado y la fecha pasan debajo del nombre.

Mientras Next.js prepara la navegación, la fila conserva su altura y muestra el aviso de [carga en línea](https://carbondesignsystem.com/components/inline-loading/usage/) (Overview, 1b0ddf2). Con movimiento reducido se conserva el texto sin giro. La [prueba del índice](tests/e2e/route-editor.spec.ts) mantiene pendiente la navegación con teclado y comprueba el aviso y la altura en móvil y escritorio.

## Banco de preguntas

El [inicio del banco](src/components/question-bank-dashboard.tsx) calcula el porcentaje global sobre el total de preguntas. El anillo muestra la proporción y las barras comparan los siete últimos exámenes fechados en una escala de 0 a 100. Cada barra o fila abre el detalle. Los exámenes antiguos cuentan para el total y conservan los datos que faltan como desconocidos. Se adaptó [Carbon, Chart types, Comparisons](https://carbondesignsystem.com/data-visualization/chart-types/) (44236eb, 28 de diciembre de 2026).

En el [creador](src/components/question-bank.tsx), buscar limita las acciones de grupo a las coincidencias y mantiene las selecciones anteriores. Las casillas de materia y tema admiten selección parcial. Se cuenta una vez cada pregunta compartida. El catálogo solo recibe metadatos. Ambos modos corrigen al responder. Mostrar la respuesta bloquea la pregunta y cuenta como incorrecta. Solo se omiten las pendientes al terminar. La selección adaptativa prioriza errores del último intento y luego preguntas nuevas.

El [examen](src/components/question-bank-player.tsx) ocupa la pantalla. El índice se abre desde Preguntas hasta 800 px para mantener el [reflujo, WCAG 1.4.10](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html). Ambos modos muestran el tiempo por pregunta y el total. Volver aparece a partir de la segunda pregunta. El acierto y el error combinan texto, icono y [color, WCAG 1.4.1](https://www.w3.org/WAI/WCAG22/Understanding/use-of-color.html). La corrección se despliega hacia abajo y se desplaza solo si falta espacio, con [movimiento reducido, WCAG 2.3.3](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html). La imagen ampliada conserva el [teclado del diálogo, APG](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/). La prueba de navegador cubre tachado, retroceso, consulta, ampliación y reintento.

El índice muestra número y dificultad desde el inicio. Al responder incorpora el estado y el enunciado. En Estudio, la explicación general y sus imágenes se abren una sola vez en el panel de consulta. Las justificaciones disponibles se abren juntas y cada una se puede plegar por separado según [Carbon, Accordion, Overview](https://carbondesignsystem.com/components/accordion/usage/). Si el texto contiene el encabezado «Puntos clave» en su propia línea, la lista aparece tras las imágenes. Verificar con [Playwright](tests/e2e/question-bank.spec.ts) los indicadores, el reintento y el plegado independiente. El informe respeta el modo del intento.

El panel se coloca a la derecha desde 1100 px y debajo de las opciones entre 801 y 1099 px. Hasta 800 px, la cabecera muestra progreso y acceso al laboratorio en un diálogo. Pregunta y Explicación comparten fila con los relojes en Estudio. Preguntas abre el índice y permite volver desde la segunda pregunta. El pie mantiene la acción de avance. Ambos modos permiten consultar los [valores de laboratorio](src/components/question-bank-labs.json). Se aplican [Tabs, Keyboard Interaction](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/#keyboardinteraction) para recorrer los grupos con flechas y [Tables with Two Headers](https://www.w3.org/WAI/tutorials/tables/two-headers/) para asociar cada valor a su parámetro y sistema de unidades. Verificar la navegación y la visibilidad por modo en la prueba del banco.

El [panel administrativo](src/components/question-bank-admin.tsx) reúne búsqueda, materia y origen sobre las filas según [Carbon, Data table, Toolbar](https://carbondesignsystem.com/components/data-table/usage/) (024d1f2, 28 de diciembre de 2026). Se consultan 25 filas por página. La selección masiva se limita a la página visible y se limpia al cambiar los filtros. El título de guía identifica el origen de una copia independiente. El editor permite comprobar la solución antes de guardar con Ctrl o Cmd + Enter.

El [informe](src/components/question-bank-report.tsx) ocupa la vista al terminar o desde el historial. El anillo siempre incluye todas las preguntas. Los [filtros de la lista](https://carbondesignsystem.com/components/content-switcher/usage/#when-to-use) muestran recuentos. Las omisiones no ofrecen solución ni flashcards. Solo aparecen comparaciones con muestra suficiente. El [diálogo de guardado](https://carbondesignsystem.com/components/modal/usage/#transactional-modal) permite [elegir un mazo](https://carbondesignsystem.com/components/select/usage/#when-to-use) o crear uno para todas las tarjetas de preguntas contestadas. La prueba de navegador verifica filtros, navegación y ambos destinos.

La [prueba de navegador](tests/e2e/question-bank.spec.ts) usa datos simulados. Revisar 360, 390, 768, 1024 y 1440 px, el retorno del foco al cerrar, la barra de acciones sobre la navegación móvil, el reintento del guardado y la edición independiente.

## Rutas de estudio · 29 de diciembre de 2026

En la [ruta](src/components/learning/catalog-detail.tsx), el avance de las actividades precede al próximo contenido y a un único botón principal. En móvil el botón ocupa el ancho disponible. Repasar y hacer el diagnóstico son acciones secundarias. Recursos conserva las referencias de la unidad y de sus respuestas. En una sesión se muestra el contenido y se conserva la salida, el feedback y el reintento de guardado.

Se adoptó la jerarquía de [GOV.UK, Default buttons](https://design-system.service.gov.uk/components/button/) y el estado en fila de [Task list](https://design-system.service.gov.uk/components/task-list/). El servidor habilita la siguiente actividad del itinerario y permite repetir las completadas. En la lista, el check indica finalización y los botones de reproducción y repetición conservan nombres accesibles según [WAI-ARIA](https://www.w3.org/WAI/ARIA/apg/patterns/button/). Verificar el [reflujo](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) desde 320 px, la reanudación y el repaso con una actividad abierta. Una respuesta de repaso no completa una actividad pendiente.

## Actividades de las rutas · 29 de diciembre de 2026

En la [sesión](src/components/learning/v2/player.tsx), la pregunta precede a las opciones. «Enviar respuesta» se habilita al completar la actividad. Las pistas disponibles son opcionales. Las referencias quedan en Recursos. La explicación y la comparación aparecen al responder, sin paneles desplegables. La acción sigue al contenido para que nunca tape la última opción.

Los [selectores](src/components/learning/v2/renderers/visual.module.css) muestran la respuesta completa. Si el formulario mide hasta 520 px, cada término aparece encima de su selector. Se aplicaron los criterios de [reflujo de W3C](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) y de [acciones de GOV.UK](https://design-system.service.gov.uk/components/button/). En la [prueba del reproductor](tests/e2e/activity-player-redesign.spec.ts) revisar «Profunda» y «Superficial» a 320 y 390 px, la tabla en escritorio, la pista y el reintento sin perder la respuesta.

## Nuevo examen

El [creador](src/components/question-bank.tsx) conserva la cabecera y la navegación lateral de Koraz. En móvil, la barra de inicio del examen queda encima de la navegación inferior. Las dos referencias aprobadas guían la presentación. Hasta 800 px, [las pestañas y sus flechas de teclado](https://www.w3.org/WAI/ARIA/apg/patterns/tabs/#keyboardinteraction) alternan los paneles sin borrar la selección. En escritorio se ven juntos. La cantidad y la acción de inicio quedan fuera del área de desplazamiento.

Cada [control de expansión](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/) es independiente de la [casilla de selección parcial](https://www.w3.org/WAI/ARIA/apg/patterns/checkbox/). Los filtros mantienen visibles las ramas vacías con cantidad cero. Los recuentos de cada grupo de filtros aplican los demás filtros y cuentan una sola vez cada clave. En la [prueba del banco](tests/e2e/question-bank.spec.ts) revisar la recuperación de la selección, los límites de cantidad y ambos modos de sesión.

## Administración del banco de preguntas

El [catálogo](src/components/question-bank-catalog.tsx) agrupa los temas por materia. La búsqueda expande las coincidencias y cada tema abre su propia lista. Se adaptó el apartado «When to use» de [Accordion de Carbon](https://carbondesignsystem.com/components/accordion/usage/) a un único nivel desplegable. Los botones para editar y eliminar están fuera del botón de expansión. El área de [carga por arrastre](https://carbondesignsystem.com/components/file-uploader/usage/#drag-and-drop-file-uploader) admite también selección de archivos y confirma destino y cantidades antes de publicar. Las [pruebas de navegador](tests/e2e/question-bank.spec.ts) cubren el recorrido en escritorio y móvil.

La materia lleva un libro, la unidad una carpeta sobre fondo suave y los temas una guía vertical. El «+» crea una unidad desde la materia o un tema desde la unidad. Se adaptaron [Nesting nodes](https://carbondesignsystem.com/components/tree-view/usage/#nesting-nodes) (8607310) e [Icon only buttons](https://carbondesignsystem.com/components/button/usage/#icon-only-buttons) (b341fcf) de Carbon al acordeón existente. La confirmación de [Danger modal](https://carbondesignsystem.com/components/modal/usage/#danger-modal) (f741d29) debe incluir también los temas ocultos por el filtro. Verificar cancelación, conflicto, foco y conservación de las preguntas en otras ubicaciones con las pruebas del catálogo y [PostgreSQL](../api/test/question-bank-postgres.test.ts).

## Detalle del examen

El [informe](src/components/question-bank-report.tsx) sigue la captura aprobada de «Examen 9». La primera pregunta se abre al entrar. El resumen conserva los totales del examen al filtrar. Hasta 900 px se coloca encima de las preguntas. La cabecera de cada pregunta permite cerrarla o abrirla con teclado según [Disclosure, Keyboard Interaction](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/#keyboardinteraction). Los [botones de filtro](https://www.w3.org/WAI/ARIA/apg/patterns/button/) anuncian la selección con aria-pressed.

En la [prueba de detalle](tests/e2e/question-bank.spec.ts) comprobar el caso de una incorrecta y una omisión a 1344 × 756, el [reflujo](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) a 320 px y la navegación con teclado. En estudio, Anterior y Siguiente saltan las omisiones para recorrer las soluciones.

## Temario de guías

El [temario](src/components/guide-dashboard-screen.tsx) reproduce la referencia aprobada en una columna centrada de hasta 760 px. El buscador de la cabecera queda como único buscador. Las materias y los temas se despliegan en la misma lista. El lector conserva la materia y el tema en el enlace de regreso.

Comprobar [teclado, enlaces, títulos extensos y orden editorial](tests/e2e/publishing-guide.spec.ts). Las carpetas siguen las secciones de teclado y estado expandido de [Disclosure](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/). Las sangrías se reducen y el texto se ajusta a 320 px según [WCAG 1.4.10](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html).

## Creación de rutas por unidad

La [vista de unidades](src/components/learning/editor/v2/studio.tsx) abre las actividades directamente. Cada unidad nueva mantiene su vínculo interno para guardar y evaluar. En configuración se ve el orden escrito. La práctica mezcla la secuencia. Cada par, opción o etapa reúne sus campos según [Carbon Forms, Respect the user](https://carbondesignsystem.com/patterns/forms-pattern/) (6edae6a). Publicar reúne los pendientes, la acción disponible y el acceso a la prueba.

En [Lección](src/components/learning/editor/v2/study-editor.tsx) los formatos anuncian su estado según [WAI Button, About this pattern](https://www.w3.org/WAI/ARIA/apg/patterns/button/). La [biblioteca](src/components/learning/editor/v2/image-library.tsx) conserva el foco y devuelve el control al cerrar con Escape según [WAI Dialog, Keyboard Interaction](https://www.w3.org/WAI/ARIA/apg/patterns/dialog-modal/). Verificar selección, carga, guardado, orden y cambio de unidad en el editor de prueba.

### Actividades de rutas

El lateral agrupa filas continuas por unidad. El icono identifica el tipo y una línea azul señala la actividad activa. Cada encabezado permite plegar el grupo con clic, Enter o Espacio y comunica su estado mediante `aria-expanded` ([WAI, Disclosure](https://www.w3.org/WAI/ARIA/apg/patterns/disclosure/)). El nombre de la unidad se edita en el mismo lugar.

Los campos obligatorios llevan asterisco. Las explicaciones son opcionales y se escriben junto a su opción. Cada caso ocupa una fila y reúne sus preguntas por etapas. En Relaciones, las opciones sobrantes se mezclan con las demás. Las flashcards se gestionan por unidad en Publicar.
