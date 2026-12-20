# Imágenes del contenido de guías

El editor acepta una imagen JPG, PNG o WebP por operación, desde el botón de imagen, el portapapeles o arrastrando un archivo. La descripción alternativa se guarda junto con la ruta y las dimensiones en el documento. La carga no publica la guía.

## Activación

1. Preparar un volumen persistente dedicado en la API, montado en /var/lib/koraz/guide-images y escribible por el usuario cediah del contenedor. Definir GUIDE_IMAGE_DIR con esa ruta en tiempo de ejecución. En desarrollo usar una carpeta local existente fuera del repositorio. Si falta la variable, las subidas quedan deshabilitadas.
2. Aplicar 0041_guide_image_lookup.sql mediante el procedimiento de migración de la instalación. El índice acelera la comprobación de imágenes públicas. Desplegar la API antes de la web.
3. Con una cuenta de edición, subir una figura de prueba sin datos sensibles y guardar un borrador. Volver a abrirlo y verificar que el archivo persiste tras un redespliegue. Comprobar que la URL anónima devuelve 404. Confirmar con una guía pública de prueba que el lector carga la imagen y que la variante ?size=small funciona.
4. Respaldar el volumen junto con PostgreSQL, conservar una copia fuera del servidor y probar una restauración con los mismos identificadores. La copia de PostgreSQL por sí sola no contiene las imágenes.

## Límites

La API admite 8 MiB y 16 megapíxeles por imagen estática. Procesa una conversión por proceso. Reserva el mayor de 2 GiB y el 10 % del volumen. Se genera WebP orientado de hasta 2400 píxeles por lado y, si el ancho supera 800 píxeles, otra versión de 800 píxeles. No se conserva el original. Usar figuras educativas desidentificadas y guardar por separado los originales que requieran fidelidad diagnóstica.

Un archivo privado es accesible para quien lo subió con permisos de edición o para quien puede editar todo. Una imagen de una guía publicada en el catálogo se puede almacenar en caché durante 60 segundos. Eliminar la imagen del texto no borra el archivo del volumen. Revisar archivos sin referencia antes de eliminarlos para no romper borradores o versiones previas.
