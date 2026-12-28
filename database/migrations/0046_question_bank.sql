create table public.question_bank_exams (
  user_id uuid not null references public.auth_users(id) on delete cascade,
  id uuid not null,
  answered integer not null check (answered > 0),
  correct integer not null check (correct between 0 and answered),
  primary key (user_id, id)
);
revoke all on public.question_bank_exams from public;
do $$
begin
  if exists (select from pg_roles where rolname='anon') then
    revoke all on public.question_bank_exams from anon;
  end if;
  if exists (select from pg_roles where rolname='authenticated') then
    revoke all on public.question_bank_exams from authenticated;
  end if;
  if exists (select from pg_roles where rolname='cediah_runtime') then
    grant select, insert on public.question_bank_exams to cediah_runtime;
  end if;
end $$;
