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
