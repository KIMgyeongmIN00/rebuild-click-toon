-- Free generations: 10 -> 3 at most (decided 2026-12-27). A used one still returns after
-- free_return_hours. A member with 3 or more in use has none left until enough return.
-- Requires 0031. Apply together with the app that carries the changed terms (3 instead of 10).
begin;
do $$
begin
  if to_regprocedure('public.current_service_policy()') is null then raise exception 'Apply 0031 first'; end if;
  update public.plans set daily_free_credits = 3 where id = 'free' and daily_free_credits = 10;
  if not found and not exists (select 1 from public.plans where id = 'free' and daily_free_credits = 3) then
    raise exception 'The free plan is neither 10 nor 3; check it first';
  end if;
end $$;
commit;
