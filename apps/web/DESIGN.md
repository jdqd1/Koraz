# Inicio y navegación de Koraz

## Estudio

En [Inicio](src/components/dashboard-screen.tsx), el estudiante puede retomar la última guía en un clic. Si no hay lectura, el mismo espacio permite explorar las guías. La materia se muestra junto a la acción y cada fila de la lista conserva título y materia.

[Mis rutas](src/components/learning/learning-dashboard-routes.tsx) conserva los destinos, actividades y progreso del servidor. El acceso al repaso distingue una cuenta de cero de un dato no disponible. Las secciones de aprendizaje dependen de la función habilitada para la sesión.

## Mis rutas

La [entrada de aprendizaje](src/components/learning/map/learning-map-workspace.tsx) abre el catálogo. Se prioriza una sesión pendiente de retomar y después la primera ruta con acción disponible en el orden que devuelve el servicio. El acceso destacado lleva a la ruta y a la unidad cuando se conoce. En los niveles clásicos abre el contenido en curso. Repasos permanece en la cabecera. Se conserva el mapa como vista opcional.

El 27 de diciembre de 2026 se aplicó el criterio de [Carbon, Accordion, When not to use](https://carbondesignsystem.com/components/accordion/usage/) (revisión 8d9c1b6). Las opciones del nivel están visibles sin desplegar grupos. La lista usa una columna hasta que dispone de 700 px para dos. Con más de cuatro elementos se puede buscar por título dentro del nivel. Verificar en [Playwright](tests/e2e/learning-map-navigation.spec.ts) las búsquedas sin tildes, el regreso al filtro, el acceso directo a una ruta agrupada y los datos de progreso ausentes.

## Mapa opcional de aprendizaje guiado

El [mapa](src/components/learning/map/learning-map-workspace.tsx) muestra un nivel por vez. Cada rama lleva a un tema, una ruta o una unidad. La tarjeta abre el contenido y el botón de opciones permite consultar información o cambiar el color. Si solo se conoce la cantidad de rutas, se muestra esa cantidad. Una barra vacía se reserva para un avance confirmado del 0 %. Las actividades completadas y los objetivos por reforzar pueden coexistir.

El 27 de diciembre de 2026 se conservó la jerarquía de [Carbon, Tree view, Overview](https://carbondesignsystem.com/components/tree-view/usage/) (revisión 8607310) con la navegación por niveles de Koraz. Por debajo de 640 px de ancho disponible, el origen se compacta y deja el nombre del nivel en la cabecera. La barra de zoom tiene espacio propio para mantener [visible el foco](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html) y los controles principales miden al menos [44 × 44 px](https://www.w3.org/WAI/WCAG22/Understanding/target-size-enhanced.html) al 100 %.

En la [prueba del mapa](tests/e2e/learning-map-navigation.spec.ts), revisar una ruta sin porcentaje, el desplazamiento táctil, la vuelta al mismo encuadre, la navegación por teclado, el detalle de objetivos y el acceso al último de 200 nodos. Comprobar también títulos largos y la vista de lista.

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

El selector identifica la vista y cada unidad es un encabezado de segundo nivel. Añadir ocupa un pie independiente de la lista. El [selector de actividades](src/components/learning/editor/v2/activity-picker.tsx) muestra una frase sobre cuándo elegir cada actividad encima del ejemplo, también en móvil. Se mantiene una sola tarea en el diálogo según [Carbon, Modal, Overview](https://carbondesignsystem.com/components/modal/usage/), consultado el 27 de diciembre de 2026. Reiniciar se conserva en la vista previa del editor. Se aplicaron los apartados Sizing y Danger modal de [Carbon](https://carbondesignsystem.com/components/modal/usage/) (f741d29). Las ocho actividades principales agrupan las variantes en el selector de modalidad. En práctica y repaso se compara la respuesta escrita con la referencia antes de valorarla. Comprobar los ejemplos de cada modalidad sin desplazar la vista inicial, el acceso a la papelera con teclado y tacto, la confirmación del contenido afectado y la protección de vínculos externos.

Las unidades se distinguen por el fondo y el peso del título. Solo las actividades llevan iconos de color. Los elementos de cada grupo llevan sangría e icono. Hay un solo nivel de anidación, por lo que se usan listas de botones siguiendo el criterio de [Carbon sobre vistas de árbol](https://carbondesignsystem.com/components/tree-view/usage/). Los paneles desplegados alternan blanco y gris azulado según el [modelo de capas de Carbon](https://carbondesignsystem.com/elements/color/overview/).

Se aplicaron los criterios de visibilidad de [Carbon, Accordion, Overview](https://carbondesignsystem.com/components/accordion/usage/) y la agrupación de comandos de [Fluent, Toolbar](https://github.com/microsoft/fluentui/blob/55f124b509338a3000a68f6a57176282e0a96f98/packages/react-components/react-toolbar/stories/src/Toolbar/ToolbarDescription.md). Se mantienen visibles el título de la actividad, la solución y los errores. Las opciones secundarias se agrupan por función y la validación puede abrirlas. Se conservan los colores, la tipografía y los iconos de Koraz.

El título se edita en la cabecera. Detalles reúne catálogo, descripción, disciplina y fuentes. El estado de cada objetivo se conserva mientras se edita la ruta. La acción principal de Añadir actividad repite el último tipo elegido, empezando por Elección única. La flecha permite escoger otro tipo según el patrón [Combo button de Carbon](https://carbondesignsystem.com/components/menu-buttons/usage/#combo-button), revisión local bc22bcd, consultada el 27 de diciembre de 2026.

En [Evaluación y repaso](src/components/learning/editor/v2/assessment-editor.tsx), la navegación agrupa los controles por momento de la ruta y separa el plan de repaso. Se adaptó [Side Navigation de Ant Design](https://ant.design/docs/spec/navigation/), revisión local cb7d537, a la selección de una evaluación a la vez. En escritorio el panel de objetivos muestra cuántas preguntas incluye cada uno y permite crear una directamente. Hasta 1000 px, los objetivos van después del banco con acceso directo desde la cabecera.

El 27 de diciembre de 2026 se reutilizó la vista de estudiante de Actividades. Se aplicó la sección Overview de Carbon sobre [selección única](https://carbondesignsystem.com/components/radio-button/usage/) (e2dccff) para marcar la respuesta junto al texto y [selección múltiple](https://carbondesignsystem.com/components/checkbox/usage/) (adadd76) para los objetivos y las preguntas incluidas. En la prueba del editor, cambiar la respuesta correcta y volver a la anterior, probar la pregunta, regresar a la fila y cancelar la retirada de un objetivo con preguntas vinculadas.

En la [prueba del editor](tests/e2e/route-editor-v2-usability.spec.ts), comprobar la salida con cambios, el foco al volver, la conservación de vínculos y la amplitud de la vista previa a 1440 px, el tamaño de los iconos y la apertura del panel correcto al localizar errores. Revisar también títulos largos, contadores de dos cifras, cambio de unidad, teclado, repetición del tipo de actividad y edición independiente de los controles y del plan de repaso.

## Navegación y lectura

El 27 de diciembre de 2026 se adoptó la interacción de [acordeón de Fluent](https://github.com/microsoft/fluentui/blob/master/packages/react-components/react-accordion/stories/src/Accordion/AccordionDescription.md) para los grupos laterales. En Koraz se permite un solo grupo abierto. Comprobar que al colapsar el panel los iconos conservan su posición horizontal durante toda la transición.

En el [lector](src/components/content-detail-screen.tsx), la cabecera incluye búsqueda e Inicio. Al bajar desaparece y al subir vuelve. El foco en la cabecera la mantiene visible. El control de la barra lateral permanece en la propia barra. Probar ambas direcciones en [escritorio y móvil](tests/e2e/publishing-guide.spec.ts).

## Administración de rutas

El 27 de diciembre de 2026 se agruparon búsqueda, estado y orden en el [listado](src/components/learning/editor/learning-paths-editor-index.tsx), siguiendo la sección Toolbar de [Carbon Data table](https://carbondesignsystem.com/components/data-table/usage/) (024d1f2). La creación y la importación comparten cabecera. Hasta 700 px de ancho disponible, el estado y la fecha pasan debajo del nombre.

Mientras Next.js prepara la navegación, la fila conserva su altura y muestra el aviso de [carga en línea](https://carbondesignsystem.com/components/inline-loading/usage/) (Overview, 1b0ddf2). Con movimiento reducido se conserva el texto sin giro. La [prueba del índice](tests/e2e/route-editor.spec.ts) mantiene pendiente la navegación con teclado y comprueba el aviso y la altura en móvil y escritorio.
