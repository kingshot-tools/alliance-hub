-- 002_flamedragon.sql : Flamedragon Tyrant (registration, rallies, plan, notes, published plan).
-- Rules that must never be broken live in the database itself (triggers), so no screen or script can skip them.
-- Players do NOT write to these tables directly: registration goes through a server function that adds the spam checks.

create table public.fd_registrations (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  player_name text not null check (char_length(player_name) between 2 and 30 and player_name !~ '^[=+@-]'),
  name_key    text not null check (char_length(name_key) between 2 and 60),   -- lower case, without spaces and accents; set by the server
  alliance_id uuid not null references public.alliances(id),
  avail_all   boolean not null default false,                                  -- "All the time"
  hours       smallint[] not null default '{}' check (hours <@ array[1,2,3,4,5,6]::smallint[]),
  teleport    boolean not null default false,                                  -- "Available on Teleport Time"
  objective   text not null check (objective in ('max', 'min')),               -- Maximum Rewards / Only for Minimum
  troops      jsonb not null,                                                  -- {"infantry":{"tg":8,"tier":11},"cavalry":{..},"archer":{..}}  (tg 0 = TC30)
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (event_id, name_key),
  unique (id, event_id),
  check (not (avail_all and teleport)),                                        -- "All the time" and "Teleport time" are separate choices
  check (not avail_all or cardinality(hours) = 0),
  check (objective = 'min' or avail_all or cardinality(hours) > 0)             -- hours are optional only for "Only for Minimum"
);

create or replace function public.fd_valid_troops(t jsonb) returns boolean
language plpgsql immutable as $$
declare k text;
begin
  if t is null or jsonb_typeof(t) <> 'object' then return false; end if;
  foreach k in array array['infantry', 'cavalry', 'archer'] loop
    if jsonb_typeof(t -> k) <> 'object' then return false; end if;
    if jsonb_typeof(t -> k -> 'tg') <> 'number' or jsonb_typeof(t -> k -> 'tier') <> 'number' then return false; end if;
    if (t -> k ->> 'tg')::numeric not between 0 and 8 or (t -> k ->> 'tg')::numeric <> trunc((t -> k ->> 'tg')::numeric) then return false; end if;
    if (t -> k ->> 'tier')::numeric not between 1 and 11 or (t -> k ->> 'tier')::numeric <> trunc((t -> k ->> 'tier')::numeric) then return false; end if;
  end loop;
  return true;
end $$;
alter table public.fd_registrations add constraint fd_troops_valid check (public.fd_valid_troops(troops));
create trigger fd_reg_touch before update on public.fd_registrations for each row execute function public.touch_updated_at();

create table public.fd_rallies (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events(id) on delete cascade,
  leader_id  uuid not null,
  rule       text not null default 'any' check (rule in ('any', 'tg8t11')),    -- "Any players" / "TG8 T11 only"
  hours      smallint[] not null default '{1,2,3,4,5,6}' check (hours <@ array[1,2,3,4,5,6]::smallint[]),
  sort       smallint not null default 0,
  unique (id, event_id),
  unique (event_id, leader_id),
  foreign key (leader_id, event_id) references public.fd_registrations (id, event_id) on delete cascade
);

create table public.fd_assignments (
  event_id        uuid not null,
  registration_id uuid not null,
  hour            smallint not null check (hour between 1 and 6),
  rally_id        uuid not null,
  primary key (registration_id, hour),                                          -- a player is in one rally at a time
  foreign key (registration_id, event_id) references public.fd_registrations (id, event_id) on delete cascade,
  foreign key (rally_id, event_id) references public.fd_rallies (id, event_id) on delete cascade
);
create index fd_assign_rally_idx on public.fd_assignments (rally_id, hour);

create table public.fd_notes (
  id        uuid primary key default gen_random_uuid(),
  event_id  uuid not null references public.events(id) on delete cascade,
  rally_id  uuid,                                                               -- null = general note of the plan
  body      text not null check (char_length(body) between 1 and 400),
  updated_at timestamptz not null default now(),
  unique nulls not distinct (event_id, rally_id),
  foreign key (rally_id, event_id) references public.fd_rallies (id, event_id) on delete cascade
);
create trigger fd_notes_touch before update on public.fd_notes for each row execute function public.touch_updated_at();

-- what players see: a snapshot made when leadership presses Publish (so editing never leaks half-finished plans)
create table public.fd_published (
  event_id     uuid primary key references public.events(id) on delete cascade,
  plan         jsonb not null,
  published_at timestamptz not null default now()
);

-- ---------------------------------------------------------------- the rules
-- Why a player cannot join a rally in a given hour: '' = can join, l leader, m only minimum, n not at teleport time,
-- a not available that hour, f partial player who is not available in hour 1 (a leadership exception is allowed for this one).
create or replace function public.fd_ineligible(p_reg uuid, p_hour int) returns text
language plpgsql stable set search_path = '' as $$
declare r public.fd_registrations; part_needs_first boolean;
begin
  select * into r from public.fd_registrations where id = p_reg;
  if not found then return 'x'; end if;
  if exists (select 1 from public.fd_rallies f where f.leader_id = r.id) then return 'l'; end if;
  if r.objective = 'min' then return 'm'; end if;
  if not r.teleport then return 'n'; end if;
  if not (r.avail_all or p_hour = any (r.hours)) then return 'a'; end if;
  select coalesce((e.settings ->> 'partial_needs_first_hour')::boolean, true) into part_needs_first
    from public.events e where e.id = r.event_id;
  if part_needs_first and not r.avail_all and cardinality(r.hours) < 6 and not (1 = any (r.hours)) then return 'f'; end if;
  return '';
end $$;

create or replace function public.fd_check_assignment() returns trigger
language plpgsql set search_path = '' as $$
declare why text; size int; n int; ra public.fd_rallies;
begin
  select * into ra from public.fd_rallies where id = new.rally_id;
  if not (new.hour = any (ra.hours)) then raise exception 'fd_rally_not_running' using errcode = 'P0001'; end if;
  why := public.fd_ineligible(new.registration_id, new.hour);
  if why in ('l', 'm', 'n', 'a', 'x') then raise exception 'fd_not_allowed:%', why using errcode = 'P0001'; end if;   -- never skipped
  select coalesce((e.settings ->> 'rally_size')::int, 8) into size from public.events e where e.id = new.event_id;
  perform pg_advisory_xact_lock(hashtextextended(new.rally_id::text || ':' || new.hour, 0));
  select count(*) into n from public.fd_assignments a
   where a.rally_id = new.rally_id and a.hour = new.hour and a.registration_id <> new.registration_id;
  if n >= size then raise exception 'fd_rally_full' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger fd_assign_check before insert or update on public.fd_assignments
  for each row execute function public.fd_check_assignment();

-- a registration that leads a rally cannot also be a joiner
create or replace function public.fd_check_leader() returns trigger
language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from public.fd_assignments a where a.registration_id = new.leader_id) then
    raise exception 'fd_leader_is_joiner' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger fd_rally_leader_check before insert or update of leader_id on public.fd_rallies
  for each row execute function public.fd_check_leader();

-- ---------------------------------------------------------------- publish / unpublish
-- Builds the snapshot players see. Power is not stored anywhere, and troop details are not published.
create or replace function public.fd_publish(p_event uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare snap jsonb; ev public.events;
begin
  select * into ev from public.events where id = p_event;
  if not found or not public.can_manage(ev.community_id, ev.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select jsonb_build_object(
    'size', coalesce((ev.settings ->> 'rally_size')::int, 8),
    'rallies', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'leader', l.player_name, 'alliance', al.tag, 'rule', f.rule, 'hours', f.hours) order by f.sort, l.player_name)
                          from public.fd_rallies f join public.fd_registrations l on l.id = f.leader_id join public.alliances al on al.id = l.alliance_id
                         where f.event_id = p_event), '[]'::jsonb),
    'plan', coalesce((select jsonb_object_agg(h::text, per_hour) from (
                select a.hour as h, jsonb_object_agg(a.rally_id::text, names) as per_hour from (
                  select x.hour, x.rally_id, jsonb_agg(jsonb_build_object('n', r.player_name, 'a', al.tag) order by r.player_name) as names
                    from public.fd_assignments x join public.fd_registrations r on r.id = x.registration_id join public.alliances al on al.id = r.alliance_id
                   where x.event_id = p_event group by x.hour, x.rally_id) a group by a.hour) q), '{}'::jsonb),
    'reserve', coalesce((select jsonb_object_agg(h::text, names) from (
                select hh.h, jsonb_agg(jsonb_build_object('n', r.player_name, 'a', al.tag) order by r.player_name) as names
                  from generate_series(1, 6) as hh(h)
                  join public.fd_registrations r on r.event_id = p_event and public.fd_ineligible(r.id, hh.h) in ('', 'f')
                  join public.alliances al on al.id = r.alliance_id
                 where not exists (select 1 from public.fd_assignments x where x.registration_id = r.id and x.hour = hh.h)
                 group by hh.h) q), '{}'::jsonb),
    'points', coalesce((select jsonb_agg(jsonb_build_object('n', r.player_name, 'a', al.tag,
                  'why', case when r.objective = 'min' then 'p' when not r.teleport then 'n' else 't' end) order by r.player_name)
                  from public.fd_registrations r join public.alliances al on al.id = r.alliance_id
                 where r.event_id = p_event and not exists (select 1 from public.fd_rallies f where f.leader_id = r.id)
                   and (r.objective = 'min' or not r.teleport
                        or (public.fd_ineligible(r.id, 1) = 'f' and not exists (select 1 from public.fd_assignments x where x.registration_id = r.id)))), '[]'::jsonb)
  ) into snap;
  insert into public.fd_published (event_id, plan, published_at) values (p_event, snap, now())
    on conflict (event_id) do update set plan = excluded.plan, published_at = excluded.published_at;
  update public.events set status = 'published' where id = p_event;
  insert into public.audit_log (community_id, action, detail) values (ev.community_id, 'fd_publish', jsonb_build_object('event', p_event));
  return snap;
end $$;

create or replace function public.fd_unpublish(p_event uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare ev public.events;
begin
  select * into ev from public.events where id = p_event;
  if not found or not public.can_manage(ev.community_id, ev.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.fd_published where event_id = p_event;
  update public.events set status = 'closed' where id = p_event and status = 'published';
  insert into public.audit_log (community_id, action, detail) values (ev.community_id, 'fd_unpublish', jsonb_build_object('event', p_event));
end $$;
revoke all on function public.fd_publish(uuid), public.fd_unpublish(uuid) from public, anon;
grant execute on function public.fd_publish(uuid), public.fd_unpublish(uuid) to authenticated;

-- ---------------------------------------------------------------- row level security
alter table public.fd_registrations enable row level security;
alter table public.fd_rallies       enable row level security;
alter table public.fd_assignments   enable row level security;
alter table public.fd_notes         enable row level security;
alter table public.fd_published     enable row level security;

create policy fd_reg_manage on public.fd_registrations for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));
create policy fd_rally_manage on public.fd_rallies for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));
create policy fd_assign_manage on public.fd_assignments for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));
create policy fd_notes_manage on public.fd_notes for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

-- players read the published plan and the notes of a published event
create policy fd_published_read on public.fd_published for select to anon, authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.status = 'published'));
create policy fd_notes_public on public.fd_notes for select to anon, authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.status = 'published'));

revoke all on public.fd_registrations, public.fd_rallies, public.fd_assignments from anon;
