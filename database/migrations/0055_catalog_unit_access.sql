do $$ begin
  if exists(select from pg_roles where rolname='cediah_runtime') then
    grant select(catalog_unit_id), insert(catalog_unit_id), update(catalog_unit_id)
      on public.content_subjects to cediah_runtime;
  end if;
end $$;
