alter table public.question_bank_exams
  add column title text not null default 'Examen anterior',
  add column mode text not null default 'study',
  add column completed_at timestamptz,
  add column seconds integer,
  add column outcomes jsonb not null default '{}';

create table public.bank_sessions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.auth_users on delete cascade,
  started_at timestamptz not null default now(),
  title text not null, mode text not null, keys text[] not null
);
create index on public.bank_sessions(user_id, started_at);
create table public.bank_marks (
  user_id uuid not null references public.auth_users on delete cascade,
  key text not null, primary key(user_id,key)
);
create table public.bank_questions (
  id uuid primary key default gen_random_uuid(),
  subject_id uuid references public.subjects(id),
  topic text not null, question jsonb not null, image text,
  archived boolean not null, version integer not null default 1,
  check(subject_id is not null or topic <> '')
);
do $$
declare r text;
begin
  foreach r in array array['public','anon','authenticated'] loop
    if r='public' or exists(select from pg_roles where rolname=r) then
      execute format('revoke all on public.bank_sessions, public.bank_marks, public.bank_questions from %s',r);
    end if;
  end loop;
  if exists(select from pg_roles where rolname='cediah_runtime') then
    grant select,insert,delete on public.bank_sessions,public.bank_marks to cediah_runtime;
    grant select,insert,update on public.bank_questions to cediah_runtime;
  end if;
end $$;
