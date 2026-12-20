-- 023_transfers.sql : Transfer season. Re-runnable.
-- Server owners create the transfer SEASONS (dates, tickets for the server). A TRANSFER MANAGER (normally the King of that period) is named for a season.
-- Each alliance keeps its own private table of scouted players per season. Approval needs N leaders (set per alliance, 0 = automatic).
-- The manager sees the approved players of all alliances and sends the invites, limited by the tickets. Alliances may share their list with the other alliances (off by default).

create table if not exists public.tr_seasons (
  id           uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  name         text not null check (char_length(name) between 2 and 60),
  starts_on    date not null,
  ends_on      date not null check (ends_on >= starts_on),
  tickets      int  not null default 0 check (tickets between 0 and 5000),
  manager_user uuid references auth.users(id) on delete set null,
  manager_name text check (char_length(manager_name) <= 40),
  created_at   timestamptz not null default now()
);
create index if not exists tr_seasons_c on public.tr_seasons (community_id, starts_on desc);
create table if not exists public.tr_alloc (
  season_id   uuid not null references public.tr_seasons(id) on delete cascade,
  alliance_id uuid not null references public.alliances(id) on delete cascade,
  tickets     int  not null default 0 check (tickets between 0 and 5000),
  primary key (season_id, alliance_id)
);
create table if not exists public.tr_settings (
  alliance_id  uuid primary key references public.alliances(id) on delete cascade,
  community_id uuid not null references public.communities(id) on delete cascade,
  approvals    smallint not null default 1 check (approvals between 0 and 5),
  share        boolean not null default false,
  fields       text[] not null default '{Kills,Hero level}' check (cardinality(fields) <= 20),
  updated_at   timestamptz not null default now()
);
create table if not exists public.tr_cands (
  id           uuid primary key default gen_random_uuid(),
  season_id    uuid not null references public.tr_seasons(id) on delete cascade,
  community_id uuid not null references public.communities(id) on delete cascade,
  alliance_id  uuid not null references public.alliances(id) on delete cascade,
  name         text not null check (char_length(name) between 1 and 40),
  player_id    text not null check (char_length(player_id) between 1 and 20),
  power        bigint check (power >= 0),
  server       text check (char_length(server) <= 12),
  alliance_now text check (char_length(alliance_now) <= 20),
  data         jsonb not null default '{}'::jsonb check (pg_column_size(data) < 4000),
  note         text check (char_length(note) <= 300),
  shot         text check (char_length(shot) <= 215000),
  status       text not null default 'scouted' check (status in ('scouted', 'approved', 'invited', 'arrived')),
  created_by   uuid default auth.uid(),
  created_at   timestamptz not null default now(),
  invited_at   timestamptz,
  unique (season_id, alliance_id, player_id)
);
create index if not exists tr_cands_s on public.tr_cands (season_id, alliance_id);
create table if not exists public.tr_approvals (
  cand_id uuid not null references public.tr_cands(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  at timestamptz not null default now(),
  primary key (cand_id, user_id)
);
alter table public.tr_seasons enable row level security; alter table public.tr_alloc enable row level security; alter table public.tr_settings enable row level security;
alter table public.tr_cands enable row level security; alter table public.tr_approvals enable row level security;

create or replace function public.tr_is_manager(p_season uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tr_seasons s where s.id = p_season and (s.manager_user = (select auth.uid()) or public.is_owner(s.community_id)))
$$;
create or replace function public.tr_can_see_season(p_season uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.tr_seasons s where s.id = p_season and (public.is_leader(s.community_id) or s.manager_user = (select auth.uid())))
$$;
create or replace function public.tr_shared(p_alliance uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select t.share from public.tr_settings t where t.alliance_id = p_alliance), false)
$$;
revoke all on function public.tr_is_manager(uuid), public.tr_can_see_season(uuid), public.tr_shared(uuid) from public, anon;
grant execute on function public.tr_is_manager(uuid), public.tr_can_see_season(uuid), public.tr_shared(uuid) to authenticated;

drop policy if exists tr_seasons_read on public.tr_seasons; drop policy if exists tr_seasons_write on public.tr_seasons;
create policy tr_seasons_read on public.tr_seasons for select to authenticated using (public.is_leader(community_id) or manager_user = (select auth.uid()));
create policy tr_seasons_write on public.tr_seasons for all to authenticated using (public.is_owner(community_id)) with check (public.is_owner(community_id));
drop policy if exists tr_alloc_read on public.tr_alloc; drop policy if exists tr_alloc_write on public.tr_alloc;
create policy tr_alloc_read on public.tr_alloc for select to authenticated using (public.tr_can_see_season(season_id));
create policy tr_alloc_write on public.tr_alloc for all to authenticated using (public.tr_is_manager(season_id)) with check (public.tr_is_manager(season_id));
drop policy if exists tr_set_read on public.tr_settings; drop policy if exists tr_set_write on public.tr_settings;
create policy tr_set_read on public.tr_settings for select to authenticated using (public.is_leader(community_id));
create policy tr_set_write on public.tr_settings for all to authenticated using (public.can_manage(community_id, alliance_id)) with check (public.can_manage(community_id, alliance_id));
drop policy if exists tr_cands_read on public.tr_cands; drop policy if exists tr_cands_ins on public.tr_cands; drop policy if exists tr_cands_upd on public.tr_cands; drop policy if exists tr_cands_del on public.tr_cands;
create policy tr_cands_read on public.tr_cands for select to authenticated using (
  public.can_manage(community_id, alliance_id)
  or (public.tr_shared(alliance_id) and public.is_leader(community_id))
  or (status in ('approved', 'invited', 'arrived') and exists (select 1 from public.tr_seasons s where s.id = season_id and s.manager_user = (select auth.uid()))));
create policy tr_cands_ins on public.tr_cands for insert to authenticated with check (public.can_manage(community_id, alliance_id)
  and exists (select 1 from public.tr_seasons s where s.id = season_id and s.community_id = tr_cands.community_id));
create policy tr_cands_upd on public.tr_cands for update to authenticated using (public.can_manage(community_id, alliance_id)) with check (public.can_manage(community_id, alliance_id));
create policy tr_cands_del on public.tr_cands for delete to authenticated using (public.can_manage(community_id, alliance_id));

revoke all on public.tr_seasons, public.tr_alloc, public.tr_settings, public.tr_cands, public.tr_approvals from anon, authenticated;
grant select, insert, update, delete on public.tr_seasons, public.tr_alloc, public.tr_settings to authenticated;
grant select, delete on public.tr_cands to authenticated;
grant insert (season_id, community_id, alliance_id, name, player_id, power, server, alliance_now, data, note, shot) on public.tr_cands to authenticated;
grant update (name, player_id, power, server, alliance_now, data, note, shot) on public.tr_cands to authenticated;
-- the manager cannot change the season's name or dates, only the owner: split the grants
revoke update on public.tr_seasons from authenticated; grant update (name, starts_on, ends_on, tickets) on public.tr_seasons to authenticated;

-- a new candidate starts as Scouted, or Approved when the alliance needs no approval
create or replace function public.tr_cand_before() returns trigger language plpgsql security definer set search_path = '' as $$
declare need smallint;
begin
  select coalesce((select approvals from public.tr_settings where alliance_id = new.alliance_id), 1) into need;
  new.status := case when need = 0 then 'approved' else 'scouted' end; new.invited_at := null; new.created_by := (select auth.uid());
  return new;
end $$;
drop trigger if exists tr_cand_before on public.tr_cands;
create trigger tr_cand_before before insert on public.tr_cands for each row execute function public.tr_cand_before();

create or replace function public.tr_approve(p_cand uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.tr_cands; need smallint; n int; uid uuid := (select auth.uid());
begin
  select * into c from public.tr_cands where id = p_cand;
  if c.id is null or not public.can_manage(c.community_id, c.alliance_id) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if c.status <> 'scouted' then return jsonb_build_object('ok', false, 'error', 'wrong_status'); end if;
  insert into public.tr_approvals (cand_id, user_id) values (p_cand, uid) on conflict do nothing;
  select coalesce((select approvals from public.tr_settings where alliance_id = c.alliance_id), 1) into need;
  select count(*) into n from public.tr_approvals where cand_id = p_cand;
  if n >= greatest(need, 1) then update public.tr_cands set status = 'approved' where id = p_cand; return jsonb_build_object('ok', true, 'status', 'approved', 'count', n, 'need', need); end if;
  return jsonb_build_object('ok', true, 'status', 'scouted', 'count', n, 'need', need);
end $$;

drop function if exists public.tr_used(uuid);
create or replace function public.tr_used(p_season uuid) returns table (alliance_id uuid, used int, alloc int)
language sql stable security definer set search_path = '' as $$
  select a.id, (select count(*)::int from public.tr_cands c where c.season_id = p_season and c.alliance_id = a.id and c.status in ('invited', 'arrived')),
         (select t.tickets from public.tr_alloc t where t.season_id = p_season and t.alliance_id = a.id)
  from public.alliances a join public.tr_seasons s on s.id = p_season and s.community_id = a.community_id where public.tr_can_see_season(p_season)
$$;

create or replace function public.tr_invite(p_cand uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.tr_cands; s public.tr_seasons; used_all int; used_al int; al int;
begin
  select * into c from public.tr_cands where id = p_cand; select * into s from public.tr_seasons where id = c.season_id;
  if c.id is null or not public.tr_is_manager(c.season_id) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if c.status <> 'approved' then return jsonb_build_object('ok', false, 'error', 'wrong_status'); end if;
  select count(*) into used_all from public.tr_cands where season_id = c.season_id and status in ('invited', 'arrived');
  if used_all >= s.tickets then return jsonb_build_object('ok', false, 'error', 'no_tickets_server'); end if;
  select tickets into al from public.tr_alloc where season_id = c.season_id and alliance_id = c.alliance_id;
  if al is not null then
    select count(*) into used_al from public.tr_cands where season_id = c.season_id and alliance_id = c.alliance_id and status in ('invited', 'arrived');
    if used_al >= al then return jsonb_build_object('ok', false, 'error', 'no_tickets_alliance'); end if;
  end if;
  update public.tr_cands set status = 'invited', invited_at = now() where id = p_cand;
  return jsonb_build_object('ok', true, 'status', 'invited');
end $$;

-- arrived: the manager or the leadership of the alliance. undo: only the manager (invited -> approved, arrived -> invited)
create or replace function public.tr_arrived(p_cand uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.tr_cands;
begin
  select * into c from public.tr_cands where id = p_cand;
  if c.id is null or not (public.tr_is_manager(c.season_id) or public.can_manage(c.community_id, c.alliance_id)) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if c.status <> 'invited' then return jsonb_build_object('ok', false, 'error', 'wrong_status'); end if;
  update public.tr_cands set status = 'arrived' where id = p_cand; return jsonb_build_object('ok', true, 'status', 'arrived');
end $$;
create or replace function public.tr_undo(p_cand uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.tr_cands; ns text;
begin
  select * into c from public.tr_cands where id = p_cand;
  if c.id is null or not public.tr_is_manager(c.season_id) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  ns := case c.status when 'arrived' then 'invited' when 'invited' then 'approved' else null end;
  if ns is null then return jsonb_build_object('ok', false, 'error', 'wrong_status'); end if;
  update public.tr_cands set status = ns, invited_at = case when ns = 'approved' then null else invited_at end where id = p_cand; return jsonb_build_object('ok', true, 'status', ns);
end $$;

-- the owner names the transfer manager of a season by his in-game name (he must have an account on this server). Empty name = nobody.
create or replace function public.tr_set_manager(p_season uuid, p_name text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s public.tr_seasons; u uuid; nm text; sn int;
begin
  select * into s from public.tr_seasons where id = p_season;
  if s.id is null or not public.is_owner(s.community_id) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if coalesce(trim(p_name), '') = '' then update public.tr_seasons set manager_user = null, manager_name = null where id = p_season; return jsonb_build_object('ok', true, 'name', null); end if;
  select server_number into sn from public.communities where id = s.community_id;
  select h.user_id, h.username into u, nm from public.hub_users h where h.server_number = sn and h.username_key = public.fd_name_key(p_name);
  if u is null then return jsonb_build_object('ok', false, 'error', 'no_account'); end if;
  update public.tr_seasons set manager_user = u, manager_name = nm where id = p_season;
  insert into public.audit_log (community_id, user_id, action, detail) values (s.community_id, (select auth.uid()), 'transfer_manager', jsonb_build_object('season', p_season, 'manager', nm));
  return jsonb_build_object('ok', true, 'name', nm);
end $$;
revoke all on function public.tr_approve(uuid), public.tr_used(uuid), public.tr_invite(uuid), public.tr_arrived(uuid), public.tr_undo(uuid), public.tr_set_manager(uuid, text) from public, anon;
grant execute on function public.tr_approve(uuid), public.tr_used(uuid), public.tr_invite(uuid), public.tr_arrived(uuid), public.tr_undo(uuid), public.tr_set_manager(uuid, text) to authenticated;

-- how many leaders approved each candidate of a season (only the ones the caller's leadership manages), and whether I did
create or replace function public.tr_counts(p_season uuid) returns table (cand_id uuid, n int, mine boolean)
language sql stable security definer set search_path = '' as $$
  select c.id, (select count(*)::int from public.tr_approvals a where a.cand_id = c.id),
         exists (select 1 from public.tr_approvals a where a.cand_id = c.id and a.user_id = (select auth.uid()))
  from public.tr_cands c where c.season_id = p_season and public.can_manage(c.community_id, c.alliance_id)
$$;
revoke all on function public.tr_counts(uuid) from public, anon; grant execute on function public.tr_counts(uuid) to authenticated;
notify pgrst, 'reload schema';
