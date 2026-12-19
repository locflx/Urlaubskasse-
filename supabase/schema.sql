-- Urlaubskasse: Datenbank-Schema
-- Einmal komplett im Supabase SQL Editor ausfuehren.

create extension if not exists pgcrypto;

-- Reisen / Gruppen
create table if not exists public.trips (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 1 and 80),
  currency text not null default 'EUR' check (currency ~ '^[A-Z]{3}$'),
  invite_code text not null unique,
  created_by uuid not null default auth.uid() references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);

-- Leute in einer Reise (koennen mit einem Konto verknuepft sein, muessen aber nicht)
create table if not exists public.trip_people (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  name text not null check (char_length(name) between 1 and 40),
  user_id uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (trip_id, user_id)
);
create index if not exists trip_people_trip on public.trip_people(trip_id);
create index if not exists trip_people_user on public.trip_people(user_id);

-- Ausgaben und Ausgleichszahlungen
create table if not exists public.expenses (
  id uuid primary key default gen_random_uuid(),
  trip_id uuid not null references public.trips(id) on delete cascade,
  kind text not null default 'exp' check (kind in ('exp','pay')),
  title text not null default '' check (char_length(title) <= 120),
  amount numeric(14,2) not null check (amount > 0),
  currency text not null check (currency ~ '^[A-Z]{3}$'),
  rate numeric(18,8) not null default 1 check (rate > 0), -- 1 Reisewaehrung = rate Fremdwaehrung
  base_cents bigint not null check (base_cents > 0),      -- Betrag in Reisewaehrung (Cent)
  payer uuid not null references public.trip_people(id) on delete restrict,
  to_person uuid references public.trip_people(id) on delete restrict,
  shares jsonb not null default '{}'::jsonb,              -- { person_id: anteil }
  category text not null default 'sonst',
  spent_on date not null default current_date,
  created_by uuid default auth.uid() references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists expenses_trip on public.expenses(trip_id);

-- Mitgliedschaft pruefen (security definer, damit die Regeln sich nicht im Kreis drehen)
create or replace function public.is_member(t uuid)
returns boolean language sql stable security definer set search_path = public, extensions as $$
  select exists (select 1 from trip_people where trip_id = t and user_id = auth.uid());
$$;

alter table public.trips enable row level security;
alter table public.trip_people enable row level security;
alter table public.expenses enable row level security;

drop policy if exists trips_select on public.trips;
create policy trips_select on public.trips for select using (public.is_member(id));
drop policy if exists trips_update on public.trips;
create policy trips_update on public.trips for update using (public.is_member(id)) with check (public.is_member(id));
drop policy if exists trips_delete on public.trips;
create policy trips_delete on public.trips for delete using (created_by = auth.uid());

drop policy if exists people_select on public.trip_people;
create policy people_select on public.trip_people for select using (public.is_member(trip_id));
drop policy if exists people_insert on public.trip_people;
create policy people_insert on public.trip_people for insert with check (public.is_member(trip_id) and user_id is null);
drop policy if exists people_update on public.trip_people;
create policy people_update on public.trip_people for update using (public.is_member(trip_id)) with check (public.is_member(trip_id));
drop policy if exists people_delete on public.trip_people;
create policy people_delete on public.trip_people for delete using (public.is_member(trip_id) and user_id is null);

drop policy if exists exp_select on public.expenses;
create policy exp_select on public.expenses for select using (public.is_member(trip_id));
drop policy if exists exp_insert on public.expenses;
create policy exp_insert on public.expenses for insert with check (public.is_member(trip_id));
drop policy if exists exp_update on public.expenses;
create policy exp_update on public.expenses for update using (public.is_member(trip_id)) with check (public.is_member(trip_id));
drop policy if exists exp_delete on public.expenses;
create policy exp_delete on public.expenses for delete using (public.is_member(trip_id));

-- Neue Reise anlegen, inklusive aller Leute
create or replace function public.create_trip(p_name text, p_currency text, p_my_name text, p_others text[])
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare t uuid; code text; o text;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  loop
    code := upper(substr(translate(encode(gen_random_bytes(8), 'base64'), '+/=0O1Il', ''), 1, 6));
    exit when char_length(code) = 6 and not exists (select 1 from trips where invite_code = code);
  end loop;
  insert into trips(name, currency, invite_code, created_by)
    values (trim(p_name), upper(p_currency), code, auth.uid()) returning id into t;
  insert into trip_people(trip_id, name, user_id) values (t, trim(p_my_name), auth.uid());
  foreach o in array coalesce(p_others, '{}') loop
    if char_length(trim(o)) > 0 then
      insert into trip_people(trip_id, name) values (t, trim(o));
    end if;
  end loop;
  return t;
end $$;

-- Vorschau per Einladungscode: Reisename und freie Plaetze
create or replace function public.trip_preview(p_code text)
returns json language sql stable security definer set search_path = public, extensions as $$
  select json_build_object(
    'id', t.id, 'name', t.name,
    'people', coalesce((select json_agg(json_build_object('id', p.id, 'name', p.name, 'taken', p.user_id is not null) order by p.created_at)
                        from trip_people p where p.trip_id = t.id), '[]'::json))
  from trips t where t.invite_code = upper(trim(p_code));
$$;

-- Einer Reise beitreten: entweder als vorhandene Person oder neu
create or replace function public.join_trip(p_code text, p_person uuid, p_name text)
returns uuid language plpgsql security definer set search_path = public, extensions as $$
declare t uuid;
begin
  if auth.uid() is null then raise exception 'not signed in'; end if;
  select id into t from trips where invite_code = upper(trim(p_code));
  if t is null then raise exception 'code not found'; end if;
  if exists (select 1 from trip_people where trip_id = t and user_id = auth.uid()) then return t; end if;
  if p_person is not null then
    update trip_people set user_id = auth.uid() where id = p_person and trip_id = t and user_id is null;
    if not found then raise exception 'person taken'; end if;
  else
    insert into trip_people(trip_id, name, user_id) values (t, trim(p_name), auth.uid());
  end if;
  return t;
end $$;

-- Reise verlassen (Person bleibt fuer die Abrechnung erhalten)
create or replace function public.leave_trip(p_trip uuid)
returns void language sql security definer set search_path = public, extensions as $$
  update trip_people set user_id = null where trip_id = p_trip and user_id = auth.uid();
$$;

grant execute on function public.create_trip(text, text, text, text[]) to authenticated;
grant execute on function public.trip_preview(text) to authenticated;
grant execute on function public.join_trip(text, uuid, text) to authenticated;
grant execute on function public.leave_trip(uuid) to authenticated;
revoke execute on function public.create_trip(text, text, text, text[]) from public, anon;
revoke execute on function public.trip_preview(text) from public, anon;
revoke execute on function public.join_trip(text, uuid, text) from public, anon;
revoke execute on function public.leave_trip(uuid) from public, anon;

-- Live-Updates
do $$ begin
  alter publication supabase_realtime add table public.expenses, public.trip_people, public.trips;
exception when duplicate_object then null; end $$;

-- Version 0.2: Namen freigeben (z. B. nach neuem Handy) und Konten nur ueber Funktionen verknuepfen
create or replace function public.release_person(p_person uuid)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  update trip_people set user_id = null
   where id = p_person and user_id is not null and user_id <> auth.uid() and public.is_member(trip_id);
end $$;
grant execute on function public.release_person(uuid) to authenticated;
revoke execute on function public.release_person(uuid) from public, anon;

create or replace function public.guard_people_user()
returns trigger language plpgsql as $$
begin
  if new.user_id is distinct from old.user_id and current_user in ('authenticated', 'anon') then
    raise exception 'user_id can only change via join/leave/release';
  end if;
  return new;
end $$;
drop trigger if exists guard_people_user on public.trip_people;
create trigger guard_people_user before update on public.trip_people for each row execute function public.guard_people_user();

-- Neue Supabase-Projekte geben Tabellen nicht automatisch frei; die Zeilenregeln oben schuetzen trotzdem.
grant usage on schema public to authenticated;
grant select, insert, update, delete on public.trips, public.trip_people, public.expenses to authenticated;

-- Version 0.4: Belege (Fotos von Kassenzetteln), nur fuer Mitglieder der Reise sichtbar
alter table public.expenses add column if not exists receipt text;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('belege', 'belege', false, 5242880, array['image/jpeg'])
on conflict (id) do nothing;

drop policy if exists belege_select on storage.objects;
create policy belege_select on storage.objects for select to authenticated
  using (bucket_id = 'belege' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists belege_insert on storage.objects;
create policy belege_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'belege' and public.is_member(((storage.foldername(name))[1])::uuid));
drop policy if exists belege_delete on storage.objects;
create policy belege_delete on storage.objects for delete to authenticated
  using (bucket_id = 'belege' and public.is_member(((storage.foldername(name))[1])::uuid));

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
