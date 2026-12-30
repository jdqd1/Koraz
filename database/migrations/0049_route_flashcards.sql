-- A saved route card belongs to the learner's existing Leitner collection.
alter table public.study_flashcards
  add column enrollment_id uuid,
  add column unit_key text,
  add column route_card_id uuid,
  add constraint study_route_owner foreign key (enrollment_id, user_id)
    references public.learning_enrollments(id, user_id),
  add constraint study_route_origin check (
    (enrollment_id is null and unit_key is null and route_card_id is null)
    or (enrollment_id is not null and unit_key is not null and route_card_id is not null and source_id is null)
  );
create unique index study_route_card on public.study_flashcards(user_id, enrollment_id, route_card_id)
  where enrollment_id is not null;
