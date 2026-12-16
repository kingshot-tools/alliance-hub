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
