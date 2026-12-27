# Inicio y navegación de Koraz

## Estudio

En [Inicio](src/components/dashboard-screen.tsx), el estudiante puede retomar la última guía en un clic. Si no hay lectura, el mismo espacio permite explorar las guías. La materia se muestra junto a la acción y cada fila de la lista conserva título y materia.

[Mis rutas](src/components/learning/learning-dashboard-routes.tsx) conserva los destinos, actividades y progreso del servidor. El acceso al repaso distingue una cuenta de cero de un dato no disponible. Las secciones de aprendizaje dependen de la función habilitada para la sesión.

## Presentación

[El módulo de Inicio](src/components/study-home.module.css) limita la lectura a 1320 px, usa Plus Jakarta Sans y reserva el fondo azul intenso para la lectura en curso. Los iconos de Phosphor acompañan al texto. [La navegación](src/app/navigation.css) comparte superficies blancas y una selección azul. El panel lateral mantiene su preferencia guardada. En la cabecera, Escape cierra el menú y devuelve el foco a su botón.

## Decisiones y pruebas del 26 de diciembre de 2026

- La captura inicial mostraba un espacio vacío entre rutas y repaso. Se agruparon en una columna independiente y se mantuvo un enlace directo para explorar rutas. Se aplicó la orientación de [Carbon sobre estados vacíos](https://carbondesignsystem.com/patterns/empty-states-pattern/) en su sección Overview, revisión local bbc2e9d.
- Se mantuvieron los destinos y los grupos de navegación para evitar pasos adicionales, siguiendo los principios de [Ant Design sobre navegación](https://ant.design/docs/spec/navigation/), revisión local cb7d537. Se conservaron las convenciones de Koraz para el lector y la barra inferior móvil.
- En escritorio se muestran dos columnas bajo la lectura. Hasta 960 px, las rutas y el repaso preceden a las guías recientes. Hasta 680 px se apilan. Al probar cambios, revisar 360, 390, 768, 1024 y 1440 px, ambos estados de la barra lateral, títulos largos, progreso desplegable, errores y aprendizaje desactivado.

## Navegación inferior móvil

Hasta 960 px, la barra inferior y la cabecera flotan sobre el contenido. Ambas usan un degradado translúcido con desenfoque y un fondo sólido si el usuario prefiere reducir la transparencia. La barra inferior respeta el área segura. Inicio, Guías y Materiales conservan su orden. Rutas aparece cuando la sesión habilita el aprendizaje guiado. Se adaptó la recomendación de [Android sobre destinos estables](https://developer.android.com/develop/ui/compose/components/navigation-bar) a la navegación web existente. Materiales es un botón desplegable y no sustituye a la página actual.

La selección visual pasa al botón al abrir Materiales. Escape cierra el panel y devuelve el foco al botón. El lector conserva su barra propia. Probar el menú con teclado y tacto en 320, 360, 390, 768 y 960 px, además del cambio a escritorio en 961 px.
La cápsula compartida se desplaza en 340 ms al cambiar la selección. Toma el ancho de la primera columna para adaptarse a tres o cuatro destinos. Con movimiento reducido, el cambio es inmediato.

## Editor de rutas V2

El [editor](src/components/learning/editor/v2/editor-shell.tsx) comparte con el de guías el [modo de pantalla completa](src/app/guide-workspace.css). La barra mantiene la flecha para volver a Rutas, las cuatro secciones y el estado del borrador. En Contenido se editan los objetivos de la unidad activa y sus requisitos. Los comandos de fila aparecen con puntero o foco y se agrupan en pantallas estrechas. Actividades mantiene la selección y permite probar cada actividad sin el panel de configuración.

Contenido y Actividades usan el [mismo navegador](src/components/learning/editor/v2/unit-navigator.tsx). Las unidades se distinguen por el fondo y el peso del título. Ambas pestañas comparten qué unidades están desplegadas. Solo las actividades llevan iconos de color. Los elementos de cada grupo llevan sangría e icono. Hay un solo nivel de anidación, por lo que se usan listas de botones siguiendo el criterio de [Carbon sobre vistas de árbol](https://carbondesignsystem.com/components/tree-view/usage/). Los paneles desplegados alternan blanco y gris azulado según el [modelo de capas de Carbon](https://carbondesignsystem.com/elements/color/overview/).

Se aplicaron los criterios de visibilidad de [Carbon, Accordion, Overview](https://carbondesignsystem.com/components/accordion/usage/) y la agrupación de comandos de [Fluent, Toolbar](https://github.com/microsoft/fluentui/blob/55f124b509338a3000a68f6a57176282e0a96f98/packages/react-components/react-toolbar/stories/src/Toolbar/ToolbarDescription.md). Se mantienen visibles la consigna, la solución y los errores. Las opciones secundarias se agrupan por función y la validación puede abrirlas. Se conservan los colores, la tipografía y los iconos de Koraz.

En la [prueba del editor](tests/e2e/route-editor-v2-usability.spec.ts), comprobar la salida con cambios, el foco al volver, la conservación de vínculos y la amplitud de la vista previa a 1440 px. Revisar también contenido largo, varias unidades, interacción táctil y teclado.
