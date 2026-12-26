# Koraz · Diseño de producto

Base revisada el 26 de diciembre de 2026 en 7f83c204. La web usa Next.js y los paquetes internos conservan el prefijo @cediah. Esta guía diferencia los estilos existentes de los criterios propuestos para las próximas intervenciones. No cambia la aplicación.

## Identidad actual

La referencia principal es [globals.css](apps/web/src/app/globals.css). Comprobar módulos locales, orden de cascada y valores computados. La familia declarada comienza por Inter y continúa con fuentes de sistema.

|Rol|Variables existentes|Uso|
|---|---|---|
|Marca|--wine #4d1117, --wine-deep #320509, --wine-soft #741b22, --gold #d6aa77|Identidad y énfasis|
|Superficie y texto|--paper #fff, --cream #faf8f6, --ink #1d1717, --muted #6d6461, --line #ece5e1|Jerarquía base|
|Lectura|--study-heading-1 #263448, --study-heading-2 #3c4d59, --study-heading-3 #5b4144|Títulos del documento|
|Herramientas de estudio|--study-panel-ink, --study-panel-muted, --study-panel-line, --study-panel-surface|Paneles secundarios|
|Práctica|--practice-accent, --practice-soft, --practice-line, --practice-surface|Ámbito local de cada modal. El acento cambia de #2f7480 en cuestionarios a #7a5872 en flashcards.|

El shell parte de --sidebar-width 228px y --topbar-height 86px. Revisar sus excepciones móviles y las reglas de .app-shell:has(.published-rich-guide-reader). Evitar copiar medidas al interior de los componentes.

## Criterios para cambios futuros

- **Lectura y estudio.** Dar prioridad al documento. Conservar sección, posición y actividad al abrir el índice, consultar una figura o volver de una pregunta. Probar términos médicos largos, tablas y pies de figura. Revisar el encabezado y el panel auxiliar juntos y por separado.
- **Rutas.** Mostrar objetivo, avance y siguiente actividad. Separar completar, retomar y repasar. Comprobar primera visita, progreso parcial, finalización y regreso después de recargar. Evitar dos acciones principales equivalentes.
- **Práctica.** Reutilizar .guide-quiz-options, .is-selected, .is-incorrect y .is-correct. Mantener el contexto de la pregunta y diferenciar selección de corrección. Probar opciones largas, avance y cierre. Revisar el cambio de dos columnas a una. No trasladar los acentos de práctica a todas las pantallas.
- **Editor.** Agrupar comandos de edición frecuente y separar publicación, borrado y navegación. Diferenciar borrador, guardando, guardado, error y conflicto. Probar recuperación tras fallos. Para decidir qué comandos se pueden ocultar, consultar [Fluent Toolbar](https://fluent2.microsoft.design/components/web/react/core/toolbar/usage).
- **Administración y estadísticas.** Permitir comparar filas y conservar filtros al regresar. Comprobar alcance de selección, paginación, ausencia de datos, cero y fallos. Decidir entre filtrado inmediato y por lotes con [Carbon Filtering](https://carbondesignsystem.com/patterns/filtering/). Verificar estados de suscripción con datos ficticios sin cargos reales.

## Verificación pública · 26 de diciembre de 2026

En [koraz.app](https://koraz.app/) a 1363 × 936 px se comprobó Inicio → Planes → Mensual → Anual. Cambiaron los precios y el destino de registro según el ciclo. No se efectuaron altas ni pagos. La portada y los planes usan azul sobre fondos claros. No deducir su identidad de los tokens vino de la raíz. Revisar siempre estilos locales y computados por superficie. No se probaron áreas autenticadas ni otros anchos.

## Hallazgos

|Impacto estimado|Evidencia|Próxima comprobación|
|---|---|---|
|Alto|Básico, Pro y Premium muestran los mismos cuatro beneficios con precios distintos. La comparación pública no explica qué se obtiene al subir de nivel.|Contrastar derechos y límites con la oferta vigente. Mostrar diferencias reales o aclarar la finalidad de cada importe. No inventar beneficios.|
|Alto|En [landing-screen.tsx](apps/web/src/components/landing-screen.tsx), footerGroups genera, también en la web pública, el mismo href #plataforma para Términos, Privacidad, Contacto y ayuda.|Verificar cada destino y conectar únicamente páginas existentes y aprobadas.|
|Medio|El copyright y la etiqueta de inicio del pie usan «Koras». El README usa «Koraz».|Confirmar nombre legal y comercial antes de corregir textos.|
|Medio|En globals.css conviven reglas heredadas y posteriores para asignaturas, lectura y herramientas.|Comparar estilos computados por pantalla y ancho antes de consolidar reglas. La coexistencia por sí sola no demuestra un defecto visual.|

## Control de cambios

Comenzar por una captura y el recorrido actual. Probar 360, 390, 768, 1024 y 1440 px según el cambio y ambos lados del punto de quiebre real. Usar textos extremos, carga, vacío, error, éxito y acciones repetidas. Registrar pasos, fuente y sección, adaptación local, resultado y limitaciones. Ejecutar los scripts pertinentes del proyecto con pnpm. No introducir una biblioteca visual completa para resolver un control aislado.
