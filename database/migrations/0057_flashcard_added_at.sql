-- Earlier cards have no reliable creation timestamp.
alter table public.study_flashcards add column added_at timestamptz;
alter table public.study_flashcards alter column added_at set default now();
