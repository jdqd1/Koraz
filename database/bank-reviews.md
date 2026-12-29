# Banco de preguntas · 0048

## Publicación

Aplicar con el migrador de la API sobre 0047, tras verificar el respaldo. Programar el cambio de API y web juntos y dejar terminar los exámenes abiertos. El cambio de tabla y los índices toman bloqueos durante la transacción. La vista actualizable bank_questions conserva el acceso anterior a preguntas independientes durante el cambio. Evitar ediciones con clientes antiguos.

Cada copia guarda la guía y el ID original. A falta de ID se usa la huella del JSON, por lo que cambiar ese contenido sin ID puede crear una pregunta nueva. La publicación inicial puede completar una copia de borrador sin editar. Las ediciones posteriores del banco y su archivo se conservan. Las restricciones de catálogo y suscripción siguen la guía mientras exista. Después de borrarla se conserva el último acceso. Archivar mantiene la procedencia e impide reimportaciones. La versión de una pregunta cambia al editar el contenido, imagen o clasificación. Si cambia durante el examen, se rechaza la entrega para evitar calificar otra versión.

Los exámenes guardan claves ordenadas y opciones, con null para omisiones. La primera entrega que usa una versión guarda su contenido una vez. Solo el titular puede consultar su revisión. Las filas anteriores conservan sus totales y los resultados disponibles se usan en filtros de práctica. No se infieren las opciones ni se incorporan estos datos incompletos a la comparación.

## Cálculo y verificación

El porcentaje personal divide aciertos por preguntas asignadas, incluidas las omitidas. El tiempo es el transcurrido entre inicio y entrega en el servidor. Cada versión recibe un voto por estudiante, la primera respuesta no omitida confirmada en modo examen. Cada conjunto idéntico de versiones, sin importar el orden, recibe la primera nota de cada estudiante. Estudio no vota. Se resta el voto propio y solo se muestra el promedio redondeado si quedan al menos diez participantes.

El cierre, las respuestas y los votos se confirman juntos. El índice único evita votos repetidos y el disparador de altas y bajas mantiene bank_totals. La consulta siguiente debe devolver cero filas. Ejecutarla con una cuenta de mantenimiento, fuera del recorrido web.

```sql
with expected as (
  select key, count(*) as n, sum(score) as points from public.bank_votes group by key
)
select key from expected full join public.bank_totals t using (key)
where coalesce(n,0) <> coalesce(participants,0)
   or coalesce(expected.points,0) <> coalesce(t.points,0);
```

Solo si hay discrepancias y tras verificar los votos y el respaldo, reconstruir los contadores durante mantenimiento.

```sql
begin;
lock table public.bank_votes in share mode;
delete from public.bank_totals;
insert into public.bank_totals(key,participants,points)
select key,count(*),sum(score) from public.bank_votes group by key;
commit;
```
