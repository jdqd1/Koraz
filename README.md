# Koraz

Plataforma de educación médica con rutas guiadas, actividades, repasos y edición de contenido. Los paquetes conservan el prefijo interno `@cediah`.

- [Web](apps/web) usa Next.js y mantiene la sesión en cookies. Reenvía las operaciones protegidas a la API.
- [API](apps/api) usa Fastify, Better Auth, Kysely y PostgreSQL. Controla permisos, progreso, intentos, dominio y XP.
- [Contratos](packages/contracts) comparte esquemas Zod entre clientes y servidor. La compilación también genera el esquema de rutas.
- [Migraciones](database/migrations) contiene el historial activo. `supabase/migrations` es histórico y no se aplica en instalaciones nuevas.

## Desarrollo local

Usa Node.js 24.x, pnpm 11.9.0 y una base PostgreSQL vacía y exclusiva para desarrollo. CI usa PostgreSQL 17.

1. Revisa los ejemplos de [API](apps/api/.env.example) y [web](apps/web/.env.example). Carga las variables de API en el proceso. La web admite `apps/web/.env.local`.
2. Configura `DATABASE_URL` local, `BETTER_AUTH_URL=http://localhost:3000`, `WEB_ORIGINS=http://localhost:3000` y un `BETTER_AUTH_SECRET` aleatorio de al menos 32 caracteres. En la web, usa `API_BASE_URL=http://127.0.0.1:4000` y `NEXT_PUBLIC_SITE_URL=http://localhost:3000`.
3. Ejecuta `pnpm install --frozen-lockfile` y `pnpm dev`. También puedes usar `pnpm dev:web` y `pnpm dev:api` por separado.
4. Abre [Koraz](http://localhost:3000) y comprueba la [salud de la API](http://localhost:4000/health).

La API aplica migraciones al arrancar salvo que `DATABASE_MIGRATIONS_ENABLED=false`. Comprueba el destino antes de arrancar o usar `pnpm db:migrate`. No edites migraciones aplicadas. Sus checksums quedan en `public.cediah_schema_migrations`.

## Autenticación

Better Auth administra registro, inicio y cierre de sesión, recuperación de contraseña y sesiones persistidas en PostgreSQL. Las cookies son HTTP-only, SameSite=Lax y Secure en producción. La API valida la sesión en cada operación protegida; la web no consulta PostgreSQL directamente.

Para pruebas locales puede mantenerse AUTH_REQUIRE_EMAIL_VERIFICATION=false. Para exigir verificación de correo o habilitar recuperación de contraseña, configura SMTP_HOST y SMTP_FROM; SMTP_USER y SMTP_PASSWORD son opcionales pero deben definirse juntos. TURNSTILE_SECRET_KEY en la API y NEXT_PUBLIC_TURNSTILE_SITE_KEY en la web habilitan Cloudflare Turnstile.

Las cuentas históricas de Supabase Auth no se migran automáticamente. En particular, sus contraseñas y sesiones no son compatibles con Better Auth. Las cuentas que ya existían en Better Auth sí se trasladaron, junto con sus hashes, sesiones y roles, durante el corte de PostgreSQL de Render a Supabase del 29 de agosto de 2026. La recuperación por correo solo funciona después de configurar SMTP.

### Bootstrap del primer administrador

Registra primero la cuenta mediante la aplicación. Después ejecuta el siguiente bloque en la base de datos PostgreSQL, cambiando el correo:

~~~sql
do $$
declare
  admin_id uuid;
begin
  select id into admin_id
  from public.auth_users
  where lower(email) = lower('admin@universidad.edu')
  limit 1;

  if admin_id is null then
    raise exception 'Primero registra la cuenta en Koraz';
  end if;

  insert into public.user_roles (user_id, role, assigned_by)
  values (admin_id, 'administrator', admin_id)
  on conflict (user_id, role) do nothing;
end;
$$;
~~~

Después inicia sesión y abre /panel/administracion/roles. La API vuelve a comprobar el rol en cada petición, audita las mutaciones y la base de datos impide eliminar al último administrador.

## Verificación

Desde la raíz, tras instalar dependencias, sigue el orden de [CI](.github/workflows/ci.yml).

```sh
pnpm --filter @cediah/contracts build
pnpm lint
pnpm typecheck
pnpm test
pnpm build
node work/test/prod01/braces-regression.mjs
pnpm audit --audit-level high
```

- Para probar el mapa con datos simulados usa `pnpm --filter @cediah/web test:e2e learning-map.spec.ts` con Chromium de Playwright instalado y el puerto 3000 libre.
- Para integración PostgreSQL sigue la configuración desechable de CI. Las pruebas guiadas requieren `KORAZ_TEST_DATABASE=true` y `KORAZ_GUIDED_V2_TEST_DATABASE_URL` con la base de control local de CI. Ejecuta `pnpm --filter @cediah/web test:e2e:guided-v2` en un entorno aislado.
- Usa `apps/web/test-results/` para nuevas salidas de Playwright. Conserva en Git solo informes y evidencia seleccionada. [El plan de aprendizaje](docs/aprendizaje-guiado/plan-maestro) referencia resultados de `output/` y `work/`. El directorio `work/test/` también contiene utilidades de CI.

## Despliegue y seguridad

Coolify tiene aplicaciones para web y API. Los [Dockerfile de web](apps/web/Dockerfile) y [API](apps/api/Dockerfile) usan la raíz como contexto. Verifica el destino y el dominio antes de publicar. Se conservan configuraciones de Vercel y Render.

En producción usa TLS, orígenes exactos, `API_BASE_URL` en la web y el mismo `AUTH_PROXY_SECRET` privado de al menos 32 caracteres en ambos servidores. Separa bases, buckets y credenciales por ambiente. Nunca uses `NEXT_PUBLIC_` para secretos. Better Auth gestiona identidad y sesiones. El almacenamiento privado usa la interfaz S3 y es independiente de la conexión a PostgreSQL.

Consulta [arquitectura](docs/architecture.md), [seguridad](docs/security.md), [migración y recuperación](docs/migration-runbook.md) y [contribución](docs/contributing.md).
