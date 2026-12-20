-- PROD: all migrations 001-021 in one file. Run ONCE on a NEW, EMPTY Supabase project (SQL Editor > paste > Run).
-- Creates the tables, rules and functions only. No server, alliance or player is created.

-- ===== migrations/001_core.sql =====
-- 001_core.sql : communities, alliances, leadership memberships, events, audit log.
-- A "community" is a group of cooperating alliances (for example VAL + ICE on your server).
-- Another server or group of alliances is simply another community: nothing in the code is hardcoded to VAL / ICE.

create table public.communities (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name        text not null check (char_length(name) between 2 and 60),
  settings    jsonb not null default '{}'::jsonb,        -- languages, modules switched on, colours ...
  created_at  timestamptz not null default now()
);

create table public.alliances (
  id            uuid primary key default gen_random_uuid(),
  community_id  uuid not null references public.communities(id) on delete cascade,
  tag           text not null check (char_length(tag) between 2 and 8),     -- e.g. VAL
  name          text,
  created_at    timestamptz not null default now(),
  unique (community_id, tag)
);

-- Leadership. role 'owner' = manages everything in the community (including who is leadership).
-- role 'leader' = runs events. alliance_id null = all alliances of the community, otherwise only that alliance.
create table public.memberships (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  community_id  uuid not null references public.communities(id) on delete cascade,
  alliance_id   uuid references public.alliances(id) on delete cascade,
  role          text not null check (role in ('owner', 'leader')),
  created_at    timestamptz not null default now(),
  unique nulls not distinct (user_id, community_id, alliance_id)
);

-- One row per event. type tells which module owns the details (flamedragon now; swordland, kvk ... later).
-- alliance_id null = joint event of the whole community (like Flamedragon).
create table public.events (
  id            uuid primary key default gen_random_uuid(),
  community_id  uuid not null references public.communities(id) on delete cascade,
  alliance_id   uuid references public.alliances(id) on delete set null,
  type          text not null check (type in ('flamedragon')),
  name          text not null check (char_length(name) between 2 and 80),
  status        text not null default 'draft' check (status in ('draft', 'open', 'closed', 'published')),
  opens_at      timestamptz,
  closes_at     timestamptz,
  settings      jsonb not null default '{}'::jsonb,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (closes_at is null or opens_at is null or closes_at > opens_at)
);
create index events_community_idx on public.events (community_id, type, status);

create table public.audit_log (
  id            bigint generated always as identity primary key,
  community_id  uuid not null references public.communities(id) on delete cascade,
  user_id       uuid default auth.uid(),
  action        text not null,
  detail        jsonb not null default '{}'::jsonb,
  at            timestamptz not null default now()
);
create index audit_log_idx on public.audit_log (community_id, at desc);

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger events_touch before update on public.events for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- who may do what (used by every policy)
create or replace function public.is_owner(p_community uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m
                 where m.user_id = (select auth.uid()) and m.community_id = p_community and m.role = 'owner');
$$;

-- p_alliance null = a joint event: needs an owner or a leader of the whole community.
create or replace function public.can_manage(p_community uuid, p_alliance uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m
                 where m.user_id = (select auth.uid()) and m.community_id = p_community
                   and (m.role = 'owner' or m.alliance_id is null or (p_alliance is not null and m.alliance_id = p_alliance)));
$$;

create or replace function public.can_manage_event(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event and public.can_manage(e.community_id, e.alliance_id));
$$;

-- ---------------------------------------------------------------- row level security
alter table public.communities enable row level security;
alter table public.alliances   enable row level security;
alter table public.memberships enable row level security;
alter table public.events      enable row level security;
alter table public.audit_log   enable row level security;

-- names of communities and alliances are public (the site needs them before anybody logs in)
create policy communities_read on public.communities for select to anon, authenticated using (true);
create policy communities_write on public.communities for update to authenticated using (public.is_owner(id)) with check (public.is_owner(id));
create policy alliances_read on public.alliances for select to anon, authenticated using (true);
create policy alliances_write on public.alliances for all to authenticated using (public.is_owner(community_id)) with check (public.is_owner(community_id));

create policy memberships_read on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or public.is_owner(community_id));
create policy memberships_write on public.memberships for all to authenticated
  using (public.is_owner(community_id)) with check (public.is_owner(community_id));

-- players see events that are not drafts; leadership sees and manages everything of its community
create policy events_read on public.events for select to anon, authenticated
  using (status <> 'draft' or public.can_manage(community_id, alliance_id));
create policy events_write on public.events for all to authenticated
  using (public.can_manage(community_id, alliance_id)) with check (public.can_manage(community_id, alliance_id));

create policy audit_read on public.audit_log for select to authenticated using (public.is_owner(community_id));
create policy audit_insert on public.audit_log for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_manage(community_id, null));

-- defense in depth: the anonymous role never needs to write anything directly
revoke insert, update, delete on all tables in schema public from anon;

-- ===== migrations/002_flamedragon.sql =====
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

-- ===== migrations/003_flamedragon_register.sql =====
-- 003_flamedragon_register.sql : how players register (and change their registration) for Flamedragon.
-- Players never touch the tables. They call fd_register(), which checks everything and limits spam:
--   honeypot field, minimum fill time, limits per name / per visitor / per minute / new names, and a maximum number of players.
-- Changing an existing registration needs the secret "edit token" that was given when registering (kept in the player's browser),
-- so nobody can overwrite somebody else's registration by typing their name. Leadership can always edit in the leadership screens.

alter table public.fd_registrations add column edit_token_hash text;

create table public.fd_rate (
  bucket text not null,
  slot   timestamptz not null,
  n      int not null default 0,
  primary key (bucket, slot)
);
alter table public.fd_rate enable row level security;     -- no policies: nobody but the server functions can touch it
revoke all on public.fd_rate from anon, authenticated;

-- counts one attempt in a fixed time window; true = still allowed
create or replace function public.fd_hit(p_bucket text, p_window_seconds int, p_limit int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v int; s timestamptz;
begin
  s := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.fd_rate as r (bucket, slot, n) values (p_bucket, s, 1)
    on conflict (bucket, slot) do update set n = r.n + 1 returning n into v;
  if random() < 0.02 then delete from public.fd_rate where slot < now() - interval '1 day'; end if;
  return v <= p_limit;
end $$;
revoke all on function public.fd_hit(text, int, int) from public, anon, authenticated;

create or replace function public.fd_name_key(p_name text) returns text
language sql immutable set search_path = '' as $$
  select lower(regexp_replace(p_name, '[\s_.''’-]+', '', 'g'));
$$;

-- p_avail = {"all": true|false, "hours": [1,2,..]}   p_troops = {"infantry":{"tg":8,"tier":11},"cavalry":{..},"archer":{..}}
-- p_ms = milliseconds the player took to fill the form, p_hp = hidden field (must stay empty), p_token = edit token (to change an existing registration)
create or replace function public.fd_register(
  p_event uuid, p_name text, p_alliance text, p_avail jsonb, p_teleport boolean, p_objective text, p_troops jsonb,
  p_token text default null, p_hp text default '', p_ms int default 0
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  ev public.events; nm text; k text; al uuid; v_all boolean; v_hours smallint[]; v_tele boolean; ex public.fd_registrations;
  tok text; ip text; hdr text;
begin
  select * into ev from public.events where id = p_event and type = 'flamedragon';
  if not found or ev.status <> 'open' or (ev.opens_at is not null and now() < ev.opens_at) or (ev.closes_at is not null and now() >= ev.closes_at) then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', true, 'token', 'x'); end if;      -- a robot filled the hidden field: pretend, write nothing
  if coalesce(p_ms, 0) < 1200 then return jsonb_build_object('ok', false, 'error', 'too_fast'); end if;

  begin hdr := current_setting('request.headers', true); exception when others then hdr := null; end;
  ip := coalesce(nullif(split_part(coalesce((nullif(hdr, '')::json) ->> 'x-forwarded-for', ''), ',', 1), ''), 'unknown');
  if not public.fd_hit('g:' || p_event, 60, 120) or not public.fd_hit('ip:' || p_event || ':' || encode(sha256(convert_to(ip, 'utf8')), 'hex'), 600, 30) then
    return jsonb_build_object('ok', false, 'error', 'busy');
  end if;

  nm := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  if char_length(nm) not between 2 and 30 or nm ~ '^[=+@-]' or nm ~ '[[:cntrl:]<>"`\\]' or nm ~* 'https?:|www\.|\.(com|net|org|gg|io)\M' then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;
  k := public.fd_name_key(nm);
  if char_length(k) < 2 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  if not public.fd_hit('n:' || p_event || ':' || k, 600, 6) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;

  select a.id into al from public.alliances a where a.community_id = ev.community_id and upper(a.tag) = upper(coalesce(p_alliance, ''))
     and (ev.alliance_id is null or a.id = ev.alliance_id);
  if al is null then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;

  if p_objective not in ('max', 'min') or p_objective is null then return jsonb_build_object('ok', false, 'error', 'no_objective'); end if;

  if p_avail is null or jsonb_typeof(p_avail) <> 'object' then return jsonb_build_object('ok', false, 'error', 'no_avail'); end if;
  v_all := coalesce(case when jsonb_typeof(p_avail -> 'all') = 'boolean' then (p_avail ->> 'all')::boolean end, false);
  if v_all then v_hours := '{}';
  else
    if jsonb_typeof(p_avail -> 'hours') <> 'array' then v_hours := '{}';
    else
      if exists (select 1 from jsonb_array_elements(p_avail -> 'hours') x
                  where jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric not between 1 and 6 or (x #>> '{}')::numeric <> trunc((x #>> '{}')::numeric)) then
        return jsonb_build_object('ok', false, 'error', 'no_avail');
      end if;
      select coalesce(array_agg(distinct (x #>> '{}')::smallint order by (x #>> '{}')::smallint), '{}') into v_hours from jsonb_array_elements(p_avail -> 'hours') x;
    end if;
  end if;
  if p_objective = 'max' and not v_all and cardinality(v_hours) = 0 then return jsonb_build_object('ok', false, 'error', 'no_avail'); end if;
  v_tele := coalesce(p_teleport, false) and not v_all;                       -- "All the time" and "Teleport time" are separate choices

  if not public.fd_valid_troops(p_troops) then return jsonb_build_object('ok', false, 'error', 'bad_troops'); end if;

  select * into ex from public.fd_registrations where event_id = p_event and name_key = k;
  if found then
    if p_token is null or ex.edit_token_hash is null or ex.edit_token_hash <> encode(sha256(convert_to(p_token, 'utf8')), 'hex') then
      return jsonb_build_object('ok', false, 'error', 'name_taken');
    end if;
    update public.fd_registrations set player_name = nm, alliance_id = al, avail_all = v_all, hours = v_hours, teleport = v_tele,
           objective = p_objective, troops = p_troops where id = ex.id;
    return jsonb_build_object('ok', true, 'token', p_token, 'updated', true);
  end if;

  if (select count(*) from public.fd_registrations where event_id = p_event) >= 600 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  if not public.fd_hit('new:' || p_event, 600, 40) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  begin
    insert into public.fd_registrations (event_id, player_name, name_key, alliance_id, avail_all, hours, teleport, objective, troops, edit_token_hash)
    values (p_event, nm, k, al, v_all, v_hours, v_tele, p_objective, p_troops, encode(sha256(convert_to(tok, 'utf8')), 'hex'));
  exception when unique_violation then return jsonb_build_object('ok', false, 'error', 'name_taken');
  end;
  return jsonb_build_object('ok', true, 'token', tok, 'updated', false);
end $$;

-- lets the form show the player's own saved answers again (needs the edit token)
create or replace function public.fd_my_registration(p_event uuid, p_name text, p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.fd_registrations; al text;
begin
  if not public.fd_hit('my:' || p_event, 60, 60) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  select * into r from public.fd_registrations where event_id = p_event and name_key = public.fd_name_key(btrim(coalesce(p_name, '')));
  if not found or p_token is null or r.edit_token_hash is null or r.edit_token_hash <> encode(sha256(convert_to(p_token, 'utf8')), 'hex') then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  select tag into al from public.alliances where id = r.alliance_id;
  return jsonb_build_object('ok', true, 'name', r.player_name, 'alliance', al, 'all', r.avail_all, 'hours', r.hours,
                            'teleport', r.teleport, 'objective', r.objective, 'troops', r.troops);
end $$;

revoke all on function public.fd_register(uuid, text, text, jsonb, boolean, text, jsonb, text, text, int) from public;
revoke all on function public.fd_my_registration(uuid, text, text) from public;
grant execute on function public.fd_register(uuid, text, text, jsonb, boolean, text, jsonb, text, text, int) to anon, authenticated;
grant execute on function public.fd_my_registration(uuid, text, text) to anon, authenticated;
-- the token hash must never be readable by anybody through the API
revoke select (edit_token_hash) on public.fd_registrations from anon, authenticated;

-- ===== migrations/004_servers.sql =====
-- 004_servers.sql : game servers + platform admin (you).
-- A game server (for example 569, 657) is one community. Everything is stored per community, so servers never see each other.
-- Only a platform admin can create a server. Every new server automatically gets one draft event of every type in event_types.

alter table public.communities add column server_number int unique check (server_number between 1 and 99999);

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;     -- no policies: nobody can read it directly
revoke all on public.platform_admins from anon, authenticated;

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins p where p.user_id = (select auth.uid()));
$$;

-- a platform admin may manage every server
create or replace function public.is_owner(p_community uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin() or exists (select 1 from public.memberships m
                 where m.user_id = (select auth.uid()) and m.community_id = p_community and m.role = 'owner');
$$;
create or replace function public.can_manage(p_community uuid, p_alliance uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin() or exists (select 1 from public.memberships m
                 where m.user_id = (select auth.uid()) and m.community_id = p_community
                   and (m.role = 'owner' or m.alliance_id is null or (p_alliance is not null and m.alliance_id = p_alliance)));
$$;

-- the kinds of event every server starts with. Add a row here when a new module (Swordland, KvK ...) is built.
create table public.event_types (
  type text primary key,
  default_name text not null
);
alter table public.event_types enable row level security;
create policy event_types_read on public.event_types for select to anon, authenticated using (true);
insert into public.event_types values ('flamedragon', 'Flamedragon');

create or replace function public.is_admin_me() returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin();
$$;

-- create_server(657, 'Server 657', array['VAL','ICE'], 'me@mail.com')
-- returns {ok:true, community_id, slug} or {ok:false, error: not_admin | bad_number | bad_name | bad_alliances | server_exists | no_user}
create or replace function public.create_server(p_number int, p_name text, p_alliances text[], p_owner_email text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid; uid uuid; a text; tags text[] := '{}';
begin
  if not public.is_platform_admin() then return jsonb_build_object('ok', false, 'error', 'not_admin'); end if;
  if p_number is null or p_number < 1 or p_number > 99999 then return jsonb_build_object('ok', false, 'error', 'bad_number'); end if;
  p_name := btrim(coalesce(p_name, ''));
  if char_length(p_name) < 2 or char_length(p_name) > 60 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  foreach a in array coalesce(p_alliances, '{}') loop
    a := upper(btrim(a));
    if a = '' then continue; end if;
    if char_length(a) < 2 or char_length(a) > 8 or a = any(tags) then return jsonb_build_object('ok', false, 'error', 'bad_alliances'); end if;
    tags := tags || a;
  end loop;
  if coalesce(array_length(tags, 1), 0) < 1 or array_length(tags, 1) > 12 then return jsonb_build_object('ok', false, 'error', 'bad_alliances'); end if;
  if exists (select 1 from public.communities where server_number = p_number) then return jsonb_build_object('ok', false, 'error', 'server_exists'); end if;
  if nullif(btrim(coalesce(p_owner_email, '')), '') is not null then
    select id into uid from auth.users where lower(email) = lower(btrim(p_owner_email));
    if uid is null then return jsonb_build_object('ok', false, 'error', 'no_user'); end if;
  end if;

  insert into public.communities (slug, name, server_number) values ('s' || p_number, p_name, p_number) returning id into cid;
  foreach a in array tags loop insert into public.alliances (community_id, tag) values (cid, a); end loop;
  insert into public.events (community_id, type, name, status) select cid, et.type, et.default_name, 'draft' from public.event_types et;
  if uid is not null then insert into public.memberships (user_id, community_id, role) values (uid, cid, 'owner'); end if;
  insert into public.audit_log (community_id, action, detail) values (cid, 'create_server', jsonb_build_object('number', p_number));
  return jsonb_build_object('ok', true, 'community_id', cid, 'slug', 's' || p_number);
end $$;

revoke execute on function public.create_server(int, text, text[], text) from public, anon;
grant execute on function public.create_server(int, text, text[], text) to authenticated;
grant execute on function public.is_admin_me() to authenticated;

-- ===== migrations/005_flamedragon_plan.sql =====
-- 005_flamedragon_plan.sql : plan saving for leadership + one fix.
-- FIX: a player who plays "All the time" is available at teleport time too (the old sheet did the same). 002 treated them as not available.
-- fd_save_plan: replaces the whole plan of an event (rally leaders, who joins which rally in which hour, notes) in ONE transaction.
-- It runs with the caller's rights (row level security) and the triggers of 002 still check every rule.

create or replace function public.fd_ineligible(p_reg uuid, p_hour int) returns text
language plpgsql stable set search_path = '' as $$
declare r public.fd_registrations; part_needs_first boolean;
begin
  select * into r from public.fd_registrations where id = p_reg;
  if not found then return 'x'; end if;
  if exists (select 1 from public.fd_rallies f where f.leader_id = r.id) then return 'l'; end if;
  if r.objective = 'min' then return 'm'; end if;
  if not (r.teleport or r.avail_all) then return 'n'; end if;
  if not (r.avail_all or p_hour = any (r.hours)) then return 'a'; end if;
  select coalesce((e.settings ->> 'partial_needs_first_hour')::boolean, true) into part_needs_first
    from public.events e where e.id = r.event_id;
  if part_needs_first and not r.avail_all and cardinality(r.hours) < 6 and not (1 = any (r.hours)) then return 'f'; end if;
  return '';
end $$;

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
                  'why', case when r.objective = 'min' then 'p' when not (r.teleport or r.avail_all) then 'n' else 't' end) order by r.player_name)
                  from public.fd_registrations r join public.alliances al on al.id = r.alliance_id
                 where r.event_id = p_event and not exists (select 1 from public.fd_rallies f where f.leader_id = r.id)
                   and (r.objective = 'min' or not (r.teleport or r.avail_all)
                        or (public.fd_ineligible(r.id, 1) = 'f' and not exists (select 1 from public.fd_assignments x where x.registration_id = r.id)))), '[]'::jsonb)
  ) into snap;
  insert into public.fd_published (event_id, plan, published_at) values (p_event, snap, now())
    on conflict (event_id) do update set plan = excluded.plan, published_at = excluded.published_at;
  update public.events set status = 'published' where id = p_event;
  insert into public.audit_log (community_id, action, detail) values (ev.community_id, 'fd_publish', jsonb_build_object('event', p_event));
  return snap;
end $$;
revoke all on function public.fd_publish(uuid) from public, anon;
grant execute on function public.fd_publish(uuid) to authenticated;

-- p_rallies: [{"leader": <registration id>, "rule": "any"|"tg8t11", "hours": [1..6]}]   (order = sort order)
-- p_assign : [{"reg": <registration id>, "hour": 1..6, "rally": <registration id of the rally leader>}]
-- p_notes  : {"general": "text", "rallies": {"<leader registration id>": "text"}}
create or replace function public.fd_save_plan(p_event uuid, p_rallies jsonb, p_assign jsonb, p_notes jsonb default '{}'::jsonb) returns void
language plpgsql set search_path = '' as $$
declare ev public.events; r jsonb; a jsonb; n record; rid uuid; txt text; i int := 0;
begin
  select * into ev from public.events where id = p_event and type = 'flamedragon';
  if not found or not public.can_manage(ev.community_id, ev.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_rallies) <> 'array' or jsonb_typeof(p_assign) <> 'array'
     or jsonb_array_length(p_rallies) > 60 or jsonb_array_length(p_assign) > 4000 then raise exception 'fd_bad_plan' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('plan:' || p_event::text, 0));
  delete from public.fd_assignments where event_id = p_event;
  delete from public.fd_notes where event_id = p_event;
  delete from public.fd_rallies where event_id = p_event;
  for r in select * from jsonb_array_elements(p_rallies) loop
    i := i + 1;
    insert into public.fd_rallies (event_id, leader_id, rule, hours, sort)
    values (p_event, (r ->> 'leader')::uuid, coalesce(r ->> 'rule', 'any'),
            coalesce((select array_agg((x #>> '{}')::smallint order by (x #>> '{}')::smallint) from jsonb_array_elements(coalesce(r -> 'hours', '[1,2,3,4,5,6]'::jsonb)) x), '{}'), i);
  end loop;
  for a in select * from jsonb_array_elements(p_assign) loop
    select f.id into rid from public.fd_rallies f where f.event_id = p_event and f.leader_id = (a ->> 'rally')::uuid;
    if rid is null then raise exception 'fd_bad_rally' using errcode = 'P0001'; end if;
    insert into public.fd_assignments (event_id, registration_id, hour, rally_id) values (p_event, (a ->> 'reg')::uuid, (a ->> 'hour')::smallint, rid);
  end loop;
  txt := btrim(coalesce(p_notes ->> 'general', ''));
  if txt <> '' then insert into public.fd_notes (event_id, rally_id, body) values (p_event, null, left(txt, 400)); end if;
  for n in select key, value from jsonb_each_text(coalesce(p_notes -> 'rallies', '{}'::jsonb)) loop
    txt := btrim(coalesce(n.value, ''));
    if txt = '' then continue; end if;
    select f.id into rid from public.fd_rallies f where f.event_id = p_event and f.leader_id = n.key::uuid;
    if rid is not null then insert into public.fd_notes (event_id, rally_id, body) values (p_event, rid, left(txt, 400)); end if;
  end loop;
  insert into public.audit_log (community_id, action, detail) values (ev.community_id, 'fd_save_plan', jsonb_build_object('event', p_event));
end $$;
revoke all on function public.fd_save_plan(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.fd_save_plan(uuid, jsonb, jsonb, jsonb) to authenticated;

-- ===== migrations/006_grants.sql =====
-- 006_grants.sql : table privileges. Row level security (the policies) decides WHICH rows; these grants decide whether a role may touch the table at all.
-- Supabase projects do not hand out table privileges automatically any more, so we state exactly what the public site (anon) and logged-in leadership (authenticated) may do.

grant usage on schema public to anon, authenticated;

-- the public site (not logged in): only what players need to see
grant select on public.communities, public.alliances, public.events, public.event_types, public.fd_published, public.fd_notes to anon;

-- leadership (logged in). The policies still limit them to their own server.
grant select on public.communities, public.alliances, public.events, public.event_types, public.memberships, public.audit_log,
                public.fd_rallies, public.fd_assignments, public.fd_notes, public.fd_published to authenticated;
grant update on public.communities to authenticated;
grant insert, update, delete on public.alliances, public.memberships, public.events to authenticated;
grant insert on public.audit_log to authenticated;
grant insert, update, delete on public.fd_rallies, public.fd_assignments, public.fd_notes to authenticated;
-- registrations: every column EXCEPT edit_token_hash (the secret check of the player's edit key)
grant select (id, event_id, player_name, name_key, alliance_id, avail_all, hours, teleport, objective, troops, created_at, updated_at) on public.fd_registrations to authenticated;
grant delete on public.fd_registrations to authenticated;
grant usage on all sequences in schema public to authenticated;

-- functions used inside the row level security policies and triggers
grant execute on function public.is_owner(uuid), public.can_manage(uuid, uuid), public.is_platform_admin() to anon, authenticated;
grant execute on function public.fd_ineligible(uuid, int) to authenticated;

-- fd_ineligible read the whole registration row (select *), which needs the secret column too. Read only the columns it needs.
create or replace function public.fd_ineligible(p_reg uuid, p_hour int) returns text
language plpgsql stable set search_path = '' as $$
declare r_event uuid; r_obj text; r_tele boolean; r_all boolean; r_hours smallint[]; part_needs_first boolean;
begin
  select event_id, objective, teleport, avail_all, hours into r_event, r_obj, r_tele, r_all, r_hours from public.fd_registrations where id = p_reg;
  if not found then return 'x'; end if;
  if exists (select 1 from public.fd_rallies f where f.leader_id = p_reg) then return 'l'; end if;
  if r_obj = 'min' then return 'm'; end if;
  if not (r_tele or r_all) then return 'n'; end if;
  if not (r_all or p_hour = any (r_hours)) then return 'a'; end if;
  select coalesce((e.settings ->> 'partial_needs_first_hour')::boolean, true) into part_needs_first from public.events e where e.id = r_event;
  if part_needs_first and not r_all and cardinality(r_hours) < 6 and not (1 = any (r_hours)) then return 'f'; end if;
  return '';
end $$;
grant execute on function public.fd_ineligible(uuid, int) to authenticated;

notify pgrst, 'reload schema';

-- ===== migrations/007_swordland.sql =====
-- 007_swordland.sql : Swordland (weekly match of 2 legions) for the new site.
-- One event per week (type 'swordland', for one alliance). Old weeks stay as archive: "start a new week" simply creates the next event.
-- Players answer through sw_signup() (same protections as Flamedragon). Power is typed by leadership and is NEVER public.
-- The teams, buildings, rally leads and notes that leadership builds live in one document per event (sw_state), saved by leadership only.
-- What players may see is a separate snapshot (sw_published) that is checked to contain no power.

alter table public.events drop constraint events_type_check;
alter table public.events add constraint events_type_check check (type in ('flamedragon', 'swordland'));

-- new servers get a draft event for every type that is "auto_create". Swordland is created per alliance by leadership instead.
alter table public.event_types add column auto_create boolean not null default true;
insert into public.event_types (type, default_name, auto_create) values ('swordland', 'Swordland', false);

create or replace function public.create_server(p_number int, p_name text, p_alliances text[], p_owner_email text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid; uid uuid; a text; tags text[] := '{}';
begin
  if not public.is_platform_admin() then return jsonb_build_object('ok', false, 'error', 'not_admin'); end if;
  if p_number is null or p_number < 1 or p_number > 99999 then return jsonb_build_object('ok', false, 'error', 'bad_number'); end if;
  p_name := btrim(coalesce(p_name, ''));
  if char_length(p_name) < 2 or char_length(p_name) > 60 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  foreach a in array coalesce(p_alliances, '{}') loop
    a := upper(btrim(a));
    if a = '' then continue; end if;
    if char_length(a) < 2 or char_length(a) > 8 or a = any(tags) then return jsonb_build_object('ok', false, 'error', 'bad_alliances'); end if;
    tags := tags || a;
  end loop;
  if coalesce(array_length(tags, 1), 0) < 1 or array_length(tags, 1) > 12 then return jsonb_build_object('ok', false, 'error', 'bad_alliances'); end if;
  if exists (select 1 from public.communities where server_number = p_number) then return jsonb_build_object('ok', false, 'error', 'server_exists'); end if;
  if nullif(btrim(coalesce(p_owner_email, '')), '') is not null then
    select id into uid from auth.users where lower(email) = lower(btrim(p_owner_email));
    if uid is null then return jsonb_build_object('ok', false, 'error', 'no_user'); end if;
  end if;

  insert into public.communities (slug, name, server_number) values ('s' || p_number, p_name, p_number) returning id into cid;
  foreach a in array tags loop insert into public.alliances (community_id, tag) values (cid, a); end loop;
  insert into public.events (community_id, type, name, status) select cid, et.type, et.default_name, 'draft' from public.event_types et where et.auto_create;
  if uid is not null then insert into public.memberships (user_id, community_id, role) values (uid, cid, 'owner'); end if;
  insert into public.audit_log (community_id, action, detail) values (cid, 'create_server', jsonb_build_object('number', p_number));
  return jsonb_build_object('ok', true, 'community_id', cid, 'slug', 's' || p_number);
end $$;

-- ---------------------------------------------------------------- tables
create table public.sw_answers (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  player_name text not null check (char_length(player_name) between 2 and 30 and player_name !~ '^[=+@-]'),
  name_key    text not null check (char_length(name_key) between 2 and 60),
  legion      smallint not null check (legion in (0, 1, 2)),                  -- 0 = not present
  tele        smallint check (tele between 1 and 5),                          -- teleport band: 1 "< 5" ... 5 "More than 30"
  squad       bigint not null default 0 check (squad between 0 and 2000000000), -- squad power the player typed (optional)
  edit_token_hash text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (event_id, name_key),
  check ((legion = 0 and tele is null) or (legion > 0 and tele is not null))
);
alter table public.sw_answers enable row level security;
create policy sw_answers_manage on public.sw_answers for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

-- power of each player, typed by leadership, kept from week to week (per server and alliance). Never public.
create table public.sw_power (
  id           uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  alliance_id  uuid references public.alliances(id) on delete cascade,
  name_key     text not null check (char_length(name_key) between 2 and 60),
  player_name  text not null check (char_length(player_name) between 2 and 30),
  power        bigint not null check (power between 0 and 100000000000),
  updated_at   timestamptz not null default now(),
  unique nulls not distinct (community_id, alliance_id, name_key)
);
alter table public.sw_power enable row level security;
create policy sw_power_manage on public.sw_power for all to authenticated
  using (public.can_manage(community_id, alliance_id)) with check (public.can_manage(community_id, alliance_id));

-- the working document of leadership (teams, leads, buildings, notes)
create table public.sw_state (
  event_id   uuid primary key references public.events(id) on delete cascade,
  state      jsonb not null default '{}'::jsonb check (pg_column_size(state) < 400000),
  updated_at timestamptz not null default now()
);
alter table public.sw_state enable row level security;
create policy sw_state_manage on public.sw_state for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

-- what players see (no power)
create table public.sw_published (
  event_id     uuid primary key references public.events(id) on delete cascade,
  snapshot     jsonb not null check (pg_column_size(snapshot) < 400000),
  published_at timestamptz not null default now()
);
alter table public.sw_published enable row level security;
create policy sw_published_read on public.sw_published for select to anon, authenticated using (true);

-- ---------------------------------------------------------------- privileges (see 006)
grant select (id, event_id, player_name, name_key, legion, tele, squad, created_at, updated_at) on public.sw_answers to authenticated;
grant delete on public.sw_answers to authenticated;
grant select, insert, update, delete on public.sw_power, public.sw_state to authenticated;
grant select on public.sw_published to anon, authenticated;

-- ---------------------------------------------------------------- players answer
-- p_legion: 0 = not present, 1 or 2. p_tele: 1..5. p_squad: optional number (the page turns "12.5m" into 12500000).
-- p_prev: previous in-game name (only if the player renamed): the old answer is replaced. Changing an answer needs the edit token.
create or replace function public.sw_signup(
  p_event uuid, p_name text, p_prev text, p_legion int, p_tele int, p_squad bigint,
  p_token text default null, p_hp text default '', p_ms int default 0
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  ev public.events; nm text; k text; pk text; ex public.sw_answers; old public.sw_answers; tok text; ip text; hdr text; ty text; sq bigint := coalesce(p_squad, 0);
begin
  select * into ev from public.events where id = p_event and type = 'swordland';
  if not found or ev.status <> 'open' or (ev.opens_at is not null and now() < ev.opens_at) or (ev.closes_at is not null and now() >= ev.closes_at) then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', true, 'token', 'x'); end if;
  if coalesce(p_ms, 0) < 1200 then return jsonb_build_object('ok', false, 'error', 'too_fast'); end if;

  begin hdr := current_setting('request.headers', true); exception when others then hdr := null; end;
  ip := coalesce(nullif(split_part(coalesce((nullif(hdr, '')::json) ->> 'x-forwarded-for', ''), ',', 1), ''), 'unknown');
  if not public.fd_hit('g:' || p_event, 60, 120) or not public.fd_hit('ip:' || p_event || ':' || encode(sha256(convert_to(ip, 'utf8')), 'hex'), 600, 30) then
    return jsonb_build_object('ok', false, 'error', 'busy');
  end if;

  nm := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  if char_length(nm) not between 2 and 30 or nm ~ '^[=+@-]' or nm ~ '[[:cntrl:]<>"`\\]' or nm ~* 'https?:|www\.|\.(com|net|org|gg|io)\M' then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;
  k := public.fd_name_key(nm);
  if char_length(k) < 2 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  if not public.fd_hit('n:' || p_event || ':' || k, 600, 6) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;

  if p_legion is null or p_legion not in (0, 1, 2) then return jsonb_build_object('ok', false, 'error', 'bad_legion'); end if;
  if p_legion > 0 then
    ty := ev.settings -> 'types' ->> (p_legion - 1);
    if ty = 'Not playing' then return jsonb_build_object('ok', false, 'error', 'bad_legion'); end if;
    if p_tele is null or p_tele not between 1 and 5 then return jsonb_build_object('ok', false, 'error', 'bad_tele'); end if;
    if sq < 0 or sq > 2000000000 then return jsonb_build_object('ok', false, 'error', 'bad_squad'); end if;
  else
    p_tele := null; sq := 0;
  end if;

  select * into ex from public.sw_answers where event_id = p_event and name_key = k;
  if found then
    if p_token is null or ex.edit_token_hash is null or ex.edit_token_hash <> encode(sha256(convert_to(p_token, 'utf8')), 'hex') then
      return jsonb_build_object('ok', false, 'error', 'name_taken');
    end if;
    update public.sw_answers set player_name = nm, legion = p_legion, tele = p_tele, squad = sq, updated_at = now() where id = ex.id;
    return jsonb_build_object('ok', true, 'token', p_token, 'updated', true);
  end if;

  -- renamed player: the answer under the old name moves to the new name (needs the same edit token)
  pk := public.fd_name_key(btrim(coalesce(p_prev, '')));
  if char_length(pk) >= 2 and pk <> k then
    select * into old from public.sw_answers where event_id = p_event and name_key = pk;
    if found then
      if p_token is null or old.edit_token_hash is null or old.edit_token_hash <> encode(sha256(convert_to(p_token, 'utf8')), 'hex') then
        return jsonb_build_object('ok', false, 'error', 'name_taken');
      end if;
      update public.sw_answers set player_name = nm, name_key = k, legion = p_legion, tele = p_tele, squad = sq, updated_at = now() where id = old.id;
      return jsonb_build_object('ok', true, 'token', p_token, 'updated', true);
    end if;
  end if;

  if (select count(*) from public.sw_answers where event_id = p_event) >= 300 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  if not public.fd_hit('new:' || p_event, 600, 40) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  begin
    insert into public.sw_answers (event_id, player_name, name_key, legion, tele, squad, edit_token_hash)
    values (p_event, nm, k, p_legion, p_tele, sq, encode(sha256(convert_to(tok, 'utf8')), 'hex'));
  exception when unique_violation then return jsonb_build_object('ok', false, 'error', 'name_taken');
  end;
  return jsonb_build_object('ok', true, 'token', tok, 'updated', false);
end $$;

create or replace function public.sw_my_answer(p_event uuid, p_name text, p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.sw_answers;
begin
  select * into r from public.sw_answers where event_id = p_event and name_key = public.fd_name_key(btrim(coalesce(p_name, '')));
  if not found or p_token is null or r.edit_token_hash is null or r.edit_token_hash <> encode(sha256(convert_to(p_token, 'utf8')), 'hex') then
    return jsonb_build_object('ok', false);
  end if;
  return jsonb_build_object('ok', true, 'name', r.player_name, 'legion', r.legion, 'tele', r.tele, 'squad', r.squad);
end $$;

revoke all on function public.sw_signup(uuid, text, text, int, int, bigint, text, text, int) from public;
revoke all on function public.sw_my_answer(uuid, text, text) from public;
grant execute on function public.sw_signup(uuid, text, text, int, int, bigint, text, text, int) to anon, authenticated;
grant execute on function public.sw_my_answer(uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------- publish
-- The snapshot is built by the leadership screen. The database refuses it if it mentions power, and only leadership of the event may publish.
create or replace function public.sw_publish(p_event uuid, p_snapshot jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare ev public.events;
begin
  select * into ev from public.events where id = p_event and type = 'swordland';
  if not found or not public.can_manage(ev.community_id, ev.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' or position('power' in lower(p_snapshot::text)) > 0 then raise exception 'sw_bad_snapshot' using errcode = 'P0001'; end if;
  insert into public.sw_published (event_id, snapshot, published_at) values (p_event, p_snapshot, now())
    on conflict (event_id) do update set snapshot = excluded.snapshot, published_at = now();
  update public.events set status = 'published', updated_at = now() where id = p_event;
  insert into public.audit_log (community_id, action, detail) values (ev.community_id, 'sw_publish', jsonb_build_object('event', p_event));
end $$;

create or replace function public.sw_unpublish(p_event uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare ev public.events;
begin
  select * into ev from public.events where id = p_event and type = 'swordland';
  if not found or not public.can_manage(ev.community_id, ev.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.sw_published where event_id = p_event;
  update public.events set status = 'closed', updated_at = now() where id = p_event;
end $$;
revoke all on function public.sw_publish(uuid, jsonb), public.sw_unpublish(uuid) from public, anon;
grant execute on function public.sw_publish(uuid, jsonb), public.sw_unpublish(uuid) to authenticated;

notify pgrst, 'reload schema';

-- ===== migrations/008_buffs.sql =====
-- 008_buffs.sql : Buffs. Every alliance (or group of alliances that share the buffs) sets its own rules:
-- how many players get buffs per week, a poll or names written by leadership, when the poll opens and closes, who sees the chosen players,
-- how many weeks a player must rest after receiving a buff, and to which alliance each player travels.
-- Tables: bf_groups (the rules), bf_rounds (one per group and week), bf_votes (poll), bf_picks (chosen players + whether they travelled).
-- A buff counts when the player is marked "travelled". "missed" = chosen but did not travel (tracked, does not block).

-- "now" is a function only so that the tests can pretend it is another day
create or replace function public.bf_now() returns timestamptz language sql stable set search_path = '' as $$ select now() $$;
create or replace function public.bf_monday(p_at timestamptz) returns date language sql immutable set search_path = '' as $$ select (date_trunc('week', p_at at time zone 'utc'))::date $$;

-- the settings are checked here, whatever the screen sends
create or replace function public.bf_settings_ok(s jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
declare p jsonb := coalesce(s -> 'poll', '{}'::jsonb);
begin
  if jsonb_typeof(s) <> 'object' then return false; end if;
  if s ? 'slots_normal' and (jsonb_typeof(s -> 'slots_normal') <> 'number' or (s ->> 'slots_normal')::numeric not between 0 and 30) then return false; end if;
  if s ? 'slots_busy' and (jsonb_typeof(s -> 'slots_busy') <> 'number' or (s ->> 'slots_busy')::numeric not between 0 and 30) then return false; end if;
  if s ? 'rest_weeks' and (jsonb_typeof(s -> 'rest_weeks') <> 'number' or (s ->> 'rest_weeks')::numeric not between 0 and 52) then return false; end if;
  if s ? 'mode' and (s ->> 'mode') not in ('poll', 'manual') then return false; end if;
  if s ? 'visibility' and (s ->> 'visibility') not in ('public', 'leaders') then return false; end if;
  if s ? 'destinations' and jsonb_typeof(s -> 'destinations') <> 'boolean' then return false; end if;
  if jsonb_typeof(p) <> 'object' then return false; end if;
  if p ? 'auto' and jsonb_typeof(p -> 'auto') <> 'boolean' then return false; end if;
  if p ? 'close_when_full' and jsonb_typeof(p -> 'close_when_full') <> 'boolean' then return false; end if;
  if p ? 'open_dow' and (jsonb_typeof(p -> 'open_dow') <> 'number' or (p ->> 'open_dow')::numeric not between 1 and 7) then return false; end if;
  if p ? 'close_dow' and (jsonb_typeof(p -> 'close_dow') <> 'number' or (p ->> 'close_dow')::numeric not between 1 and 7) then return false; end if;
  if p ? 'open_time' and (p ->> 'open_time') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then return false; end if;
  if p ? 'close_time' and (p ->> 'close_time') !~ '^([01][0-9]|2[0-3]):[0-5][0-9]$' then return false; end if;
  if p ? 'votes_normal' and (jsonb_typeof(p -> 'votes_normal') <> 'number' or (p ->> 'votes_normal')::numeric not between 1 and 200) then return false; end if;
  if p ? 'votes_busy' and (jsonb_typeof(p -> 'votes_busy') <> 'number' or (p ->> 'votes_busy')::numeric not between 1 and 200) then return false; end if;
  return true;
end $$;

create table public.bf_groups (
  id            uuid primary key default gen_random_uuid(),
  community_id  uuid not null references public.communities(id) on delete cascade,
  name          text not null check (char_length(name) between 2 and 60),
  alliance_ids  uuid[] not null check (cardinality(alliance_ids) between 1 and 12),
  settings      jsonb not null default '{}'::jsonb check (pg_column_size(settings) < 4000 and public.bf_settings_ok(settings)),
  created_at    timestamptz not null default now()
);
create or replace function public.bf_groups_check() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(distinct a) from unnest(new.alliance_ids) a) <> cardinality(new.alliance_ids)
     or (select count(*) from public.alliances where community_id = new.community_id and id = any(new.alliance_ids)) <> cardinality(new.alliance_ids) then
    raise exception 'bf_bad_alliances' using errcode = 'P0001';
  end if;
  return new;
end $$;
create trigger bf_groups_check before insert or update on public.bf_groups for each row execute function public.bf_groups_check();

create table public.bf_rounds (
  id          uuid primary key default gen_random_uuid(),
  group_id    uuid not null references public.bf_groups(id) on delete cascade,
  week_start  date not null check (extract(isodow from week_start) = 1),
  week_type   text not null default 'normal' check (week_type in ('normal', 'busy', 'none')),
  hand_state  text check (hand_state in ('open', 'closed')),          -- leadership opened or closed the poll by hand (null = follow the rules)
  rule_all    boolean not null default false,                         -- rest rule switched off for this week
  rule_allow  text[] not null default '{}' check (cardinality(rule_allow) <= 100),
  created_at  timestamptz not null default now(),
  unique (group_id, week_start)
);

create table public.bf_votes (
  id          uuid primary key default gen_random_uuid(),
  round_id    uuid not null references public.bf_rounds(id) on delete cascade,
  player_name text not null check (char_length(player_name) between 1 and 40),
  name_key    text not null,
  voted_at    timestamptz not null default now(),
  unique (round_id, name_key)
);
create table public.bf_picks (
  id            uuid primary key default gen_random_uuid(),
  round_id      uuid not null references public.bf_rounds(id) on delete cascade,
  player_name   text not null check (char_length(player_name) between 1 and 40),
  name_key      text not null,
  dest_alliance_id uuid references public.alliances(id) on delete set null,
  status        text not null default 'planned' check (status in ('planned', 'travelled', 'missed')),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  unique (round_id, name_key)
);
create or replace function public.bf_name_clean() returns trigger language plpgsql set search_path = '' as $$
begin
  new.player_name := btrim(regexp_replace(regexp_replace(new.player_name, '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g'));
  new.name_key := public.fd_name_key(new.player_name);
  if char_length(new.player_name) < 1 or char_length(new.name_key) < 1 then raise exception 'bf_bad_name' using errcode = 'P0001'; end if;
  return new;
end $$;
create trigger bf_votes_clean before insert or update of player_name on public.bf_votes for each row execute function public.bf_name_clean();
create trigger bf_picks_clean before insert or update of player_name on public.bf_picks for each row execute function public.bf_name_clean();
create or replace function public.bf_touch() returns trigger language plpgsql set search_path = '' as $$ begin new.updated_at := now(); return new; end $$;
create trigger bf_picks_touch before update on public.bf_picks for each row execute function public.bf_touch();
create index bf_picks_key on public.bf_picks (name_key);
create index bf_votes_round on public.bf_votes (round_id);

-- ---------------------------------------------------------------- who may do what
create or replace function public.bf_can_manage_group(p_group uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bf_groups g where g.id = p_group and public.can_manage(g.community_id, null))
$$;
create or replace function public.bf_can_manage_round(p_round uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bf_rounds r join public.bf_groups g on g.id = r.group_id where r.id = p_round and public.can_manage(g.community_id, null))
$$;
create or replace function public.bf_picks_public(p_round uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bf_rounds r join public.bf_groups g on g.id = r.group_id where r.id = p_round and coalesce(g.settings ->> 'visibility', 'public') = 'public')
$$;

alter table public.bf_groups enable row level security;
alter table public.bf_rounds enable row level security;
alter table public.bf_votes  enable row level security;
alter table public.bf_picks  enable row level security;
create policy bf_groups_read   on public.bf_groups for select to anon, authenticated using (true);
create policy bf_groups_manage on public.bf_groups for all to authenticated using (public.can_manage(community_id, null)) with check (public.can_manage(community_id, null));
create policy bf_rounds_read   on public.bf_rounds for select to anon, authenticated using (true);
create policy bf_rounds_manage on public.bf_rounds for update to authenticated using (public.bf_can_manage_group(group_id)) with check (public.bf_can_manage_group(group_id));
create policy bf_votes_read    on public.bf_votes for select to anon, authenticated using (true);
create policy bf_votes_manage  on public.bf_votes for all to authenticated using (public.bf_can_manage_round(round_id)) with check (public.bf_can_manage_round(round_id));
create policy bf_picks_read_public on public.bf_picks for select to anon using (public.bf_picks_public(round_id));
create policy bf_picks_read    on public.bf_picks for select to authenticated using (public.bf_can_manage_round(round_id) or public.bf_picks_public(round_id));
create policy bf_picks_manage  on public.bf_picks for all to authenticated using (public.bf_can_manage_round(round_id)) with check (public.bf_can_manage_round(round_id));

grant select on public.bf_groups, public.bf_votes to anon;
grant select (id, group_id, week_start, week_type, hand_state, created_at) on public.bf_rounds to anon;
grant select (id, round_id, player_name, name_key, dest_alliance_id) on public.bf_picks to anon;
grant select on public.bf_groups, public.bf_rounds, public.bf_votes, public.bf_picks to authenticated;
grant insert, update, delete on public.bf_groups to authenticated;
grant update (week_type, hand_state, rule_all, rule_allow) on public.bf_rounds to authenticated;
grant update (player_name), delete on public.bf_votes to authenticated;
grant insert, update, delete on public.bf_picks to authenticated;
grant execute on function public.bf_can_manage_group(uuid), public.bf_can_manage_round(uuid), public.bf_picks_public(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- the week and the poll
-- The round of a week is created the first time somebody needs it. p_week = null means the current week (anybody); another week is for leadership (history).
create or replace function public.bf_round_ensure(p_group uuid, p_week date default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare g public.bf_groups; wk date; rid uuid; wt text;
begin
  select * into g from public.bf_groups where id = p_group;
  if not found then return null; end if;
  if p_week is null then wk := public.bf_monday(public.bf_now());
  else
    if not public.can_manage(g.community_id, null) then raise exception 'not_allowed' using errcode = '42501'; end if;
    wk := public.bf_monday(p_week::timestamptz);
  end if;
  select id into rid from public.bf_rounds where group_id = p_group and week_start = wk;
  if rid is not null then return rid; end if;
  select week_type into wt from public.bf_rounds where group_id = p_group and week_start < wk order by week_start desc limit 1;     -- the week type stays until changed
  insert into public.bf_rounds (group_id, week_start, week_type) values (p_group, wk, coalesce(wt, 'normal')) on conflict (group_id, week_start) do nothing returning id into rid;
  if rid is null then select id into rid from public.bf_rounds where group_id = p_group and week_start = wk; end if;
  return rid;
end $$;

-- is the poll open, and why not. The page and bf_vote use the same answer.
create or replace function public.bf_status(p_round uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
declare r public.bf_rounds; g public.bf_groups; s jsonb; p jsonb; mode text; auto boolean; slots int; lim int; cnt int; now_ts timestamptz := public.bf_now();
  opens timestamptz; closes timestamptz; reason text := 'open'; isopen boolean := true;
begin
  select * into r from public.bf_rounds where id = p_round;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_poll'); end if;
  select * into g from public.bf_groups where id = r.group_id;
  s := g.settings; p := coalesce(s -> 'poll', '{}'::jsonb);
  mode := coalesce(s ->> 'mode', 'poll'); auto := coalesce((p ->> 'auto')::boolean, true);
  slots := case r.week_type when 'busy' then coalesce((s ->> 'slots_busy')::int, (s ->> 'slots_normal')::int, 5) when 'none' then 0 else coalesce((s ->> 'slots_normal')::int, 3) end;
  lim := case r.week_type when 'busy' then coalesce((p ->> 'votes_busy')::int, 5) else coalesce((p ->> 'votes_normal')::int, 7) end;
  select count(*) into cnt from public.bf_votes where round_id = p_round;
  opens := ((r.week_start::timestamp + (coalesce((p ->> 'open_dow')::int, 1) - 1) * interval '1 day' + coalesce(p ->> 'open_time', '00:00')::time) at time zone 'utc');
  closes := ((r.week_start::timestamp + (coalesce((p ->> 'close_dow')::int, 5) - 1) * interval '1 day' + coalesce(p ->> 'close_time', '01:00')::time) at time zone 'utc');
  if r.week_type = 'none' then isopen := false; reason := 'none';
  elsif r.week_start <> public.bf_monday(now_ts) then isopen := false; reason := 'past';
  elsif mode <> 'poll' then isopen := false; reason := 'manual';
  elsif r.hand_state = 'closed' then isopen := false; reason := 'hand_closed';
  elsif r.hand_state = 'open' then isopen := true;
  elsif not auto then isopen := false; reason := 'hand_closed';
  elsif now_ts < opens then isopen := false; reason := 'not_yet';
  elsif now_ts >= closes then isopen := false; reason := 'window_closed';
  end if;
  if isopen and coalesce((p ->> 'close_when_full')::boolean, true) and cnt >= lim then isopen := false; reason := 'full'; end if;
  return jsonb_build_object('ok', true, 'open', isopen, 'reason', reason, 'count', cnt, 'limit', lim, 'slots', slots, 'week_type', r.week_type, 'week_start', r.week_start,
    'opens_at', case when auto and r.hand_state is null then opens end, 'closes_at', case when auto and r.hand_state is null then closes end,
    'mode', mode, 'visibility', coalesce(s ->> 'visibility', 'public'), 'rest_weeks', coalesce((s ->> 'rest_weeks')::int, 1));
end $$;

create or replace function public.bf_vote(p_round uuid, p_name text, p_hp text default '', p_ms int default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.bf_rounds; g public.bf_groups; st jsonb; nm text; k text; rest int; ip text; hdr text;
begin
  select * into r from public.bf_rounds where id = p_round;
  if not found then return jsonb_build_object('ok', false, 'error', 'no_poll'); end if;
  select * into g from public.bf_groups where id = r.group_id;
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', true); end if;
  if coalesce(p_ms, 0) < 800 then return jsonb_build_object('ok', false, 'error', 'too_fast'); end if;
  begin hdr := current_setting('request.headers', true); exception when others then hdr := null; end;
  ip := coalesce(nullif(split_part(coalesce((nullif(hdr, '')::json) ->> 'x-forwarded-for', ''), ',', 1), ''), 'unknown');
  if not public.fd_hit('bg:' || p_round, 60, 120) or not public.fd_hit('bi:' || p_round || ':' || encode(sha256(convert_to(ip, 'utf8')), 'hex'), 600, 40) then
    return jsonb_build_object('ok', false, 'error', 'busy');
  end if;
  nm := btrim(regexp_replace(regexp_replace(coalesce(p_name, ''), '[[:cntrl:]]', ' ', 'g'), '\s+', ' ', 'g'));
  if nm = '' or nm ~ '^[=+@-]' then return jsonb_build_object('ok', false, 'error', 'empty'); end if;
  if char_length(nm) > 40 then return jsonb_build_object('ok', false, 'error', 'too_long'); end if;
  k := public.fd_name_key(nm);
  if k = '' then return jsonb_build_object('ok', false, 'error', 'empty'); end if;

  perform pg_advisory_xact_lock(hashtext(p_round::text));
  st := public.bf_status(p_round);
  if exists (select 1 from public.bf_votes where round_id = p_round and name_key = k) then return jsonb_build_object('ok', true, 'duplicate', true); end if;
  if not (st ->> 'open')::boolean then
    return jsonb_build_object('ok', false, 'error', case st ->> 'reason' when 'full' then 'full' when 'none' then 'none' else 'closed' end);
  end if;
  rest := coalesce((g.settings ->> 'rest_weeks')::int, 1);
  if rest > 0 and not r.rule_all and not (k = any(r.rule_allow)) and exists (
       select 1 from public.bf_picks pk join public.bf_rounds rr on rr.id = pk.round_id
       where rr.group_id = r.group_id and pk.name_key = k and pk.status = 'travelled' and rr.week_start < r.week_start and rr.week_start >= r.week_start - rest * 7) then
    return jsonb_build_object('ok', false, 'error', 'not_eligible');
  end if;
  insert into public.bf_votes (round_id, player_name, name_key) values (p_round, nm, k);
  return jsonb_build_object('ok', true, 'count', (select count(*) from public.bf_votes where round_id = p_round));
end $$;

-- leadership: replaces the chosen players of a week. p_picks = [{"name":..,"dest":alliance id or null,"status":"planned|travelled|missed"}]
create or replace function public.bf_save_picks(p_round uuid, p_picks jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.bf_rounds; g public.bf_groups; st jsonb; x jsonb; n int := 0; dest uuid; stat text; slots int; seen text[] := '{}'; k text;
begin
  select * into r from public.bf_rounds where id = p_round;
  if not found or not public.bf_can_manage_round(p_round) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into g from public.bf_groups where id = r.group_id;
  if jsonb_typeof(p_picks) <> 'array' then return jsonb_build_object('ok', false, 'error', 'bad_picks'); end if;
  slots := (public.bf_status(p_round) ->> 'slots')::int;
  if jsonb_array_length(p_picks) > slots then return jsonb_build_object('ok', false, 'error', 'too_many', 'limit', slots); end if;
  for x in select * from jsonb_array_elements(p_picks) loop
    k := public.fd_name_key(btrim(coalesce(x ->> 'name', '')));
    if k = '' or k = any(seen) then return jsonb_build_object('ok', false, 'error', 'bad_picks'); end if;
    seen := seen || k;
  end loop;
  delete from public.bf_picks where round_id = p_round;
  for x in select * from jsonb_array_elements(p_picks) loop
    dest := null;
    begin dest := (x ->> 'dest')::uuid; exception when others then dest := null; end;
    if dest is not null and not (dest = any(g.alliance_ids)) then dest := null; end if;
    stat := coalesce(x ->> 'status', 'planned'); if stat not in ('planned', 'travelled', 'missed') then stat := 'planned'; end if;
    insert into public.bf_picks (round_id, player_name, dest_alliance_id, status) values (p_round, x ->> 'name', dest, stat);
    n := n + 1;
  end loop;
  return jsonb_build_object('ok', true, 'count', n);
end $$;

revoke all on function public.bf_round_ensure(uuid, date), public.bf_status(uuid), public.bf_vote(uuid, text, text, int), public.bf_save_picks(uuid, jsonb) from public;
grant execute on function public.bf_round_ensure(uuid, date), public.bf_status(uuid), public.bf_vote(uuid, text, text, int) to anon, authenticated;
grant execute on function public.bf_save_picks(uuid, jsonb) to authenticated;

notify pgrst, 'reload schema';

-- ===== migrations/009_leaders.sql =====
-- 009_leaders.sql : leadership accounts by IN-GAME NAME (nobody has to share an email).
-- A leader logs in with the in-game name AND the server number (the same name can exist on two servers). Behind the scenes the account has a made-up address:
-- <name>.s<server>@<hub_user_domain()>. No mail is ever sent to it.
-- The owner of a server creates the account from the site (leader_add below makes the login account itself: the sign-up service would refuse a made-up address),
-- gives a temporary password, and the person must choose their own at the first login.
-- Nothing here needs a secret key. Passwords are stored only as bcrypt hashes. Public sign-ups can stay switched OFF in Supabase.
create extension if not exists pgcrypto with schema extensions;

-- the made-up domain. To change it, replace the text below (and only before the first account is made).
create or replace function public.hub_user_domain() returns text language sql immutable set search_path = '' as $$ select 'players.kingshot-hub.app'::text $$;

-- name + server -> login address. Plain a-z0-9 names stay readable; names with other characters (Thai, Chinese, accents...) become u_<hex>.
drop function if exists public.hub_login_email(text);
create or replace function public.hub_login_email(p_name text, p_server int) returns text language plpgsql immutable set search_path = '' as $$
declare k text := public.fd_name_key(coalesce(p_name, '')); sv text := '.s' || coalesce(p_server, 0)::text;
begin
  if k = '' then return null; end if;
  if k ~ '^[a-z0-9]{1,40}$' then return k || sv || '@' || public.hub_user_domain(); end if;
  return 'u_' || encode(convert_to(k, 'utf8'), 'hex') || sv || '@' || public.hub_user_domain();
end $$;

-- who the in-game-name accounts are (nobody can read this table directly)
drop table if exists public.hub_users cascade;          -- (only holds the names of test accounts; safe to run again)
create table public.hub_users (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  username     text not null check (char_length(username) between 2 and 30),
  username_key text not null,
  server_number int,
  created_in   uuid references public.communities(id) on delete set null,
  created_at   timestamptz not null default now()
);
alter table public.hub_users enable row level security;
revoke all on public.hub_users from anon, authenticated;

-- list of the people with access to one server (owner only)
create or replace function public.leader_list(p_community uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner(p_community) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', coalesce(h.username, u.email), 'by_name', h.user_id is not null, 'role', m.role,
                    'alliance_id', m.alliance_id, 'me', m.user_id = (select auth.uid()), 'created_at', m.created_at) order by m.role, coalesce(h.username, u.email))
                   from public.memberships m join auth.users u on u.id = m.user_id left join public.hub_users h on h.user_id = m.user_id
                   where m.community_id = p_community), '[]'::jsonb);
end $$;

-- give an existing login account access to this server. The account must exist already (the site makes it first, with the sign-up service).
drop function if exists public.leader_add(uuid, text, uuid, text);
-- Gives access to a name account. If the account does not exist and a temporary password is given, the account is created here (created = true).
create or replace function public.leader_add(p_community uuid, p_name text, p_alliance uuid, p_role text default 'leader', p_password text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); uid uuid; mid uuid; em text; made boolean := false;
begin
  if not public.is_owner(p_community) then raise exception 'not_allowed' using errcode = '42501'; end if;
  em := public.hub_login_email(p_name, (select server_number from public.communities where id = p_community));
  if em is null or char_length(nm) < 2 or char_length(nm) > 30 or nm ~ '[[:cntrl:]]' then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  if p_role not in ('leader', 'owner') then return jsonb_build_object('ok', false, 'error', 'bad_role'); end if;
  if p_alliance is not null and not exists (select 1 from public.alliances where id = p_alliance and community_id = p_community) then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;
  if p_role = 'owner' then p_alliance := null; end if;
  select id into uid from auth.users where lower(email) = em;
  if uid is null then
    if p_password is null then return jsonb_build_object('ok', false, 'error', 'no_user'); end if;
    if char_length(p_password) < 8 or char_length(p_password) > 72 then return jsonb_build_object('ok', false, 'error', 'bad_password'); end if;
    uid := gen_random_uuid(); made := true;
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change, email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em, extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('name', nm, 'must_change', true), now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true, 'phone_verified', false), 'email', uid::text, now(), now(), now());
  end if;
  insert into public.hub_users (user_id, username, username_key, server_number, created_in) values (uid, nm, public.fd_name_key(nm), (select server_number from public.communities where id = p_community), p_community) on conflict (user_id) do nothing;
  insert into public.memberships (user_id, community_id, alliance_id, role) values (uid, p_community, p_alliance, p_role)
    on conflict (user_id, community_id, alliance_id) do update set role = excluded.role returning id into mid;
  insert into public.audit_log (community_id, action, detail) values (p_community, 'leader_add', jsonb_build_object('name', nm, 'role', p_role));
  return jsonb_build_object('ok', true, 'membership_id', mid, 'created', made);
end $$;

-- change the access or role of somebody
create or replace function public.leader_set(p_membership uuid, p_alliance uuid, p_role text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  select * into m from public.memberships where id = p_membership;
  if not found or not public.is_owner(m.community_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_role not in ('leader', 'owner') then return jsonb_build_object('ok', false, 'error', 'bad_role'); end if;
  if p_alliance is not null and not exists (select 1 from public.alliances where id = p_alliance and community_id = m.community_id) then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;
  if p_role = 'owner' then p_alliance := null; end if;
  if m.role = 'owner' and p_role <> 'owner' and (select count(*) from public.memberships where community_id = m.community_id and role = 'owner') < 2 and not public.is_platform_admin() then
    return jsonb_build_object('ok', false, 'error', 'last_owner');
  end if;
  if exists (select 1 from public.memberships where community_id = m.community_id and user_id = m.user_id and alliance_id is not distinct from p_alliance and id <> m.id) then
    return jsonb_build_object('ok', false, 'error', 'duplicate');
  end if;
  update public.memberships set alliance_id = p_alliance, role = p_role where id = m.id;
  insert into public.audit_log (community_id, action, detail) values (m.community_id, 'leader_set', jsonb_build_object('membership', m.id, 'role', p_role));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.leader_remove(p_membership uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  select * into m from public.memberships where id = p_membership;
  if not found or not public.is_owner(m.community_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if m.role = 'owner' and (select count(*) from public.memberships where community_id = m.community_id and role = 'owner') < 2 and not public.is_platform_admin() then
    return jsonb_build_object('ok', false, 'error', 'last_owner');
  end if;
  delete from public.memberships where id = m.id;
  insert into public.audit_log (community_id, action, detail) values (m.community_id, 'leader_remove', jsonb_build_object('membership', m.id));
  return jsonb_build_object('ok', true);
end $$;

-- a new temporary password for somebody who forgot theirs. Only for in-game-name accounts that belong to this server alone
-- (an account that also leads another server could be taken over otherwise). The person must choose a new password at the next login.
create or replace function public.leader_reset_password(p_membership uuid, p_password text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  select * into m from public.memberships where id = p_membership;
  if not found or not public.is_owner(m.community_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if m.user_id = (select auth.uid()) then return jsonb_build_object('ok', false, 'error', 'self'); end if;
  if char_length(coalesce(p_password, '')) < 8 or char_length(p_password) > 72 then return jsonb_build_object('ok', false, 'error', 'bad_password'); end if;
  if not exists (select 1 from public.hub_users where user_id = m.user_id) then return jsonb_build_object('ok', false, 'error', 'not_by_name'); end if;
  if exists (select 1 from public.memberships where user_id = m.user_id and community_id <> m.community_id) then return jsonb_build_object('ok', false, 'error', 'other_server'); end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
         raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"must_change": true}'::jsonb where id = m.user_id;
  begin delete from auth.sessions where user_id = m.user_id; exception when undefined_table then null; end;     -- logs the old sessions out
  insert into public.audit_log (community_id, action, detail) values (m.community_id, 'leader_reset', jsonb_build_object('membership', m.id));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.leader_list(uuid), public.leader_add(uuid, text, uuid, text, text), public.leader_set(uuid, uuid, text), public.leader_remove(uuid), public.leader_reset_password(uuid, text) from public, anon;
grant execute on function public.leader_list(uuid), public.leader_add(uuid, text, uuid, text, text), public.leader_set(uuid, uuid, text), public.leader_remove(uuid), public.leader_reset_password(uuid, text) to authenticated;
grant execute on function public.hub_user_domain(), public.hub_login_email(text, int) to anon, authenticated;

notify pgrst, 'reload schema';

-- ===== migrations/010_schedule.sql =====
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

-- ===== migrations/011_alliance_codes.sql =====
-- 011_alliance_codes.sql : an access code for each alliance. Swordland and Buffs (and the Guide later) of an alliance are for its members only.
-- How it works, without any player account:
--   * leadership of an alliance sets a code (ac_set). Only a bcrypt hash is stored.
--   * a player types the code once (ac_login). If it is right, the database gives back a signed token (made with a secret that only the database knows).
--   * the browser sends its tokens in the request header "x-alliance-codes" with every call. The database rules (RLS) and the player functions look at that header.
--   * changing or removing the code makes all old tokens useless.
-- An alliance with NO code stays open, so nothing breaks before a code is set.
-- Shared on the whole server (no code needed): Schedule, Flamedragon, KvK, Rally Countdown.
create extension if not exists pgcrypto with schema extensions;

create table public.alliance_codes (
  alliance_id uuid primary key references public.alliances(id) on delete cascade,
  code_hash   text not null,
  version     int not null default 1,
  updated_at  timestamptz not null default now()
);
create table public.hub_secrets (name text primary key, value text not null);
alter table public.alliance_codes enable row level security;
alter table public.hub_secrets enable row level security;
revoke all on public.alliance_codes, public.hub_secrets from anon, authenticated;
insert into public.hub_secrets (name, value) values ('ac_hmac', encode(extensions.gen_random_bytes(32), 'hex')) on conflict do nothing;

-- is this token good for this alliance?
create or replace function public.ac_token_ok(p_alliance uuid, p_tok text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare parts text[] := string_to_array(coalesce(p_tok, ''), '.'); ver int; ex bigint; cur int; sec text;
begin
  if array_length(parts, 1) <> 4 or parts[1] <> p_alliance::text then return false; end if;
  begin ver := parts[2]::int; ex := parts[3]::bigint; exception when others then return false; end;
  if ex < extract(epoch from now()) then return false; end if;
  select version into cur from public.alliance_codes where alliance_id = p_alliance;
  if cur is null or cur <> ver then return false; end if;
  select value into sec from public.hub_secrets where name = 'ac_hmac';
  return encode(extensions.hmac(parts[1] || '.' || parts[2] || '.' || parts[3], sec, 'sha256'), 'hex') = parts[4];
end $$;

-- may the caller see the private things of this alliance? yes when it has no code, or the request carries a good token
create or replace function public.ac_has(p_alliance uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare hdr text; tok text;
begin
  if p_alliance is null or not exists (select 1 from public.alliance_codes where alliance_id = p_alliance) then return true; end if;
  begin hdr := (nullif(current_setting('request.headers', true), '')::json) ->> 'x-alliance-codes'; exception when others then hdr := null; end;
  if hdr is null or hdr = '' then return false; end if;
  foreach tok in array string_to_array(hdr, ',') loop
    if public.ac_token_ok(p_alliance, btrim(tok)) then return true; end if;
  end loop;
  return false;
end $$;

create or replace function public.ac_has_any(p_alliances uuid[]) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from unnest(p_alliances) a where public.ac_has(a))
$$;
create or replace function public.ac_has_event(p_event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select e.alliance_id is null or public.ac_has(e.alliance_id) or public.can_manage(e.community_id, e.alliance_id) from public.events e where e.id = p_event), true)
$$;
create or replace function public.ac_has_group(p_group uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select public.ac_has_any(g.alliance_ids) or public.can_manage(g.community_id, null) from public.bf_groups g where g.id = p_group), false)
$$;
create or replace function public.ac_has_round(p_round uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select public.ac_has_group(r.group_id) from public.bf_rounds r where r.id = p_round), false)
$$;

-- leadership: set or change the code (4 to 40 characters; capitals do not matter), or remove it
create or replace function public.ac_set(p_alliance uuid, p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; c text := lower(btrim(coalesce(p_code, '')));
begin
  select community_id into cid from public.alliances where id = p_alliance;
  if cid is null or not public.can_manage(cid, p_alliance) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if char_length(c) < 4 or char_length(c) > 40 or c ~ '[[:cntrl:]]' then return jsonb_build_object('ok', false, 'error', 'bad_code'); end if;
  insert into public.alliance_codes (alliance_id, code_hash) values (p_alliance, extensions.crypt(c, extensions.gen_salt('bf', 8)))
    on conflict (alliance_id) do update set code_hash = excluded.code_hash, version = public.alliance_codes.version + 1, updated_at = now();
  insert into public.audit_log (community_id, action, detail) values (cid, 'ac_set', jsonb_build_object('alliance', p_alliance));
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.ac_clear(p_alliance uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  select community_id into cid from public.alliances where id = p_alliance;
  if cid is null or not public.can_manage(cid, p_alliance) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.alliance_codes where alliance_id = p_alliance;
  insert into public.audit_log (community_id, action, detail) values (cid, 'ac_clear', jsonb_build_object('alliance', p_alliance));
  return jsonb_build_object('ok', true);
end $$;

-- everybody: does this alliance have a code, and does this request already carry a good token?
create or replace function public.ac_state(p_alliance uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('has_code', exists (select 1 from public.alliance_codes where alliance_id = p_alliance), 'unlocked', public.ac_has(p_alliance))
$$;

-- a player types the code. Right code -> a token for 90 days. Wrong attempts are limited.
create or replace function public.ac_login(p_alliance uuid, p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.alliance_codes; c text := lower(btrim(coalesce(p_code, ''))); hdr text; ip text; ex bigint; sec text; base text;
begin
  select * into r from public.alliance_codes where alliance_id = p_alliance;
  if not found then return jsonb_build_object('ok', true, 'open', true); end if;
  begin hdr := current_setting('request.headers', true); exception when others then hdr := null; end;
  ip := coalesce(nullif(split_part(coalesce((nullif(hdr, '')::json) ->> 'x-forwarded-for', ''), ',', 1), ''), 'unknown');
  if not public.fd_hit('acg:' || p_alliance, 600, 60) or not public.fd_hit('aci:' || p_alliance || ':' || encode(sha256(convert_to(ip, 'utf8')), 'hex'), 600, 12) then
    return jsonb_build_object('ok', false, 'error', 'busy');
  end if;
  if c = '' or r.code_hash <> extensions.crypt(c, r.code_hash) then return jsonb_build_object('ok', false, 'error', 'bad_code'); end if;
  ex := extract(epoch from now() + interval '90 days')::bigint;
  select value into sec from public.hub_secrets where name = 'ac_hmac';
  base := p_alliance::text || '.' || r.version || '.' || ex;
  return jsonb_build_object('ok', true, 'token', base || '.' || encode(extensions.hmac(base, sec, 'sha256'), 'hex'));
end $$;

revoke all on function public.ac_token_ok(uuid, text), public.ac_set(uuid, text), public.ac_clear(uuid) from public, anon;
grant execute on function public.ac_set(uuid, text), public.ac_clear(uuid) to authenticated;
revoke all on function public.ac_login(uuid, text), public.ac_state(uuid) from public;
grant execute on function public.ac_login(uuid, text), public.ac_state(uuid) to anon, authenticated;
grant execute on function public.ac_has(uuid), public.ac_has_any(uuid[]), public.ac_has_event(uuid), public.ac_has_group(uuid), public.ac_has_round(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- what becomes private
-- Swordland events (list, sign-up page, published plan)
drop policy events_read on public.events;
create policy events_read on public.events for select to anon, authenticated
  using (public.can_manage(community_id, alliance_id) or (status <> 'draft' and (type <> 'swordland' or alliance_id is null or public.ac_has(alliance_id))));
drop policy sw_published_read on public.sw_published;
create policy sw_published_read on public.sw_published for select to anon, authenticated using (public.ac_has_event(event_id));

alter function public.sw_signup(uuid, text, text, int, int, bigint, text, text, int) rename to sw_signup_core;
alter function public.sw_my_answer(uuid, text, text) rename to sw_my_answer_core;
revoke all on function public.sw_signup_core(uuid, text, text, int, int, bigint, text, text, int), public.sw_my_answer_core(uuid, text, text) from public, anon, authenticated;
create function public.sw_signup(p_event uuid, p_name text, p_prev text, p_legion int, p_tele int, p_squad bigint, p_token text default null, p_hp text default '', p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ac_has_event(p_event) then return jsonb_build_object('ok', false, 'error', 'need_code'); end if;
  return public.sw_signup_core(p_event, p_name, p_prev, p_legion, p_tele, p_squad, p_token, p_hp, p_ms);
end $$;
create function public.sw_my_answer(p_event uuid, p_name text, p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ac_has_event(p_event) then return jsonb_build_object('ok', false); end if;
  return public.sw_my_answer_core(p_event, p_name, p_token);
end $$;
revoke all on function public.sw_signup(uuid, text, text, int, int, bigint, text, text, int), public.sw_my_answer(uuid, text, text) from public;
grant execute on function public.sw_signup(uuid, text, text, int, int, bigint, text, text, int), public.sw_my_answer(uuid, text, text) to anon, authenticated;

-- Buffs: groups, weeks, votes, chosen players. A group is open to members of ANY of its alliances.
drop policy bf_groups_read on public.bf_groups;       create policy bf_groups_read on public.bf_groups for select to anon, authenticated using (public.ac_has_group(id));
drop policy bf_rounds_read on public.bf_rounds;       create policy bf_rounds_read on public.bf_rounds for select to anon, authenticated using (public.ac_has_group(group_id));
drop policy bf_votes_read on public.bf_votes;         create policy bf_votes_read on public.bf_votes for select to anon, authenticated using (public.ac_has_round(round_id));
drop policy bf_picks_read_public on public.bf_picks;  create policy bf_picks_read_public on public.bf_picks for select to anon using (public.bf_picks_public(round_id) and public.ac_has_round(round_id));
drop policy bf_picks_read on public.bf_picks;         create policy bf_picks_read on public.bf_picks for select to authenticated using (public.bf_can_manage_round(round_id) or (public.bf_picks_public(round_id) and public.ac_has_round(round_id)));

alter function public.bf_round_ensure(uuid, date) rename to bf_round_ensure_core;
alter function public.bf_status(uuid) rename to bf_status_core;
alter function public.bf_vote(uuid, text, text, int) rename to bf_vote_core;
revoke all on function public.bf_round_ensure_core(uuid, date), public.bf_status_core(uuid), public.bf_vote_core(uuid, text, text, int) from public, anon, authenticated;
create function public.bf_round_ensure(p_group uuid, p_week date default null) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not public.ac_has_group(p_group) then raise exception 'need_code' using errcode = '42501'; end if;
  return public.bf_round_ensure_core(p_group, p_week);
end $$;
create function public.bf_status(p_round uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ac_has_round(p_round) then return jsonb_build_object('ok', false, 'error', 'need_code'); end if;
  return public.bf_status_core(p_round);
end $$;
create function public.bf_vote(p_round uuid, p_name text, p_hp text default '', p_ms int default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ac_has_round(p_round) then return jsonb_build_object('ok', false, 'error', 'need_code'); end if;
  return public.bf_vote_core(p_round, p_name, p_hp, p_ms);
end $$;
revoke all on function public.bf_round_ensure(uuid, date), public.bf_status(uuid), public.bf_vote(uuid, text, text, int) from public;
grant execute on function public.bf_round_ensure(uuid, date), public.bf_status(uuid), public.bf_vote(uuid, text, text, int) to anon, authenticated;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------- helpers for the screens
-- alliances of a server with: has a code? is this browser unlocked?
create or replace function public.ac_list(p_community uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'tag', a.tag, 'name', a.name,
    'has_code', exists (select 1 from public.alliance_codes c where c.alliance_id = a.id), 'unlocked', public.ac_has(a.id)) order by a.tag), '[]'::jsonb)
  from public.alliances a where a.community_id = p_community
$$;
-- a player opened the link of an event he cannot see yet: which alliance owns it? (shows nothing else)
create or replace function public.ac_event_gate(p_event uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('alliance_id', a.id, 'tag', a.tag, 'community_id', e.community_id, 'server', c.server_number)
    from public.events e join public.alliances a on a.id = e.alliance_id join public.communities c on c.id = e.community_id
    where e.id = p_event and e.status <> 'draft' and e.type = 'swordland' and exists (select 1 from public.alliance_codes x where x.alliance_id = a.id)), 'null'::jsonb)
$$;
revoke all on function public.ac_list(uuid), public.ac_event_gate(uuid) from public;
grant execute on function public.ac_list(uuid), public.ac_event_gate(uuid) to anon, authenticated;
notify pgrst, 'reload schema';

-- ===== migrations/012_buffs_per_alliance.sql =====
-- 012_buffs_per_alliance.sql : a leader manages the Buffs of the groups whose alliances he leads ALL of.
-- (A group of VAL + ICE needs a leader of both; a group of VAL alone is managed by any VAL leader. Leaders of all alliances manage everything.)
create or replace function public.bf_manages(p_community uuid, p_alliances uuid[]) returns boolean language sql stable security definer set search_path = '' as $$
  select case when coalesce(array_length(p_alliances, 1), 0) = 0 then public.can_manage(p_community, null)
              else not exists (select 1 from unnest(p_alliances) x where not public.can_manage(p_community, x)) end
$$;
grant execute on function public.bf_manages(uuid, uuid[]) to anon, authenticated;

create or replace function public.bf_can_manage_group(p_group uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bf_groups g where g.id = p_group and public.bf_manages(g.community_id, g.alliance_ids))
$$;
create or replace function public.bf_can_manage_round(p_round uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.bf_rounds r join public.bf_groups g on g.id = r.group_id where r.id = p_round and public.bf_manages(g.community_id, g.alliance_ids))
$$;
create or replace function public.ac_has_group(p_group uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select public.ac_has_any(g.alliance_ids) or public.bf_manages(g.community_id, g.alliance_ids) from public.bf_groups g where g.id = p_group), false)
$$;

drop policy bf_groups_manage on public.bf_groups;
create policy bf_groups_manage on public.bf_groups for all to authenticated
  using (public.bf_manages(community_id, alliance_ids)) with check (public.bf_manages(community_id, alliance_ids));

-- the function that opens a past week checked "leader of every alliance": use the group rule instead
do $$ declare d text; begin
  select pg_get_functiondef('public.bf_round_ensure_core(uuid, date)'::regprocedure) into d;
  d := replace(d, 'public.can_manage(g.community_id, null)', 'public.bf_manages(g.community_id, g.alliance_ids)');
  execute d;
end $$;
notify pgrst, 'reload schema';

-- ===== migrations/013_players.sql =====
-- 013_players.sql : players have their own account (in-game name + server + password) and must be CONFIRMED by the leadership of their alliance.
-- Replaces the alliance code of 011. After this file:
--   * nothing of a server is readable without logging in (only the list of servers and alliances, needed to register);
--   * an approved player sees the shared things of his server (Schedule, Flamedragon, KvK) and the private things of HIS alliance (Swordland, Buffs);
--   * every leader of the server (of any alliance) manages the shared events (Flamedragon, KvK); an alliance's own things only its leaders (and owners) manage;
--   * a platform admin passes every check.
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- players
create table public.players (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  community_id uuid not null references public.communities(id) on delete cascade,
  alliance_id  uuid not null references public.alliances(id) on delete cascade,
  name         text not null check (char_length(name) between 2 and 30),
  name_key     text not null,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  decided_by   uuid,
  unique (community_id, user_id),
  unique (community_id, name_key)
);
create index players_alliance_idx on public.players (alliance_id, status);
alter table public.players enable row level security;
revoke all on public.players from anon, authenticated;

-- ---------------------------------------------------------------- who may see what
create or replace function public.is_leader(p_community uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin() or exists (select 1 from public.memberships m where m.user_id = (select auth.uid()) and m.community_id = p_community)
$$;
create or replace function public.player_ok(p_alliance uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.players p where p.user_id = (select auth.uid()) and p.alliance_id = p_alliance and p.status = 'approved')
$$;
-- a member of the server: approved player of any alliance of it, or any of its leaders
create or replace function public.hub_member_of(p_community uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_leader(p_community) or exists (select 1 from public.players p where p.user_id = (select auth.uid()) and p.community_id = p_community and p.status = 'approved')
$$;
-- the private things of one alliance: its approved players and its leaders (owners and leaders of all alliances included)
create or replace function public.ac_has(p_alliance uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_alliance is not null and (public.player_ok(p_alliance)
    or exists (select 1 from public.alliances a where a.id = p_alliance and public.can_manage(a.community_id, p_alliance)))
$$;
-- management of an event: a shared event (no alliance) by any leader of the server, an alliance's event by the leaders of that alliance
create or replace function public.ev_manage(p_community uuid, p_alliance uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_alliance is null then public.is_leader(p_community) else public.can_manage(p_community, p_alliance) end
$$;
create or replace function public.can_manage_event(p_event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event and public.ev_manage(e.community_id, e.alliance_id))
$$;
create or replace function public.ev_member(p_event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event
    and case when e.alliance_id is null then public.hub_member_of(e.community_id) else (public.ac_has(e.alliance_id)) end)
$$;
create or replace function public.sc_member(p_community uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.hub_member_of(p_community)
$$;
grant execute on function public.is_leader(uuid), public.player_ok(uuid), public.hub_member_of(uuid), public.ac_has(uuid), public.ev_manage(uuid, uuid),
  public.can_manage_event(uuid), public.ev_member(uuid), public.sc_member(uuid) to anon, authenticated;

-- every function that checked "can_manage(event's community, event's alliance)" now uses the event rule (shared events: any leader of the server)
do $$ declare r record; d text;
begin
  for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and pg_get_functiondef(p.oid) like '%public.can_manage(ev.community_id, ev.alliance_id)%' loop
    d := replace(pg_get_functiondef(r.oid), 'public.can_manage(ev.community_id, ev.alliance_id)', 'public.ev_manage(ev.community_id, ev.alliance_id)');
    execute d;
  end loop;
end $$;

-- ---------------------------------------------------------------- policies: nothing without logging in
drop policy events_read on public.events;
create policy events_read on public.events for select to authenticated
  using (public.ev_manage(community_id, alliance_id)
         or (status <> 'draft' and case when alliance_id is null then public.hub_member_of(community_id) else public.ac_has(alliance_id) end));
drop policy events_write on public.events;
create policy events_write on public.events for all to authenticated
  using (public.ev_manage(community_id, alliance_id)) with check (public.ev_manage(community_id, alliance_id));

drop policy fd_published_read on public.fd_published;
create policy fd_published_read on public.fd_published for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.status = 'published') and public.ev_member(event_id));
drop policy fd_notes_public on public.fd_notes;
create policy fd_notes_public on public.fd_notes for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.status = 'published') and public.ev_member(event_id));
drop policy sw_published_read on public.sw_published;
create policy sw_published_read on public.sw_published for select to authenticated using (public.ev_member(event_id));
drop policy sc_types_read on public.sc_types;
create policy sc_types_read on public.sc_types for select to authenticated using (public.hub_member_of(community_id));
drop policy sc_events_read on public.sc_events;
create policy sc_events_read on public.sc_events for select to authenticated using (public.hub_member_of(community_id));

drop policy bf_groups_read on public.bf_groups;       create policy bf_groups_read on public.bf_groups for select to authenticated using (public.ac_has_group(id));
drop policy bf_rounds_read on public.bf_rounds;       create policy bf_rounds_read on public.bf_rounds for select to authenticated using (public.ac_has_group(group_id));
drop policy bf_votes_read on public.bf_votes;         create policy bf_votes_read on public.bf_votes for select to authenticated using (public.ac_has_round(round_id));
drop policy bf_picks_read_public on public.bf_picks;
drop policy bf_picks_read on public.bf_picks;
create policy bf_picks_read on public.bf_picks for select to authenticated using (public.bf_can_manage_round(round_id) or (public.bf_picks_public(round_id) and public.ac_has_round(round_id)));

revoke select on public.events, public.event_types, public.fd_published, public.fd_notes, public.sw_published, public.sc_types, public.sc_events, public.bf_groups, public.bf_votes from anon;
revoke select on public.bf_rounds, public.bf_picks from anon;
-- the types of event (names only) and the servers/alliances stay readable: needed to register and to pick a server
grant select on public.event_types to anon;

-- ---------------------------------------------------------------- sign-ups: only for members
alter function public.fd_register(uuid, text, text, jsonb, boolean, text, jsonb, text, text, int) rename to fd_register_core;
alter function public.fd_my_registration(uuid, text, text) rename to fd_my_registration_core;
revoke all on function public.fd_register_core(uuid, text, text, jsonb, boolean, text, jsonb, text, text, int), public.fd_my_registration_core(uuid, text, text) from public, anon, authenticated;
create function public.fd_register(p_event uuid, p_name text, p_alliance text, p_avail jsonb, p_teleport boolean, p_objective text, p_troops jsonb,
  p_token text default null, p_hp text default '', p_ms int default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ev_member(p_event) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  return public.fd_register_core(p_event, p_name, p_alliance, p_avail, p_teleport, p_objective, p_troops, p_token, p_hp, p_ms);
end $$;
create function public.fd_my_registration(p_event uuid, p_name text, p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ev_member(p_event) then return jsonb_build_object('ok', false); end if;
  return public.fd_my_registration_core(p_event, p_name, p_token);
end $$;
revoke all on function public.fd_register(uuid, text, text, jsonb, boolean, text, jsonb, text, text, int), public.fd_my_registration(uuid, text, text),
  public.sw_signup(uuid, text, text, int, int, bigint, text, text, int), public.sw_my_answer(uuid, text, text),
  public.bf_round_ensure(uuid, date), public.bf_status(uuid), public.bf_vote(uuid, text, text, int) from public, anon;
grant execute on function public.fd_register(uuid, text, text, jsonb, boolean, text, jsonb, text, text, int), public.fd_my_registration(uuid, text, text),
  public.sw_signup(uuid, text, text, int, int, bigint, text, text, int), public.sw_my_answer(uuid, text, text),
  public.bf_round_ensure(uuid, date), public.bf_status(uuid), public.bf_vote(uuid, text, text, int) to authenticated;
create or replace function public.sw_signup(p_event uuid, p_name text, p_prev text, p_legion int, p_tele int, p_squad bigint, p_token text default null, p_hp text default '', p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ev_member(p_event) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  return public.sw_signup_core(p_event, p_name, p_prev, p_legion, p_tele, p_squad, p_token, p_hp, p_ms);
end $$;
create or replace function public.sw_my_answer(p_event uuid, p_name text, p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ev_member(p_event) then return jsonb_build_object('ok', false); end if;
  return public.sw_my_answer_core(p_event, p_name, p_token);
end $$;

-- ---------------------------------------------------------------- the old code is gone
drop function if exists public.ac_login(uuid, text), public.ac_state(uuid), public.ac_list(uuid), public.ac_event_gate(uuid), public.ac_set(uuid, text), public.ac_clear(uuid), public.ac_token_ok(uuid, text);
drop table if exists public.alliance_codes, public.hub_secrets;
drop function if exists public.ac_has_event(uuid);
create or replace function public.ac_has_event(p_event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.ev_member(p_event)
$$;
grant execute on function public.ac_has_event(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- register, ask, decide
create or replace function public.pl_register(p_server int, p_alliance uuid, p_name text, p_password text, p_hp text default '', p_ms int default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); cid uuid; em text; uid uuid; hdr text; ip text;
begin
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', false, 'error', 'blocked'); end if;
  if coalesce(p_ms, 0) < 2500 then return jsonb_build_object('ok', false, 'error', 'too_fast'); end if;
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return jsonb_build_object('ok', false, 'error', 'no_server'); end if;
  if not exists (select 1 from public.alliances where id = p_alliance and community_id = cid) then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;
  em := public.hub_login_email(nm, p_server);
  if em is null or char_length(nm) < 2 or char_length(nm) > 30 or nm ~ '[[:cntrl:]]' then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  if char_length(coalesce(p_password, '')) < 8 or char_length(p_password) > 72 then return jsonb_build_object('ok', false, 'error', 'bad_password'); end if;
  begin hdr := current_setting('request.headers', true); exception when others then hdr := null; end;
  ip := coalesce(nullif(split_part(coalesce((nullif(hdr, '')::json) ->> 'x-forwarded-for', ''), ',', 1), ''), 'unknown');
  if not public.fd_hit('pli:' || encode(sha256(convert_to(ip, 'utf8')), 'hex'), 3600, 8) or not public.fd_hit('plc:' || cid, 3600, 80) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  if exists (select 1 from auth.users where lower(email) = em) or exists (select 1 from public.players where community_id = cid and name_key = public.fd_name_key(nm)) then
    return jsonb_build_object('ok', false, 'error', 'name_taken');
  end if;
  if (select count(*) from public.players where community_id = cid and status = 'pending') >= 300 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  uid := gen_random_uuid();
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change, email_change_token_new)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em, extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('name', nm, 'must_change', false), now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true, 'phone_verified', false), 'email', uid::text, now(), now(), now());
  insert into public.hub_users (user_id, username, username_key, server_number, created_in) values (uid, nm, public.fd_name_key(nm), p_server, cid);
  insert into public.players (user_id, community_id, alliance_id, name, name_key) values (uid, cid, p_alliance, nm, public.fd_name_key(nm));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pl_register(int, uuid, text, text, text, int) from public;
grant execute on function public.pl_register(int, uuid, text, text, text, int) to anon, authenticated;

-- who am I on this server?  status: leader | approved | pending | rejected | none
create or replace function public.pl_me(p_server int) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid; p public.players;
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return jsonb_build_object('status', 'none'); end if;
  select * into p from public.players where user_id = (select auth.uid()) and community_id = cid;
  if public.is_leader(cid) then
    return jsonb_build_object('status', 'leader', 'name', coalesce(p.name, (select username from public.hub_users where user_id = (select auth.uid()))));
  end if;
  if not found then return jsonb_build_object('status', 'none'); end if;
  return jsonb_build_object('status', p.status, 'name', p.name, 'alliance_id', p.alliance_id, 'tag', (select tag from public.alliances where id = p.alliance_id));
end $$;
revoke all on function public.pl_me(int) from public, anon; grant execute on function public.pl_me(int) to authenticated;

-- leadership: the players of the alliances this leader manages
create or replace function public.pl_list(p_community uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'alliance_id', p.alliance_id, 'tag', a.tag, 'status', p.status, 'created_at', p.created_at)
    order by (p.status = 'pending') desc, a.tag, lower(p.name)), '[]'::jsonb)
  from public.players p join public.alliances a on a.id = p.alliance_id
  where p.community_id = p_community and public.can_manage(p_community, p.alliance_id)
$$;
create or replace function public.pl_decide(p_player uuid, p_approve boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  select * into p from public.players where id = p_player;
  if not found or not public.can_manage(p.community_id, p.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.players set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now(), decided_by = (select auth.uid()) where id = p_player;
  insert into public.audit_log (community_id, user_id, action, detail) values (p.community_id, (select auth.uid()), case when p_approve then 'player_approve' else 'player_reject' end, jsonb_build_object('name', p.name));
  return jsonb_build_object('ok', true);
end $$;
-- remove a player (the name becomes free again). The login account goes too, unless the same person is also a leader.
create or replace function public.pl_remove(p_player uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  select * into p from public.players where id = p_player;
  if not found or not public.can_manage(p.community_id, p.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.players where id = p_player;
  if not exists (select 1 from public.memberships where user_id = p.user_id) and not exists (select 1 from public.players where user_id = p.user_id) then
    delete from auth.users where id = p.user_id;
  end if;
  insert into public.audit_log (community_id, user_id, action, detail) values (p.community_id, (select auth.uid()), 'player_remove', jsonb_build_object('name', p.name));
  return jsonb_build_object('ok', true);
end $$;
-- a leader gives a forgotten-password player a temporary password (the player must change it at the next login)
create or replace function public.pl_reset_password(p_player uuid, p_password text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  select * into p from public.players where id = p_player;
  if not found or not public.can_manage(p.community_id, p.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.memberships where user_id = p.user_id) then return jsonb_build_object('ok', false, 'error', 'is_leader'); end if;
  if char_length(coalesce(p_password, '')) < 8 or char_length(p_password) > 72 then return jsonb_build_object('ok', false, 'error', 'bad_password'); end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"must_change":true}'::jsonb, updated_at = now() where id = p.user_id;
  delete from auth.sessions where user_id = p.user_id;
  insert into public.audit_log (community_id, user_id, action, detail) values (p.community_id, (select auth.uid()), 'player_reset_password', jsonb_build_object('name', p.name));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pl_list(uuid), public.pl_decide(uuid, boolean), public.pl_remove(uuid), public.pl_reset_password(uuid, text) from public, anon;
grant execute on function public.pl_list(uuid), public.pl_decide(uuid, boolean), public.pl_remove(uuid), public.pl_reset_password(uuid, text) to authenticated;

notify pgrst, 'reload schema';

-- ===== migrations/014_kvk.sql =====
-- 014_kvk.sql : KvK (Kingdom vs Kingdom) planner. Safe to run again (it was first delivered without the availability answer).
-- One shared event per KvK (type 'kvk', no alliance): every approved player of the server registers; every leader of the server manages it.
--   * leadership sets when registration opens and closes (the usual opens_at / closes_at of the event);
--   * a player registers once (name, previous name, troops now, planned upgrades); he can change it while registration is open;
--   * leadership chooses who leads the Castle and Turret rallies; the teams are worked out in the browser (js/kvkrules.js) and saved here by leadership;
--   * leadership can publish the teams (players then see their rally) and keeps an attendance record that lasts from one KvK to the next.
-- Troops are never published: a published plan only holds names and rallies.

alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in ('flamedragon', 'swordland', 'kvk'));
insert into public.event_types (type, default_name, auto_create) values ('kvk', 'KvK', false) on conflict (type) do nothing;

-- planned upgrades: {"archer":{"tg":8,"tier":11}, ...}  only the three troop types, grade 0..8, tier 1..11
create or replace function public.kv_valid_upgrade(u jsonb) returns boolean
language plpgsql immutable as $$
declare k text;
begin
  if u is null or jsonb_typeof(u) <> 'object' then return false; end if;
  for k in select jsonb_object_keys(u) loop
    if k not in ('infantry', 'cavalry', 'archer') then return false; end if;
    if jsonb_typeof(u -> k) <> 'object' or jsonb_typeof(u -> k -> 'tg') <> 'number' or jsonb_typeof(u -> k -> 'tier') <> 'number' then return false; end if;
    if (u -> k ->> 'tg')::numeric not between 0 and 8 or (u -> k ->> 'tg')::numeric <> trunc((u -> k ->> 'tg')::numeric) then return false; end if;
    if (u -> k ->> 'tier')::numeric not between 1 and 11 or (u -> k ->> 'tier')::numeric <> trunc((u -> k ->> 'tier')::numeric) then return false; end if;
  end loop;
  return true;
end $$;

-- ---------------------------------------------------------------- tables
create table if not exists public.kv_regs (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  user_id     uuid references auth.users(id) on delete set null,
  player_name text not null check (char_length(player_name) between 2 and 30 and player_name !~ '^[=+@-]'),
  name_key    text not null check (char_length(name_key) between 2 and 60),
  prev_name   text check (prev_name is null or (char_length(prev_name) between 2 and 30 and prev_name !~ '^[=+@-]')),
  alliance_id uuid references public.alliances(id) on delete set null,
  troops      jsonb not null,
  upgrade     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (event_id, name_key),
  unique (event_id, user_id),
  constraint kv_troops_valid check (public.fd_valid_troops(troops)),
  constraint kv_upgrade_valid check (public.kv_valid_upgrade(upgrade))
);
drop trigger if exists kv_regs_touch on public.kv_regs;
create trigger kv_regs_touch before update on public.kv_regs for each row execute function public.touch_updated_at();
alter table public.kv_regs add column if not exists avail smallint not null default 0 check (avail between 0 and 5);   -- 0 = all the time, 1..5 = that many hours from the start
alter table public.kv_regs enable row level security;
drop policy if exists kv_regs_manage on public.kv_regs;
create policy kv_regs_manage on public.kv_regs for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

-- the working document of leadership: rallies (leader, size) and the hand-made moves
create table if not exists public.kv_state (
  event_id   uuid primary key references public.events(id) on delete cascade,
  state      jsonb not null default '{}'::jsonb check (pg_column_size(state) < 200000),
  updated_at timestamptz not null default now()
);
alter table public.kv_state enable row level security;
drop policy if exists kv_state_manage on public.kv_state;
create policy kv_state_manage on public.kv_state for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

-- what players see after publishing: names and rallies only
create table if not exists public.kv_published (
  event_id     uuid primary key references public.events(id) on delete cascade,
  snapshot     jsonb not null check (pg_column_size(snapshot) < 200000 and not (snapshot::text ~* 'troops|upgrade')),
  published_at timestamptz not null default now()
);
alter table public.kv_published enable row level security;
drop policy if exists kv_pub_read on public.kv_published;
drop policy if exists kv_pub_write on public.kv_published;
create policy kv_pub_read on public.kv_published for select to authenticated using (public.ev_member(event_id) or public.can_manage_event(event_id));
create policy kv_pub_write on public.kv_published for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

-- attendance record: one row per player and KvK, written by leadership. Never visible to players.
create table if not exists public.kv_attendance (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  name_key    text not null check (char_length(name_key) between 2 and 60),
  player_name text not null check (char_length(player_name) between 2 and 30),
  rally       text check (char_length(rally) <= 60),
  present     boolean not null,
  marked_at   timestamptz not null default now(),
  unique (event_id, name_key)
);
create index if not exists kv_attendance_event_idx on public.kv_attendance (event_id);
alter table public.kv_attendance enable row level security;
drop policy if exists kv_att_manage on public.kv_attendance;
create policy kv_att_manage on public.kv_attendance for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

-- ---------------------------------------------------------------- privileges
grant select, update, delete on public.kv_regs to authenticated;
grant select, insert, update, delete on public.kv_state, public.kv_published, public.kv_attendance to authenticated;

-- ---------------------------------------------------------------- a player registers (or changes his registration)
-- p_avail = 0 (all the time) or 1..5 (hours the player can play, from the start of the battle)
-- p_troops = {"infantry":{"tg":8,"tier":11},"cavalry":{..},"archer":{..}}   p_upgrade = {} or {"archer":{"tg":8,"tier":11}} (what he will have after the upgrade)
-- p_prev = previous in-game name when he renamed ('' otherwise).  Needs an approved player (or a leader) of the server.
drop function if exists public.kv_register(uuid, text, text, jsonb, jsonb, text, int);
create or replace function public.kv_register(p_event uuid, p_name text, p_prev text, p_troops jsonb, p_upgrade jsonb, p_avail int, p_hp text default '', p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ev public.events; uid uuid := (select auth.uid()); nm text; pv text; k text; al uuid; ex public.kv_regs; tk text;
begin
  select * into ev from public.events where id = p_event and type = 'kvk';
  if not found or uid is null or not public.ev_member(p_event) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if ev.status <> 'open' or (ev.opens_at is not null and now() < ev.opens_at) or (ev.closes_at is not null and now() >= ev.closes_at) then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', true); end if;
  if coalesce(p_ms, 0) < 1200 then return jsonb_build_object('ok', false, 'error', 'too_fast'); end if;
  if not public.fd_hit('kv:' || uid::text, 600, 30) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;

  nm := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  if char_length(nm) not between 2 and 30 or nm ~ '^[=+@-]' or nm ~ '[[:cntrl:]<>"`\\]' or nm ~* 'https?:|www\.|\.(com|net|org|gg|io)\M' then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;
  k := public.fd_name_key(nm);
  if char_length(k) < 2 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  pv := nullif(btrim(regexp_replace(coalesce(p_prev, ''), '\s+', ' ', 'g')), '');
  if pv is not null then
    if char_length(pv) not between 2 and 30 or pv ~ '^[=+@-]' or pv ~ '[[:cntrl:]<>"`\\]' or pv ~* 'https?:|www\.|\.(com|net|org|gg|io)\M' or public.fd_name_key(pv) = k then
      return jsonb_build_object('ok', false, 'error', 'bad_prev');
    end if;
  end if;
  if p_avail is null or p_avail not between 0 and 5 then return jsonb_build_object('ok', false, 'error', 'bad_avail'); end if;
  if not public.fd_valid_troops(p_troops) then return jsonb_build_object('ok', false, 'error', 'bad_troops'); end if;
  p_upgrade := coalesce(p_upgrade, '{}'::jsonb);
  if not public.kv_valid_upgrade(p_upgrade) then return jsonb_build_object('ok', false, 'error', 'bad_upgrade'); end if;
  -- an upgrade has to be better than what the player has now
  for tk in select jsonb_object_keys(p_upgrade) loop
    if (p_upgrade -> tk ->> 'tg')::int <= (p_troops -> tk ->> 'tg')::int and (p_upgrade -> tk ->> 'tier')::int <= (p_troops -> tk ->> 'tier')::int then
      return jsonb_build_object('ok', false, 'error', 'bad_upgrade');
    end if;
  end loop;

  select p.alliance_id into al from public.players p where p.user_id = uid and p.community_id = ev.community_id and p.status = 'approved';
  select * into ex from public.kv_regs where event_id = p_event and user_id = uid;
  if exists (select 1 from public.kv_regs where event_id = p_event and name_key = k and user_id is distinct from uid) then
    return jsonb_build_object('ok', false, 'error', 'name_taken');
  end if;
  if ex.id is not null then
    update public.kv_regs set player_name = nm, name_key = k, prev_name = pv, alliance_id = coalesce(al, alliance_id), troops = p_troops, upgrade = p_upgrade, avail = p_avail where id = ex.id;
    return jsonb_build_object('ok', true, 'updated', true);
  end if;
  if (select count(*) from public.kv_regs where event_id = p_event) >= 800 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  insert into public.kv_regs (event_id, user_id, player_name, name_key, prev_name, alliance_id, troops, upgrade, avail) values (p_event, uid, nm, k, pv, al, p_troops, p_upgrade, p_avail);
  return jsonb_build_object('ok', true, 'updated', false);
end $$;

-- the caller's own registration (to fill the form again)
create or replace function public.kv_my(p_event uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.kv_regs;
begin
  if (select auth.uid()) is null or not public.ev_member(p_event) then return jsonb_build_object('ok', false); end if;
  select * into r from public.kv_regs where event_id = p_event and user_id = (select auth.uid());
  if not found then return jsonb_build_object('ok', true, 'found', false); end if;
  return jsonb_build_object('ok', true, 'found', true, 'name', r.player_name, 'prev', r.prev_name, 'troops', r.troops, 'upgrade', r.upgrade, 'avail', r.avail);
end $$;

revoke all on function public.kv_register(uuid, text, text, jsonb, jsonb, int, text, int), public.kv_my(uuid) from public, anon;
grant execute on function public.kv_register(uuid, text, text, jsonb, jsonb, int, text, int), public.kv_my(uuid) to authenticated;

-- the attendance history of the whole server (all KvK events), for leadership only: rows already carry the player and whether he came
create or replace function public.kv_history(p_community uuid) returns table (event_id uuid, event_name text, event_at timestamptz, name_key text, player_name text, present boolean)
language sql stable security definer set search_path = '' as $$
  select a.event_id, e.name, e.created_at, a.name_key, a.player_name, a.present
  from public.kv_attendance a join public.events e on e.id = a.event_id
  where e.community_id = p_community and e.type = 'kvk' and public.is_leader(p_community)
  order by e.created_at
$$;
revoke all on function public.kv_history(uuid) from public, anon;
grant execute on function public.kv_history(uuid) to authenticated;

-- all previous names answered in this server (to join the attendance of a player who renamed)
create or replace function public.kv_aliases(p_community uuid) returns table (name_key text, prev_name text)
language sql stable security definer set search_path = '' as $$
  select distinct r.name_key, r.prev_name from public.kv_regs r join public.events e on e.id = r.event_id
  where e.community_id = p_community and r.prev_name is not null and public.is_leader(p_community)
$$;
revoke all on function public.kv_aliases(uuid) from public, anon;
grant execute on function public.kv_aliases(uuid) to authenticated;

notify pgrst, 'reload schema';

-- ===== migrations/015_crests.sql =====
-- 015_crests.sql : every alliance (and the server) can have its own crest picture. Safe to run again.
-- The picture is a small image (the browser shrinks it to about 128 pixels before sending) kept as text in the table.
-- Anyone can read it (it is a logo, and the register screen needs it). Only leadership of that alliance (or the owner of the server) can change it.

alter table public.alliances   add column if not exists crest text;
alter table public.communities add column if not exists crest text;
alter table public.alliances   drop constraint if exists alliances_crest_ok;
alter table public.communities drop constraint if exists communities_crest_ok;
alter table public.alliances   add constraint alliances_crest_ok   check (crest is null or (char_length(crest) <= 60000 and crest ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'));
alter table public.communities add constraint communities_crest_ok check (crest is null or (char_length(crest) <= 60000 and crest ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'));

-- p_alliance null = the crest of the server (owner or leader of all alliances). p_data null or '' = remove the crest.
create or replace function public.crest_set(p_community uuid, p_alliance uuid, p_data text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage(p_community, p_alliance) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  p_data := nullif(btrim(coalesce(p_data, '')), '');
  if p_data is not null and (char_length(p_data) > 60000 or p_data !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$') then
    return jsonb_build_object('ok', false, 'error', 'bad_image');
  end if;
  if p_alliance is null then
    update public.communities set crest = p_data where id = p_community;
  else
    update public.alliances set crest = p_data where id = p_alliance and community_id = p_community;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  end if;
  insert into public.audit_log (community_id, action, detail) values (p_community, 'crest_set', jsonb_build_object('alliance', p_alliance, 'removed', p_data is null));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.crest_set(uuid, uuid, text) from public, anon;
grant execute on function public.crest_set(uuid, uuid, text) to authenticated;

notify pgrst, 'reload schema';

-- ===== migrations/016_kvk_map_opponents.sql =====
-- KvK: the teleport map (where everybody goes) and the opponent list. Re-runnable.
-- Everything here is read by the confirmed players of the server (ev_member) and by leadership; only leadership (can_manage_event) writes.

create or replace function public.kv_valid_map(zone jsonb, cells jsonb, groups jsonb, stats jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb; e jsonb;
begin
  if jsonb_typeof(zone) <> 'array' or jsonb_array_length(zone) > 1300 then return false; end if;
  for e in select * from jsonb_array_elements(zone) loop
    if jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[0-9]{1,2},[0-9]{1,2}$' then return false; end if;
  end loop;
  if jsonb_typeof(cells) <> 'object' then return false; end if;
  for k, v in select * from jsonb_each(cells) loop
    if k !~ '^[0-9]{1,2},[0-9]{1,2}$' or jsonb_typeof(v) <> 'object' or jsonb_typeof(v -> 'g') <> 'number' then return false; end if;
    if jsonb_typeof(v -> 'n') <> 'string' or char_length(v ->> 'n') > 20 then return false; end if;
  end loop;
  if jsonb_typeof(groups) <> 'array' or jsonb_array_length(groups) > 12 then return false; end if;
  for e in select * from jsonb_array_elements(groups) loop
    if jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'k') <> 'string' or char_length(e ->> 'k') > 20 or (e ->> 'c') !~ '^#[0-9a-fA-F]{6}$' then return false; end if;
  end loop;
  if jsonb_typeof(stats) <> 'array' or jsonb_array_length(stats) > 20 then return false; end if;
  for e in select * from jsonb_array_elements(stats) loop
    if jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') not between 1 and 40 then return false; end if;
  end loop;
  return true;
end $$;

create table if not exists public.kv_map (
  event_id   uuid primary key references public.events(id) on delete cascade,
  zone       jsonb not null default '[]'::jsonb,                -- tiles of the teleport area: ["r,c", ...]
  cells      jsonb not null default '{}'::jsonb,                -- placed towns: {"r,c": {"g": group index, "n": name on the tile}}
  groups     jsonb not null default '[]'::jsonb,                -- [{"k": "W4R", "c": "#2f7fd1"}, ...]
  stats      jsonb not null default '[]'::jsonb,                -- the stats leadership follows for every opponent
  kingdom    text check (kingdom is null or char_length(kingdom) <= 30),   -- opponent kingdom, free text
  updated_at timestamptz not null default now(),
  constraint kv_map_valid check (public.kv_valid_map(zone, cells, groups, stats) and pg_column_size(cells) < 60000)
);
alter table public.kv_map enable row level security;
drop policy if exists kv_map_read on public.kv_map;
drop policy if exists kv_map_write on public.kv_map;
create policy kv_map_read on public.kv_map for select to authenticated using (public.ev_member(event_id) or public.can_manage_event(event_id));
create policy kv_map_write on public.kv_map for all to authenticated using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

create table if not exists public.kv_opponents (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  alliance   text not null default '' check (char_length(alliance) <= 10),
  threat     text not null default 'm' check (threat in ('h', 'm', 'l')),
  vals       jsonb not null default '{}'::jsonb check (jsonb_typeof(vals) = 'object' and pg_column_size(vals) < 4000),
  note       text not null default '' check (char_length(note) <= 300),
  img        text check (img is null or (char_length(img) <= 220000 and img ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$')),
  created_at timestamptz not null default now()
);
create index if not exists kv_opp_event_idx on public.kv_opponents (event_id, created_at desc);
create or replace function public.kv_opp_limit() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.kv_opponents where event_id = new.event_id) >= 150 then raise exception 'too_many_opponents' using errcode = '23514'; end if;
  return new;
end $$;
drop trigger if exists kv_opp_limit on public.kv_opponents;
create trigger kv_opp_limit before insert on public.kv_opponents for each row execute function public.kv_opp_limit();
alter table public.kv_opponents enable row level security;
drop policy if exists kv_opp_read on public.kv_opponents;
drop policy if exists kv_opp_write on public.kv_opponents;
create policy kv_opp_read on public.kv_opponents for select to authenticated using (public.ev_member(event_id) or public.can_manage_event(event_id));
create policy kv_opp_write on public.kv_opponents for all to authenticated using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

grant select, insert, update, delete on public.kv_map, public.kv_opponents to authenticated;
notify pgrst, 'reload schema';

-- ===== migrations/017_profiles.sql =====
-- Profiles: a picture for every account, the pictures of a server for the player lists, and requests to move to another alliance. Re-runnable.

-- ---------------------------------------------------------------- pictures
alter table public.hub_users add column if not exists avatar text;
alter table public.hub_users add column if not exists thumb text;
alter table public.hub_users drop constraint if exists hub_users_avatar_ok;
alter table public.hub_users add constraint hub_users_avatar_ok check (
  (avatar is null or (char_length(avatar) <= 30000 and avatar ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'))
  and (thumb is null or (char_length(thumb) <= 6000 and thumb ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$')));

-- the caller sets or removes their own picture (empty = remove)
create or replace function public.profile_set(p_avatar text, p_thumb text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); n int;
begin
  if uid is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if coalesce(p_avatar, '') = '' or coalesce(p_thumb, '') = '' then
    update public.hub_users set avatar = null, thumb = null where user_id = uid; get diagnostics n = row_count;
  else
    if char_length(p_avatar) > 30000 or char_length(p_thumb) > 6000 or p_avatar !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' or p_thumb !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' then
      return jsonb_build_object('ok', false, 'error', 'bad_image');
    end if;
    update public.hub_users set avatar = p_avatar, thumb = p_thumb where user_id = uid; get diagnostics n = row_count;
  end if;
  if n = 0 then return jsonb_build_object('ok', false, 'error', 'no_profile'); end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.profile_set(text, text) from public, anon; grant execute on function public.profile_set(text, text) to authenticated;

-- my own profile
create or replace function public.profile_me(p_server int) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); h public.hub_users; cid uuid;
begin
  select id into cid from public.communities where server_number = p_server;
  select * into h from public.hub_users where user_id = uid;
  if not found then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'name', h.username, 'avatar', h.avatar, 'since', h.created_at);
end $$;
revoke all on function public.profile_me(int) from public, anon; grant execute on function public.profile_me(int) to authenticated;

-- the small pictures of a server, by name key, for the player lists. Only members of the server get them.
create or replace function public.pl_faces(p_server int) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid; r jsonb;
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null or not public.hub_member_of(cid) then return '{}'::jsonb; end if;
  select coalesce(jsonb_object_agg(h.username_key, h.thumb), '{}'::jsonb) into r from (
    select distinct on (h2.username_key) h2.username_key, h2.thumb from public.hub_users h2
    where h2.thumb is not null and (exists (select 1 from public.players p where p.user_id = h2.user_id and p.community_id = cid and p.status = 'approved')
       or exists (select 1 from public.memberships m where m.user_id = h2.user_id and m.community_id = cid))
    order by h2.username_key, h2.created_at limit 600) h;
  return r;
end $$;
revoke all on function public.pl_faces(int) from public, anon; grant execute on function public.pl_faces(int) to authenticated;

-- ---------------------------------------------------------------- moving to another alliance
create table if not exists public.pl_moves (
  id           uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  player_id    uuid not null references public.players(id) on delete cascade,
  from_alliance uuid not null references public.alliances(id) on delete cascade,
  to_alliance  uuid not null references public.alliances(id) on delete cascade,
  kind         text not null check (kind in ('permanent', 'temporary')),
  until_date   date,
  note         text not null default '' check (char_length(note) <= 200),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled', 'ended')),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  decided_by   uuid,
  check (from_alliance <> to_alliance),
  check ((kind = 'temporary') = (until_date is not null))
);
create index if not exists pl_moves_player_idx on public.pl_moves (player_id, status);
create index if not exists pl_moves_comm_idx on public.pl_moves (community_id, status);
alter table public.pl_moves enable row level security;
revoke all on public.pl_moves from anon, authenticated;

-- temporary moves that have run out send the player back to the first alliance
create or replace function public.pl_apply_returns(p_community uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  for m in select * from public.pl_moves where community_id = p_community and status = 'approved' and kind = 'temporary' and until_date < current_date loop
    update public.players set alliance_id = m.from_alliance where id = m.player_id and alliance_id = m.to_alliance;
    update public.pl_moves set status = 'ended' where id = m.id;
  end loop;
end $$;
revoke all on function public.pl_apply_returns(uuid) from public, anon, authenticated;

-- pl_me and pl_list now also run the returns (so they are no longer "stable")
create or replace function public.pl_me(p_server int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; p public.players;
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return jsonb_build_object('status', 'none'); end if;
  perform public.pl_apply_returns(cid);
  select * into p from public.players where user_id = (select auth.uid()) and community_id = cid;
  if public.is_leader(cid) then
    return jsonb_build_object('status', 'leader', 'name', coalesce(p.name, (select username from public.hub_users where user_id = (select auth.uid()))));
  end if;
  if not found then return jsonb_build_object('status', 'none'); end if;
  return jsonb_build_object('status', p.status, 'name', p.name, 'alliance_id', p.alliance_id, 'tag', (select tag from public.alliances where id = p.alliance_id));
end $$;
revoke all on function public.pl_me(int) from public, anon; grant execute on function public.pl_me(int) to authenticated;
create or replace function public.pl_list(p_community uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.pl_apply_returns(p_community);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'alliance_id', p.alliance_id, 'tag', a.tag, 'status', p.status, 'created_at', p.created_at)
    order by (p.status = 'pending') desc, a.tag, lower(p.name)), '[]'::jsonb)
  from public.players p join public.alliances a on a.id = p.alliance_id
  where p.community_id = p_community and public.can_manage(p_community, p.alliance_id));
end $$;
revoke all on function public.pl_list(uuid) from public, anon; grant execute on function public.pl_list(uuid) to authenticated;

-- a player asks to move
create or replace function public.pl_move_request(p_server int, p_to uuid, p_kind text, p_until date, p_note text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; p public.players; uid uuid := (select auth.uid());
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return jsonb_build_object('ok', false, 'error', 'no_server'); end if;
  perform public.pl_apply_returns(cid);
  select * into p from public.players where user_id = uid and community_id = cid and status = 'approved';
  if not found then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if p_kind not in ('permanent', 'temporary') then return jsonb_build_object('ok', false, 'error', 'bad_kind'); end if;
  if not exists (select 1 from public.alliances where id = p_to and community_id = cid) or p_to = p.alliance_id then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;
  if p_kind = 'temporary' and (p_until is null or p_until <= current_date or p_until > current_date + 120) then return jsonb_build_object('ok', false, 'error', 'bad_date'); end if;
  if p_kind = 'permanent' then p_until := null; end if;
  if exists (select 1 from public.pl_moves where player_id = p.id and status = 'pending') then return jsonb_build_object('ok', false, 'error', 'already_pending'); end if;
  if (select count(*) from public.pl_moves where player_id = p.id and created_at > now() - interval '1 day') >= 5 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  insert into public.pl_moves (community_id, player_id, from_alliance, to_alliance, kind, until_date, note)
    values (cid, p.id, p.alliance_id, p_to, p_kind, p_until, left(btrim(coalesce(p_note, '')), 200));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pl_move_request(int, uuid, text, date, text) from public, anon; grant execute on function public.pl_move_request(int, uuid, text, date, text) to authenticated;

-- my own request (pending) and my active temporary move
create or replace function public.pl_move_mine(p_server int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; p public.players; r jsonb;
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return '[]'::jsonb; end if;
  perform public.pl_apply_returns(cid);
  select * into p from public.players where user_id = (select auth.uid()) and community_id = cid;
  if not found then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'status', m.status, 'kind', m.kind, 'until', m.until_date, 'from_tag', fa.tag, 'to_tag', ta.tag, 'created_at', m.created_at) order by m.created_at desc), '[]'::jsonb) into r
  from public.pl_moves m join public.alliances fa on fa.id = m.from_alliance join public.alliances ta on ta.id = m.to_alliance
  where m.player_id = p.id and (m.status = 'pending' or (m.status = 'approved' and m.kind = 'temporary'));
  return r;
end $$;
revoke all on function public.pl_move_mine(int) from public, anon; grant execute on function public.pl_move_mine(int) to authenticated;

create or replace function public.pl_move_cancel(p_move uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.pl_moves m set status = 'cancelled', decided_at = now() where m.id = p_move and m.status = 'pending'
    and exists (select 1 from public.players p where p.id = m.player_id and p.user_id = (select auth.uid()));
  get diagnostics n = row_count;
  return jsonb_build_object('ok', n = 1);
end $$;
revoke all on function public.pl_move_cancel(uuid) from public, anon; grant execute on function public.pl_move_cancel(uuid) to authenticated;

-- leadership: the pending requests that involve an alliance this leader manages
create or replace function public.pl_move_list(p_community uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.pl_apply_returns(p_community);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', p.name, 'from_tag', fa.tag, 'to_tag', ta.tag, 'kind', m.kind, 'until', m.until_date, 'note', m.note,
    'can_approve', public.can_manage(p_community, m.to_alliance), 'created_at', m.created_at) order by m.created_at), '[]'::jsonb)
  from public.pl_moves m join public.players p on p.id = m.player_id join public.alliances fa on fa.id = m.from_alliance join public.alliances ta on ta.id = m.to_alliance
  where m.community_id = p_community and m.status = 'pending' and (public.can_manage(p_community, m.from_alliance) or public.can_manage(p_community, m.to_alliance)));
end $$;
revoke all on function public.pl_move_list(uuid) from public, anon; grant execute on function public.pl_move_list(uuid) to authenticated;

-- decide: the leaders of the alliance that receives the player approve; the leaders of either alliance may reject
create or replace function public.pl_move_decide(p_move uuid, p_approve boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.pl_moves; p public.players;
begin
  select * into m from public.pl_moves where id = p_move and status = 'pending';
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if p_approve then
    if not public.can_manage(m.community_id, m.to_alliance) then raise exception 'not_allowed' using errcode = '42501'; end if;
    select * into p from public.players where id = m.player_id;
    if not found or p.alliance_id <> m.from_alliance or p.status <> 'approved' then
      update public.pl_moves set status = 'cancelled', decided_at = now(), decided_by = (select auth.uid()) where id = p_move;
      return jsonb_build_object('ok', false, 'error', 'stale');
    end if;
    update public.players set alliance_id = m.to_alliance where id = m.player_id;
    update public.pl_moves set status = case when m.kind = 'permanent' then 'ended' else 'approved' end, decided_at = now(), decided_by = (select auth.uid()) where id = p_move;
  else
    if not (public.can_manage(m.community_id, m.to_alliance) or public.can_manage(m.community_id, m.from_alliance)) then raise exception 'not_allowed' using errcode = '42501'; end if;
    update public.pl_moves set status = 'rejected', decided_at = now(), decided_by = (select auth.uid()) where id = p_move;
  end if;
  insert into public.audit_log (community_id, user_id, action, detail) values (m.community_id, (select auth.uid()), case when p_approve then 'move_approve' else 'move_reject' end,
    jsonb_build_object('player', (select name from public.players where id = m.player_id), 'kind', m.kind));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pl_move_decide(uuid, boolean) from public, anon; grant execute on function public.pl_move_decide(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';

-- ===== migrations/018_vote_me.sql =====
-- A player votes for the Buffs poll with one button: the name is his own confirmed name (a leader votes with his login name). Re-runnable.
create or replace function public.bf_vote_me(p_round uuid, p_hp text default '', p_ms int default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); cid uuid; nm text;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  select g.community_id into cid from public.bf_rounds r join public.bf_groups g on g.id = r.group_id where r.id = p_round;
  if cid is null then return jsonb_build_object('ok', false, 'error', 'no_poll'); end if;
  select p.name into nm from public.players p where p.user_id = uid and p.community_id = cid and p.status = 'approved';
  if nm is null and public.is_leader(cid) then select h.username into nm from public.hub_users h where h.user_id = uid; end if;
  if nm is null then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  return public.bf_vote(p_round, nm, p_hp, p_ms);
end $$;
revoke all on function public.bf_vote_me(uuid, text, int) from public, anon;
grant execute on function public.bf_vote_me(uuid, text, int) to authenticated;
notify pgrst, 'reload schema';

-- ===== migrations/019_formation.sql =====
-- Formation test: private tests of a player (troop ratio, 3 heroes, 5 to 10 runs). Nobody but the player can read them.
-- Leadership can only see HOW MANY tests a player has done (fm_counts), never what is in them. Re-runnable.
create or replace function public.fm_valid_runs(r jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
declare x jsonb;
begin
  if r is null or jsonb_typeof(r) <> 'array' or jsonb_array_length(r) not between 5 and 10 then return false; end if;
  for x in select * from jsonb_array_elements(r) loop
    if jsonb_typeof(x) <> 'array' or jsonb_array_length(x) <> 2 or jsonb_typeof(x -> 0) <> 'number' or jsonb_typeof(x -> 1) <> 'number' then return false; end if;
    if (x ->> 0)::numeric not between 0 and 100000000 or (x ->> 1)::numeric not between 0 and 100000000 or (x ->> 0)::numeric <> floor((x ->> 0)::numeric) or (x ->> 1)::numeric <> floor((x ->> 1)::numeric) then return false; end if;
  end loop;
  return true;
end $$;

create table if not exists public.fm_tests (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  community_id uuid not null references public.communities(id) on delete cascade,
  inf          smallint not null check (inf between 0 and 100),
  cav          smallint not null check (cav between 0 and 100),
  arc          smallint not null check (arc between 0 and 100),
  heroes       text[] not null check (cardinality(heroes) = 3 and char_length(heroes[1]) between 1 and 24 and char_length(heroes[2]) between 1 and 24 and char_length(heroes[3]) between 1 and 24),
  opponent     text not null default '' check (char_length(opponent) <= 40),
  note         text not null default '' check (char_length(note) <= 80),
  runs         jsonb not null check (public.fm_valid_runs(runs)),
  created_at   timestamptz not null default now(),
  check (inf + cav + arc = 100)
);
create index if not exists fm_tests_user_idx on public.fm_tests (user_id, community_id, created_at desc);
create or replace function public.fm_limit() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.fm_tests where user_id = new.user_id and community_id = new.community_id) >= 100 then raise exception 'too_many_tests' using errcode = '23514'; end if;
  return new;
end $$;
drop trigger if exists fm_limit on public.fm_tests;
create trigger fm_limit before insert on public.fm_tests for each row execute function public.fm_limit();

alter table public.fm_tests enable row level security;
drop policy if exists fm_own_read on public.fm_tests; drop policy if exists fm_own_insert on public.fm_tests; drop policy if exists fm_own_delete on public.fm_tests; drop policy if exists fm_own_update on public.fm_tests;
create policy fm_own_read on public.fm_tests for select to authenticated using (user_id = (select auth.uid()));
create policy fm_own_insert on public.fm_tests for insert to authenticated with check (user_id = (select auth.uid()) and public.hub_member_of(community_id));
create policy fm_own_delete on public.fm_tests for delete to authenticated using (user_id = (select auth.uid()));
-- a player can correct his own test (only the content, never the owner or the server)
create policy fm_own_update on public.fm_tests for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.fm_tests from anon, authenticated;
grant select, insert, delete on public.fm_tests to authenticated;
grant update (inf, cav, arc, heroes, opponent, note, runs) on public.fm_tests to authenticated;

-- leadership: how many tests each player of the alliances it manages has done (a number only)
create or replace function public.fm_counts(p_community uuid) returns table (player_id uuid, tests bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, (select count(*) from public.fm_tests f where f.user_id = p.user_id and f.community_id = p.community_id)
  from public.players p where p.community_id = p_community and p.status = 'approved' and public.can_manage(p_community, p.alliance_id)
$$;
revoke all on function public.fm_counts(uuid) from public, anon; grant execute on function public.fm_counts(uuid) to authenticated;
notify pgrst, 'reload schema';

-- ===== migrations/020_tri_clash.sql =====
-- 020_tri_clash.sql : Tri-Alliance Clash planner. Re-runnable.
-- One event per alliance (type 'triclash', alliance_id set): the confirmed players of that alliance register with one tap (no form),
-- leadership of the alliance builds three balanced teams (Center, Left, Right) and a plan on the map, then publishes it.
--   * strength is NEVER asked here: leadership reads what it already has from Swordland (sw_power, or the squad number of the latest answers) and the numbers never reach the players;
--   * the map routes (which building connects to which) are the same for everybody: one row, written by the platform owner only.

alter table public.events drop constraint if exists events_type_check;
alter table public.events add constraint events_type_check check (type in ('flamedragon', 'swordland', 'kvk', 'triclash'));
insert into public.event_types (type, default_name, auto_create) values ('triclash', 'Tri-Alliance Clash', false) on conflict (type) do nothing;

create table if not exists public.tc_regs (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  player_name text not null check (char_length(player_name) between 1 and 40),
  name_key    text not null check (char_length(name_key) between 1 and 60),
  alliance_id uuid references public.alliances(id) on delete set null,
  created_at  timestamptz not null default now(),
  unique (event_id, user_id),
  unique (event_id, name_key)
);
alter table public.tc_regs enable row level security;
drop policy if exists tc_regs_manage on public.tc_regs;
create policy tc_regs_manage on public.tc_regs for all to authenticated using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

create table if not exists public.tc_state (
  event_id   uuid primary key references public.events(id) on delete cascade,
  state      jsonb not null default '{}'::jsonb check (pg_column_size(state) < 200000),
  updated_at timestamptz not null default now()
);
alter table public.tc_state enable row level security;
drop policy if exists tc_state_manage on public.tc_state;
create policy tc_state_manage on public.tc_state for all to authenticated using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

-- what players see after publishing: names, teams, targets and notes. No strength.
create table if not exists public.tc_published (
  event_id     uuid primary key references public.events(id) on delete cascade,
  snapshot     jsonb not null check (pg_column_size(snapshot) < 200000 and not (snapshot::text ~* '"(strength|power)"')),
  published_at timestamptz not null default now()
);
alter table public.tc_published enable row level security;
drop policy if exists tc_pub_read on public.tc_published; drop policy if exists tc_pub_write on public.tc_published;
create policy tc_pub_read on public.tc_published for select to authenticated using (public.ev_member(event_id) or public.can_manage_event(event_id));
create policy tc_pub_write on public.tc_published for all to authenticated using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

-- the routes of the map: [["A1","A2"],...]. One row for the whole site. Everybody signed in reads it, only the platform owner writes it.
create table if not exists public.tc_routes (
  id    smallint primary key default 1 check (id = 1),
  edges jsonb not null check (jsonb_typeof(edges) = 'array' and pg_column_size(edges) < 60000),
  updated_at timestamptz not null default now()
);
alter table public.tc_routes enable row level security;
drop policy if exists tc_routes_read on public.tc_routes; drop policy if exists tc_routes_write on public.tc_routes;
create policy tc_routes_read on public.tc_routes for select to authenticated using (true);
create policy tc_routes_write on public.tc_routes for all to authenticated using (public.is_platform_admin()) with check (public.is_platform_admin());

revoke all on public.tc_regs, public.tc_state, public.tc_published, public.tc_routes from anon, authenticated;
grant select, delete on public.tc_regs to authenticated;
grant select, insert, update, delete on public.tc_state, public.tc_published to authenticated;
grant select, insert, update on public.tc_routes to authenticated;

-- a player registers with one tap (his in-game name is the one of his confirmed player)
create or replace function public.tc_register(p_event uuid, p_hp text default '', p_ms int default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ev public.events; uid uuid := (select auth.uid()); nm text; k text;
begin
  select * into ev from public.events where id = p_event and type = 'triclash';
  if not found or uid is null or not public.ev_member(p_event) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if ev.status <> 'open' or (ev.opens_at is not null and now() < ev.opens_at) or (ev.closes_at is not null and now() >= ev.closes_at) then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', true); end if;
  if not public.fd_hit('tc:' || uid::text, 600, 30) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  select p.name into nm from public.players p where p.user_id = uid and p.community_id = ev.community_id and p.status = 'approved' limit 1;
  if nm is null then select h.username into nm from public.hub_users h where h.user_id = uid; end if;
  if nm is null then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  k := public.fd_name_key(nm);
  if exists (select 1 from public.tc_regs where event_id = p_event and user_id = uid) then return jsonb_build_object('ok', true, 'already', true); end if;
  if (select count(*) from public.tc_regs where event_id = p_event) >= 300 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  insert into public.tc_regs (event_id, user_id, player_name, name_key, alliance_id) values (p_event, uid, nm, k, ev.alliance_id) on conflict do nothing;
  return jsonb_build_object('ok', true, 'already', false);
end $$;

-- a player takes his registration back (only while registration is open)
create or replace function public.tc_unregister(p_event uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ev public.events; uid uuid := (select auth.uid());
begin
  select * into ev from public.events where id = p_event and type = 'triclash';
  if not found or uid is null or not public.ev_member(p_event) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if ev.status <> 'open' or (ev.closes_at is not null and now() >= ev.closes_at) then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  delete from public.tc_regs where event_id = p_event and user_id = uid;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.tc_my(p_event uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.tc_regs;
begin
  if (select auth.uid()) is null or not public.ev_member(p_event) then return jsonb_build_object('ok', false); end if;
  select * into r from public.tc_regs where event_id = p_event and user_id = (select auth.uid());
  return jsonb_build_object('ok', true, 'found', r.id is not null, 'name', r.player_name);
end $$;

-- leadership only: the strength we already know for the registered players (never shown to players)
create or replace function public.tc_strengths(p_event uuid) returns table (name_key text, power bigint, source text)
language sql stable security definer set search_path = '' as $$
  select r.name_key, coalesce(p.power, a.squad) as power, case when p.power is not null then 'power' when a.squad is not null then 'squad' else null end
  from public.tc_regs r join public.events e on e.id = r.event_id
  left join public.sw_power p on p.community_id = e.community_id and p.alliance_id is not distinct from e.alliance_id and p.name_key = r.name_key and p.power > 0
  left join lateral (
    select s.squad from public.sw_answers s join public.events se on se.id = s.event_id
    where se.type = 'swordland' and se.alliance_id is not distinct from e.alliance_id and s.name_key = r.name_key and s.squad > 0 order by s.updated_at desc limit 1
  ) a on true
  where r.event_id = p_event and public.can_manage_event(p_event)
$$;
revoke all on function public.tc_register(uuid, text, int), public.tc_unregister(uuid), public.tc_my(uuid), public.tc_strengths(uuid) from public, anon;
grant execute on function public.tc_register(uuid, text, int), public.tc_unregister(uuid), public.tc_my(uuid), public.tc_strengths(uuid) to authenticated;

notify pgrst, 'reload schema';

-- ===== migrations/021_schedule_sharing.sql =====
-- 021_schedule_sharing.sql : each alliance chooses whether the other alliances of its server may see its schedule. Re-runnable.
--   share_schedule = true (default, as before): every member of the server sees it.  false: only the players and the leadership of that alliance (and the owner) see it.
alter table public.alliances add column if not exists share_schedule boolean not null default true;

-- can the person see the schedule of this alliance?
create or replace function public.sc_can_see(p_community uuid, p_alliance uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.hub_member_of(p_community) and (
    coalesce((select a.share_schedule from public.alliances a where a.id = p_alliance), true)
    or public.ac_has(p_alliance) or public.can_manage(p_community, p_alliance))
$$;
revoke all on function public.sc_can_see(uuid, uuid) from public, anon; grant execute on function public.sc_can_see(uuid, uuid) to authenticated;

drop policy if exists sc_types_read on public.sc_types;
create policy sc_types_read on public.sc_types for select to authenticated using (public.sc_can_see(community_id, alliance_id));
drop policy if exists sc_events_read on public.sc_events;
create policy sc_events_read on public.sc_events for select to authenticated using (public.sc_can_see(community_id, alliance_id));

-- the alliances of the server whose schedule I may open (for the menu)
create or replace function public.sc_visible(p_community uuid) returns uuid[]
language sql stable security definer set search_path = '' as $$
  select coalesce(array_agg(a.id), '{}') from public.alliances a where a.community_id = p_community and public.sc_can_see(p_community, a.id)
$$;
revoke all on function public.sc_visible(uuid) from public, anon; grant execute on function public.sc_visible(uuid) to authenticated;

-- leadership of the alliance switches sharing on or off
create or replace function public.sc_set_sharing(p_alliance uuid, p_share boolean) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  select community_id into cid from public.alliances where id = p_alliance;
  if cid is null or not public.can_manage(cid, p_alliance) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  update public.alliances set share_schedule = coalesce(p_share, true) where id = p_alliance;
  return jsonb_build_object('ok', true, 'share', coalesce(p_share, true));
end $$;
revoke all on function public.sc_set_sharing(uuid, boolean) from public, anon; grant execute on function public.sc_set_sharing(uuid, boolean) to authenticated;
notify pgrst, 'reload schema';
