# Imágenes del contenido de guías

El editor acepta una imagen JPG, PNG o WebP por operación, desde el botón de imagen, el portapapeles o arrastrando un archivo. La descripción alternativa se guarda junto con la ruta y las dimensiones en el documento. La carga no publica la guía.

## Activación

1. Preparar un volumen persistente dedicado en la API, montado en /var/lib/koraz/guide-images y escribible por el usuario cediah del contenedor. Definir GUIDE_IMAGE_DIR con esa ruta en tiempo de ejecución. En desarrollo usar una carpeta local existente fuera del repositorio. Si falta la variable, las subidas quedan deshabilitadas.
2. Aplicar 0041_guide_image_lookup.sql mediante el procedimiento de migración de la instalación. El índice acelera la comprobación de imágenes públicas. Desplegar la API antes de la web.
3. Con una cuenta de edición, subir una figura de prueba sin datos sensibles y guardar un borrador. Volver a abrirlo y verificar que el archivo persiste tras un redespliegue. Comprobar que la URL anónima devuelve 404. Confirmar con una guía pública de prueba que el lector carga la imagen y que la variante ?size=small funciona.
4. Respaldar el volumen junto con PostgreSQL, conservar una copia fuera del servidor y probar una restauración con los mismos identificadores. La copia de PostgreSQL por sí sola no contiene las imágenes.

## Límites

La API admite 8 MiB y 16 megapíxeles por imagen estática. Procesa una conversión por proceso. Reserva el mayor de 2 GiB y el 10 % del volumen. Se genera WebP orientado de hasta 2400 píxeles por lado y, si el ancho supera 800 píxeles, otra versión de 800 píxeles. No se conserva el original. Usar figuras educativas desidentificadas y guardar por separado los originales que requieran fidelidad diagnóstica.

Un archivo privado es accesible para quien lo subió con permisos de edición o para quien puede editar todo. Una imagen de una guía publicada en el catálogo se puede almacenar en caché durante 60 segundos. Supr, Retroceso y el botón de eliminar quitan la figura del documento. Guardar la guía confirma el cambio. Deshacer permite recuperarla antes de guardar.

## Compresión y borrado

La API convierte PNG, JPG y WebP a WebP con calidad 86. Para PNG también compara la codificación sin pérdida y la prefiere si ocupa como máximo un 10 % más. Genera una variante de 800 px con calidad 82 solo cuando ahorra espacio.

Al guardar la guía o eliminarla, la API borra los archivos de las imágenes retiradas que hayan quedado sin uso, incluidas las variantes y las composiciones. Conserva las imágenes compartidas y las bases que todavía se usan. Si se sube y se retira una imagen antes del primer guardado, el editor solicita su borrado al guardar o salir del editor. Cerrar la pestaña de forma abrupta puede dejar la subida en el volumen. No hay tareas periódicas.

## Figuras y referencias

El número se asigna al insertar. En el título basta escribir el nombre de la estructura. El lector añade «Figura 1» y muestra debajo el pie opcional. El texto alternativo sigue siendo independiente. En una guía antigua, las figuras sin número reciben uno al abrir el documento y se conserva en la siguiente modificación guardada. Mover una figura conserva su número y duplicarla asigna otro.

Escribir «figura 1» en el cuerpo de un párrafo activa el enlace en la vista previa y en el lector si existe la figura. Mantener la expresión en un mismo tramo de formato. Los enlaces existentes, el código en línea y las referencias bibliográficas se respetan. Al quitar una imagen conviene revisar sus menciones.

Arrastrar al borde lateral de otra foto para agruparlas o soltar encima o debajo para mover. También se puede seleccionar la imagen y usar Agrupar, Separar y las flechas. El lector reúne únicamente las imágenes contiguas con el mismo identificador de carrusel. La vista ampliada conserva la navegación por gestos y teclado.

## Edición y almacenamiento

Editar abre Fabric.js bajo demanda para imágenes alojadas por Koraz. Texto permite modificar el título, el pie y la descripción. La base es la versión WebP completa de la primera subida. El editor guarda una versión nueva al aplicar cambios y la guía se guarda por separado. Los pasos de deshacer y rehacer permanecen en el navegador. Una composición tiene hasta 300 objetos y se almacena en composition.json con una referencia a la base. Solo quien subió el archivo con permisos de edición o quien tiene edición global puede recuperar la composición. El lector recibe el WebP final.

En Publicar contenido, Almacenamiento de imágenes requiere poder subir y editar todo. El inventario suma los tamaños de archivos en carpetas de imagen válidas, incluye metadatos y composiciones, y compara por SHA-256 las versiones completas. Clasifica como copias las coincidencias adicionales. Las referencias incluyen guías actuales de todos los estados y las bases de composiciones. Un archivo sin referencia actual puede pertenecer a una versión anterior o a cambios pendientes. El panel es de solo lectura.

Para publicar esta versión, desplegar primero la API con los contratos actualizados y después la web. No requiere migración de tablas. Conservar el volumen completo y verificar la restauración de las composiciones junto a sus imágenes base.
