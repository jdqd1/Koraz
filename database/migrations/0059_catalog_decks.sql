-- Keep the original guide collection unique, with independent references per personal deck.
alter table public.study_flashcards
  add column catalog_card_id uuid,
  drop constraint study_flashcard_origin,
  add constraint study_flashcard_origin check (
    (source_id is null and source_card_id is null and catalog_card_id is null
      and deck is not null and char_length(trim(deck)) between 1 and 100
      and front is not null and char_length(trim(front)) between 1 and 2000
      and back is not null and char_length(trim(back)) between 1 and 4000)
    or (source_id is not null and front is null and back is null and (
      (source_card_id is not null and catalog_card_id is null and deck is null)
      or (source_card_id is null and catalog_card_id is not null
        and deck is not null and char_length(trim(deck)) between 1 and 100)
    ))
  );

create unique index study_catalog_card on public.study_flashcards(user_id, deck, source_id, catalog_card_id)
  where catalog_card_id is not null;
