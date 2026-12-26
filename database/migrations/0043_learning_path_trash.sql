-- Existing archives and enrollments remain unchanged. Restore from trash into the archive.
alter table public.learning_paths add column trashed_at timestamptz,
  add constraint learning_path_trash_requires_archive check (trashed_at is null or archived_at is not null);
-- Roll back after all trashed paths have been recovered:
-- alter table public.learning_paths drop column trashed_at;
