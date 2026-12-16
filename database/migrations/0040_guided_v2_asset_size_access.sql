-- The editor verifies image size and checksum before accepting a route.
do $$
begin
  if exists (
    select 1 from pg_roles
    where rolname = 'cediah_runtime'
      and not has_column_privilege(oid, 'public.content_assets', 'size_bytes', 'SELECT')
  ) then
    grant select (size_bytes) on public.content_assets to cediah_runtime;
  end if;
end;
$$;
