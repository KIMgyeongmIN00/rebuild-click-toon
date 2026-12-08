-- The owner's own title for a finished result (내 작품). Additive: existing rows stay null.
-- Written by PATCH /api/generations/[id]/title (service role); members keep select-only
-- access to their own rows. No public function selects it.
alter table public.generations add column if not exists title text
  constraint generations_title_check check (title is null or (
    char_length(title) between 1 and 40
    and title = btrim(title)
    and title !~ '[\u0001-\u001f\u007f-\u009f\u2028\u2029]'
  ));
