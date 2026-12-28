-- Retain historical layouts. An old reference must not prevent an authorized path deletion.
alter table public.learning_map_entries
  drop constraint learning_map_entries_path_id_fkey,
  add constraint learning_map_entries_path_id_fkey foreign key (path_id)
    references public.learning_paths(id) on delete cascade;
