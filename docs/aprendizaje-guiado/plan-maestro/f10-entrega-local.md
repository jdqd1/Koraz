# F10 · Entrega del piloto de Koraz

26 de noviembre de 2026 · America/Caracas

## Versiones

| Referencia | Versión |
| --- | --- |
| Candidato ensayado en local `codex/koraz-f10-piloto` | `45323ed08195ea18b6bd6d798c43f33e3d308947` · compilación `Yfz-k5OVkj6uQsAroA766` |
| Web servida por `koraz.app` al iniciar la verificación | `88d8e5884abc67106621c38f2dda7e91baf05571` · Vercel `dpl_6DwuKgFQ4m3Nui5c4aqkFZR4yNVx` |
| Web de la primera liberación F10 | `45323ed08195ea18b6bd6d798c43f33e3d308947` · Vercel `dpl_69pfYJSGQRkyZyqjnrh9d9VzGtUD` |
| API de la primera liberación F10 | `45323ed08195ea18b6bd6d798c43f33e3d308947` · Render `dep-dc4d32e0tbcc73d010ng` |
| Web activa en `koraz.app` | `b1c81d00a8e0d40526e559f21709ce6469f1e8ed` · Vercel `dpl_7xqGVV4YWvWbLs7S84okMhLZUfrY` |
| API activa | `b1c81d00a8e0d40526e559f21709ce6469f1e8ed` · Render `dep-dc4dorm0tbcc73d0ldtg` |

La página de acceso respondió HTTP 200 y `/api/system-health` devolvió `ok` para `cediah-api`. Vercel confirmó que `koraz.app` estaba asignado al despliegue de `88d8e58`. [Proyecto en Vercel](https://vercel.com/jdqd1s-projects/cediah) · [Estado público de la API](https://koraz.app/api/system-health).

La entrega incorpora la recuperación de sesión durante una demora de la API, el regreso al mapa con las unidades visibles y el detalle común de V1 y V2. El renderizado compacto acerca al alumno a la unidad activa. Entre la versión anterior y `45323ed` coinciden el código de ejecución de la API, los contratos, las migraciones y las dependencias fijadas.

## Producción · T59 y T60

Por indicación del usuario, `main` avanzó directamente a `45323ed`. Vercel asignó el dominio a la web compilada a las 20:37 de Caracas. GitHub Actions aprobó el mismo SHA a las 20:40. Render puso la API en estado `live` a las 20:42, tras aprobarse CI. La consulta pública a `/api/system-health` confirmó HTTP 200 y `ok` después de la publicación de ambos servicios. [Despliegue web](https://vercel.com/jdqd1s-projects/cediah/69pfYJSGQRkyZyqjnrh9d9VzGtUD) · [Ejecución de CI](https://github.com/jdqd1/Koraz/actions/runs/45917454774).

Una cuenta sintética de alumno usó materiales publicados en dos sesiones de Chromium. En ambos perfiles se recargó la ruta, se comprobó el avance y se volvió a abrir el resultado guardado.

| Perfil | Comprobación | Estado confirmado |
| --- | --- | --- |
| Escritorio · 1440 × 900 | Peritoneo V1, versión 5. Guía completada y tres respuestas correctas en el cuestionario, con el mismo intento al consultar el resultado. | 2 de 6 actividades esenciales. El cuestionario otorgó 15 XP y el saldo pasó de 10 a 25 XP. |
| Móvil emulado · 390 × 844 | Abdomen, motor V2. Lectura finalizada, con su respuesta confirmada visible al reabrir la sesión. | 1 de 34 actividades. El saldo era 10 XP antes y después de la lectura. |

Una comprobación posterior a la activación de Render confirmó las tres respuestas de Peritoneo, el avance de Abdomen y el saldo de 25 XP. Vercel conserva `88d8e58` en estado `READY` como destino del ensayo de reversión. [Evidencia de producción](../../../output/implementacion-aprendizaje-2026-11-04/f10-produccion-26.json).

### Recuperación tras un arranque en frío natural · H31

A las 21:01 de Caracas, Render registró el arranque de la instancia hibernada. En escritorio, Koraz recuperó automáticamente en 48 segundos la URL de Abdomen con la misma actividad y la pestaña Recursos. En móvil emulado, la sesión seguía activa y la consulta de la ruta dejó visible «No pudimos abrir esta ruta». La acción «Reintentar» recuperó la ruta, su actividad y la pestaña. La recarga manual retiró el fragmento de la URL. En la API coincidieron las respuestas confirmadas, el avance de 1 de 34 actividades y los 25 XP antes y después. [Registro de la prueba](../../../output/implementacion-aprendizaje-2026-11-04/f10-produccion-26.json).

### Ajuste del reintento de la ruta

El mismo reintento automático que usa el área autenticada cubre ahora una indisponibilidad de la consulta de la ruta. La prueba de regresión devolvió HTTP 503 en esa consulta con la identidad ya disponible. La compilación `r8k7QHK5xa7Jw_rZAvmlT` pasó los cuatro recorridos de recuperación de ruta e identidad. En escritorio y móvil emulado restauró la pestaña Recursos y la URL completa, incluido el fragmento de la actividad.

El commit de GitHub `b1c81d0` tiene el mismo árbol Git que el commit probado `2b56f5c`. GitHub Actions aprobó `b1c81d0`. Vercel puso la web en servicio a las 21:24 de Caracas y Render activó la API del mismo SHA a las 21:30. Después, ambas sesiones de prueba abrieron la URL completa y conservaron las tres respuestas de Peritoneo, la lectura de Abdomen, el avance y los 25 XP. El estado público respondió HTTP 200 con `ok`. Se cerraron las dos sesiones de la cuenta de prueba. La observación de otro arranque en frío en producción queda en el seguimiento del piloto. [CI del ajuste](https://github.com/jdqd1/Koraz/actions/runs/45922201008) · [Despliegue web](https://vercel.com/jdqd1s-projects/cediah/7xqGVV4YWvWbLs7S84okMhLZUfrY) · [Evidencia](../../../output/implementacion-aprendizaje-2026-11-04/f10-produccion-26.json).

## Verificación local del candidato · T59

Compilación de contratos, API y web con Node 24.22.2 y pnpm 11.25.0. Los recorridos usaron la compilación `Yfz-k5OVkj6uQsAroA766`, PostgreSQL desechable y datos sintéticos.

La revisión final `45323ed` adapta el auxiliar T042 a ES2022. La comparación con `1a1c1ea` confirmó que ambos SHA contienen los mismos insumos de compilación. La recuperación con Better Auth, la comprobación de la sesión vencida y el ensayo de reversión volvieron a pasar con el auxiliar corregido.

| Comprobación | Resultado |
| --- | --- |
| Compilación, lint y tipos | Aprobados en los paquetes aplicables. |
| Pruebas de API | 630 casos únicos aprobados entre la ejecución general y las repeticiones. La ejecución general dejó 88 casos omitidos. |
| Pruebas web | 622 aprobadas |
| Integración con PostgreSQL | 18 aprobadas en la repetición y una comprobación adicional de sesión firmada y vencimiento con el auxiliar final. |
| Estudio y navegación V1/V2 | 14 recorridos aprobados en escritorio y móvil emulado. Incluyeron la navegación por el mapa, el video autorizado y los ocho formatos de V2. |
| Edición, publicación y retención | Cuatro recorridos aprobados en escritorio y móvil emulado. El alumno estudió el borrador que había publicado el editor, completó el diagnóstico y recibió el repaso diferido de la misma versión. |
| H31 con Better Auth | Dos recorridos aprobados. Tras dos tiempos de espera, Koraz recuperó la misma actividad, la pestaña Recursos y el avance guardado. Una prueba HTTP adicional confirmó el rechazo de una sesión vencida. |

La ejecución general de API aprobó 618 casos. Se repitieron los dos archivos con fallos y, en una ejecución enfocada, las dos variantes de diagnóstico que seguían pendientes. Se ampliaron los límites del ejecutor de pruebas por los tiempos observados de la máquina local. Se detuvo el PostgreSQL desechable y se verificó que quedaron libres los puertos de los servidores de prueba. Los reportes y salidas de la ejecución están en `.map-test-results/f10-2026-11-26/`.

## Ensayo local de reversión · T60

Se compiló `88d8e58` como `4efkIMp0_ZixGYS4xHZHp` y se sirvió en el mismo origen local que el candidato. Dos alumnos sintéticos iniciaron sesión con Better Auth y completaron dos actividades con esa versión. Tras pasar al candidato, cada uno volvió a iniciar sesión con su matrícula existente, respondió correctamente otra actividad y recibió 5 XP.

Al restaurar `4efkIMp0_ZixGYS4xHZHp`, las dos sesiones abiertas pudieron recargar el resultado, consultar la respuesta confirmada y ver el saldo de 5 XP. La API devolvió el mismo estado, incluidas las tres actividades completadas por matrícula. Coincidió la huella de las nueve tablas consultadas en PostgreSQL 17.11 antes y después de la reversión. Los perfiles fueron Chromium de escritorio a 1440 × 900 y móvil emulado a 390 × 844. [Resultado reproducible](../../../output/implementacion-aprendizaje-2026-11-04/f10-reversion-26.json).

## Verificación previa a la publicación · 26 de noviembre de 2026

Antes de la publicación, GitHub servía `main` en `88d8e58`, padre de `45323ed`. El candidato estaba en la rama local `codex/koraz-f10-piloto`. La comparación confirmó que coincidían el código de ejecución de la API, los contratos, las migraciones y el archivo de dependencias fijadas. `pnpm audit --audit-level high` pasó sobre el mismo archivo de dependencias, con cero avisos altos o críticos. El script de reversión coincidió con la huella registrada en el ensayo T60.

Vercel confirmó que `koraz.app` sirve `88d8e58` desde `dpl_6DwuKgFQ4m3Nui5c4aqkFZR4yNVx`, el mismo despliegue previsto para la reversión. Render tiene `88d8e58` activo en `dep-dc15a0nb9u1s73fu9eu0`. La API está configurada para redesplegar `main` al aprobarse sus comprobaciones de GitHub.

La primera consulta pública a `/api/system-health` devolvió `unavailable`. Render registró el arranque de la instancia hibernada a las 20:22:22 de Caracas. Alrededor de las 20:22:30, el intermediario web y `/health` de la API respondieron HTTP 200 con estado `ok`. A las 20:23, `/acceder` devolvió HTTP 200 con el formulario y la respuesta de `/aprendizaje` incluyó la redirección de Next.js al acceso en una visita sin sesión. El recorrido autenticado de H31 en producción queda pendiente para el candidato publicado.

## Comprobación al publicar

1. Obtener autorización para la publicación y asociar las comprobaciones de CI al SHA candidato. Guardar los identificadores de los despliegues activos de web y API en el momento de la entrega.
2. Confirmar en Vercel que el dominio sirve el candidato y comprobar el estado público de la API. Si la integración de Git vuelve a desplegar la API de Render, confirmar también su estado `live`.
3. Con una cuenta de prueba autorizada, iniciar sesión, abrir una actividad, confirmar el resultado, volver a la ruta y recargar. Repetir en móvil y escritorio. Registrar si el avance y el saldo coinciden con la confirmación original. Usar materiales ya publicados para ese recorrido.
4. Comprobar H31 cuando se observe un arranque frío natural. Mantener la sesión y el enlace a la actividad durante la espera y verificar que el regreso conserva el contexto y el avance. Registrar las horas y la referencia de la solicitud.
5. Durante el piloto, revisar errores de acceso, respuesta y finalización y medir LCP, INP y CLS cuando haya sesiones reales suficientes.

## Reversión de la web

Si la versión activa bloquea el acceso, el estudio o la recuperación de una respuesta confirmada, la persona con acceso de operación puede usar **Instant Rollback** en el proyecto `cediah` de Vercel. El destino inmediato desde `b1c81d0` es `45323ed`, despliegue `dpl_69pfYJSGQRkyZyqjnrh9d9VzGtUD`, verificado en estado `READY`. El ensayo T60 de la primera liberación usó `88d8e58`, despliegue `dpl_6DwuKgFQ4m3Nui5c4aqkFZR4yNVx`. Confirmar en Vercel el destino, el origen de la API y la asignación del dominio antes de aplicar la reversión. [Procedimiento de Vercel](https://vercel.com/docs/instant-rollback).

Conservar la API y PostgreSQL que sirven a la aplicación. Después de la reasignación, verificar el SHA servido, el acceso y la reapertura de una actividad guardada, incluida la lectura del saldo de XP y el progreso. Vercel suspende la asignación automática de dominios al aplicar Instant Rollback. La promoción posterior de una versión corregida recupera esa asignación. [Comportamiento de la asignación](https://vercel.com/docs/instant-rollback#undo-a-rollback).

Para reproducir localmente, compilar las dos versiones con Node 24 y usar PostgreSQL desechable en `127.0.0.1:55435`. Mantener los puertos `31043` y `41043` disponibles para el navegador y la API del ensayo. El script verifica el identificador de cada compilación servida, crea matrículas con la web anterior y compara las respuestas, los XP y el avance después de restaurarla. [Ensayo automatizado](../../../work/test/f10/rollback.mts).

```powershell
$env:NODE_ENV = 'test'
$env:KORAZ_TEST_DATABASE = 'true'
$env:KORAZ_GUIDED_V2_TEST_SERVER = 'true'
$env:KORAZ_GUIDED_V2_TEST_DATABASE_URL = 'postgresql://koraz_test@127.0.0.1:55435/koraz_guided_v2_control_test'
pnpm --filter @cediah/api exec tsx ../../work/test/f10/rollback.mts '<apps/web anterior compilada>' '<archivo de evidencia.json>'
```
