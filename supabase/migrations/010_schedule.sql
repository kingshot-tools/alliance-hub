-- 010_schedule.sql : the schedule of ONE alliance (never shared between alliances).
-- sc_types  = kinds of event the alliance makes up (Bear, Swordland...), each with a colour chosen by leadership.
-- sc_events = the events. Times are UTC. Either a one-off on a date, or repeating every 1-4 weeks on chosen days (optionally until a date).
--             skip_dates = single dates of a repeating event that are cancelled or were changed on their own.
-- Everybody may read (the page needs no login); only leadership of that alliance writes.

create table public.sc_types (
  id           uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  alliance_id  uuid not null references public.alliances(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 30),
  color        text not null default 'blue' check (color in ('blue','orange','green','purple','gold','red','teal','pink','grey','brown')),
  sort         int not null default 0,
  created_at   timestamptz not null default now()
);
create table public.sc_events (
  id           uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  alliance_id  uuid not null references public.alliances(id) on delete cascade,
  title        text not null check (char_length(title) between 1 and 80),
  descr        text check (descr is null or char_length(descr) <= 500),
  time_utc     text not null check (time_utc ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  type_id      uuid references public.sc_types(id) on delete set null,
  days         smallint[] not null default '{}' check (days <@ array[0,1,2,3,4,5,6]::smallint[]),      -- 0 = Monday ... 6 = Sunday (repeating events)
  repeat_every smallint check (repeat_every between 1 and 4),                                              -- null = one-off on start_date
  start_date   date not null,
  until_date   date,
  skip_dates   date[] not null default '{}' check (cardinality(skip_dates) <= 200),
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  check ((repeat_every is null and cardinality(days) = 0) or (repeat_every is not null and cardinality(days) between 1 and 7)),
  check (until_date is null or until_date >= start_date)
);
create index sc_events_alliance on public.sc_events (alliance_id);
create index sc_types_alliance on public.sc_types (alliance_id);

create or replace function public.sc_check() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if not exists (select 1 from public.alliances a where a.id = new.alliance_id and a.community_id = new.community_id) then raise exception 'sc_bad_alliance' using errcode = 'P0001'; end if;
  if tg_table_name = 'sc_events' then
    if new.type_id is not null and not exists (select 1 from public.sc_types x where x.id = new.type_id and x.alliance_id = new.alliance_id) then raise exception 'sc_bad_type' using errcode = 'P0001'; end if;
    if tg_op = 'INSERT' and (select count(*) from public.sc_events where alliance_id = new.alliance_id) >= 300 then raise exception 'sc_full' using errcode = 'P0001'; end if;
    new.updated_at := now();
    new.title := btrim(new.title);
  else
    if tg_op = 'INSERT' and (select count(*) from public.sc_types where alliance_id = new.alliance_id) >= 20 then raise exception 'sc_full' using errcode = 'P0001'; end if;
    new.name := btrim(new.name);
  end if;
  return new;
end $$;
create trigger sc_events_check before insert or update on public.sc_events for each row execute function public.sc_check();
create trigger sc_types_check before insert or update on public.sc_types for each row execute function public.sc_check();

alter table public.sc_types enable row level security;
alter table public.sc_events enable row level security;
create policy sc_types_read on public.sc_types for select to anon, authenticated using (true);
create policy sc_events_read on public.sc_events for select to anon, authenticated using (true);
create policy sc_types_write on public.sc_types for all to authenticated using (public.can_manage(community_id, alliance_id)) with check (public.can_manage(community_id, alliance_id));
create policy sc_events_write on public.sc_events for all to authenticated using (public.can_manage(community_id, alliance_id)) with check (public.can_manage(community_id, alliance_id));
grant select on public.sc_types, public.sc_events to anon, authenticated;
grant insert, update, delete on public.sc_types, public.sc_events to authenticated;

notify pgrst, 'reload schema';
