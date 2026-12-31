-- 033: leadership counts as players of their alliance.
-- * a leader of ONE alliance is at once a confirmed player of that alliance
-- * an owner / a leader of all alliances picks the alliance he represents (leader_home_set); until then pl_me says needs_alliance
-- Re-runnable.

create or replace function public.leader_player_sync(p_community uuid, p_user uuid, p_alliance uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare nm text; k text;
begin
  if p_alliance is null then return; end if;
  select username into nm from public.hub_users where user_id = p_user;
  if nm is null then return; end if;
  k := public.fd_name_key(nm);
  if exists (select 1 from public.players where community_id = p_community and user_id = p_user) then
    update public.players set alliance_id = p_alliance, status = 'approved', decided_at = coalesce(decided_at, now()), removed_at = null
      where community_id = p_community and user_id = p_user and (alliance_id <> p_alliance or status <> 'approved');
  elsif not exists (select 1 from public.players where community_id = p_community and name_key = k) then
    insert into public.players (user_id, community_id, alliance_id, name, name_key, status, decided_at, decided_by)
    values (p_user, p_community, p_alliance, nm, k, 'approved', now(), p_user);
  end if;
end $$;
revoke all on function public.leader_player_sync(uuid, uuid, uuid) from public, anon, authenticated;

-- leader_add / leader_set: keep the player row in step
create or replace function public.leader_membership_sync() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.role = 'leader' and new.alliance_id is not null then perform public.leader_player_sync(new.community_id, new.user_id, new.alliance_id); end if;
  return new;
end $$;
drop trigger if exists leader_membership_sync on public.memberships;
create trigger leader_membership_sync after insert or update of alliance_id, role on public.memberships
  for each row execute function public.leader_membership_sync();

-- the alliance a leader / owner represents
create or replace function public.leader_home_set(p_server int, p_alliance uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; uid uuid := (select auth.uid()); nm text; k text;
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return jsonb_build_object('ok', false, 'error', 'no_server'); end if;
  if not public.is_leader(cid) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if not exists (select 1 from public.alliances where id = p_alliance and community_id = cid) then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;
  -- a leader tied to alliances may only pick one of them
  if not public.is_platform_admin() and not exists (select 1 from public.memberships m where m.user_id = uid and m.community_id = cid and (m.alliance_id is null or m.alliance_id = p_alliance)) then
    return jsonb_build_object('ok', false, 'error', 'not_yours');
  end if;
  select username into nm from public.hub_users where user_id = uid;
  if nm is null then select coalesce(raw_user_meta_data ->> 'name', split_part(email, '@', 1)) into nm from auth.users where id = uid; end if;
  nm := btrim(coalesce(nm, ''));
  if char_length(nm) < 2 then return jsonb_build_object('ok', false, 'error', 'no_name'); end if;
  k := public.fd_name_key(nm);
  if exists (select 1 from public.players where community_id = cid and user_id = uid) then
    update public.players set alliance_id = p_alliance, status = 'approved', decided_at = coalesce(decided_at, now()), removed_at = null where community_id = cid and user_id = uid;
  else
    if exists (select 1 from public.players where community_id = cid and name_key = k) then return jsonb_build_object('ok', false, 'error', 'name_taken'); end if;
    insert into public.players (user_id, community_id, alliance_id, name, name_key, status, decided_at, decided_by) values (uid, cid, p_alliance, nm, k, 'approved', now(), uid);
  end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.leader_home_set(int, uuid) from public, anon; grant execute on function public.leader_home_set(int, uuid) to authenticated;

-- pl_me: a leader also gets his alliance (or needs_alliance)
create or replace function public.pl_me(p_server int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; p public.players; uid uuid := (select auth.uid());
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return jsonb_build_object('status', 'none'); end if;
  perform public.pl_apply_returns(cid);
  select * into p from public.players where user_id = uid and community_id = cid;
  if public.is_leader(cid) then
    return jsonb_build_object('status', 'leader', 'name', coalesce(p.name, (select username from public.hub_users where user_id = uid)),
      'alliance_id', case when p.status = 'approved' then p.alliance_id end,
      'tag', case when p.status = 'approved' then (select tag from public.alliances where id = p.alliance_id) end,
      'needs_alliance', not coalesce(p.status = 'approved', false));
  end if;
  if not found then return jsonb_build_object('status', 'none'); end if;
  return jsonb_build_object('status', p.status, 'name', p.name, 'alliance_id', p.alliance_id, 'tag', (select tag from public.alliances where id = p.alliance_id));
end $$;
revoke all on function public.pl_me(int) from public, anon; grant execute on function public.pl_me(int) to authenticated;

-- the leaders that exist now (alliance leaders only; owners choose themselves)
do $$ declare m record;
begin
  for m in select distinct on (user_id, community_id) user_id, community_id, alliance_id from public.memberships where role = 'leader' and alliance_id is not null order by user_id, community_id, created_at loop
    perform public.leader_player_sync(m.community_id, m.user_id, m.alliance_id);
  end loop;
end $$;

notify pgrst, 'reload schema';
