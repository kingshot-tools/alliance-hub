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
