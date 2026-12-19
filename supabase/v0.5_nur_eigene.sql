-- Version 0.5: Jeder kann nur seine eigenen Ausgaben anlegen, ändern und löschen.
-- Als Zahler darf man nur sich selbst eintragen oder jemanden, der die App noch nicht hat.
-- "Erledigt" (Ausgleich) darf auch der eintragen, der das Geld bekommt.
create or replace function public.may_book(p_trip uuid, p_kind text, p_payer uuid, p_to uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.trip_people
                  where id = p_payer and trip_id = p_trip and (user_id = auth.uid() or user_id is null))
      or (p_kind = 'pay' and exists (select 1 from public.trip_people
                  where id = p_to and trip_id = p_trip and user_id = auth.uid()));
$$;
grant execute on function public.may_book(uuid, text, uuid, uuid) to authenticated;

drop policy if exists exp_insert on public.expenses;
create policy exp_insert on public.expenses for insert with check (
  public.is_member(trip_id) and created_by = auth.uid() and public.may_book(trip_id, kind, payer, to_person));
drop policy if exists exp_update on public.expenses;
create policy exp_update on public.expenses for update
  using (public.is_member(trip_id) and created_by = auth.uid())
  with check (public.is_member(trip_id) and created_by = auth.uid() and public.may_book(trip_id, kind, payer, to_person));
drop policy if exists exp_delete on public.expenses;
create policy exp_delete on public.expenses for delete using (public.is_member(trip_id) and created_by = auth.uid());
