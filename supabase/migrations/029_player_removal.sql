-- 029_player_removal.sql : removing a player no longer deletes anything.
-- A leader's "Remove" sets the player to status 'removed': access stops at once, the name stays reserved, the account and the player's
-- private data (Bear Hunt log, formation tests, profile) are kept. A server owner can restore the player, or delete him for good.
alter table public.players add column if not exists removed_at timestamptz;
alter table public.players add column if not exists removed_by uuid;
alter table public.players drop constraint if exists players_status_check;
alter table public.players add constraint players_status_check check (status in ('pending', 'approved', 'rejected', 'removed'));

-- leadership list: owners also see the removed players
create or replace function public.pl_list(p_community uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.pl_apply_returns(p_community);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'alliance_id', p.alliance_id, 'tag', a.tag, 'status', p.status, 'created_at', p.created_at, 'removed_at', p.removed_at)
    order by (p.status = 'pending') desc, a.tag, lower(p.name)), '[]'::jsonb)
  from public.players p join public.alliances a on a.id = p.alliance_id
  where p.community_id = p_community and public.can_manage(p_community, p.alliance_id)
    and (p.status <> 'removed' or public.is_owner(p_community)));
end $$;
revoke all on function public.pl_list(uuid) from public, anon; grant execute on function public.pl_list(uuid) to authenticated;

-- an approved player is set aside (can be restored); a player who was never confirmed has no data and is deleted as before
create or replace function public.pl_remove(p_player uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  select * into p from public.players where id = p_player;
  if not found or not public.can_manage(p.community_id, p.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p.status = 'removed' then return jsonb_build_object('ok', true, 'kept', true); end if;
  if p.status = 'approved' then
    update public.players set status = 'removed', removed_at = now(), removed_by = (select auth.uid()) where id = p_player;
    insert into public.audit_log (community_id, user_id, action, detail) values (p.community_id, (select auth.uid()), 'player_remove', jsonb_build_object('name', p.name, 'kept', true));
    return jsonb_build_object('ok', true, 'kept', true);
  end if;
  delete from public.players where id = p_player;
  if not exists (select 1 from public.memberships where user_id = p.user_id) and not exists (select 1 from public.players where user_id = p.user_id) then
    delete from auth.users where id = p.user_id;
  end if;
  insert into public.audit_log (community_id, user_id, action, detail) values (p.community_id, (select auth.uid()), 'player_remove', jsonb_build_object('name', p.name));
  return jsonb_build_object('ok', true, 'kept', false);
end $$;

-- a server owner puts a removed player back
create or replace function public.pl_restore(p_player uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  select * into p from public.players where id = p_player;
  if not found or not public.is_owner(p.community_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p.status <> 'removed' then return jsonb_build_object('ok', false, 'error', 'not_removed'); end if;
  update public.players set status = 'approved', removed_at = null, removed_by = null, decided_at = now(), decided_by = (select auth.uid()) where id = p_player;
  insert into public.audit_log (community_id, user_id, action, detail) values (p.community_id, (select auth.uid()), 'player_restore', jsonb_build_object('name', p.name));
  return jsonb_build_object('ok', true);
end $$;

-- a server owner deletes a removed player for good: the account and all his data go, the name is free again
create or replace function public.pl_purge(p_player uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  select * into p from public.players where id = p_player;
  if not found or not public.is_owner(p.community_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p.status <> 'removed' then return jsonb_build_object('ok', false, 'error', 'not_removed'); end if;
  delete from public.players where id = p_player;
  if not exists (select 1 from public.memberships where user_id = p.user_id) and not exists (select 1 from public.players where user_id = p.user_id) then
    delete from auth.users where id = p.user_id;
  end if;
  insert into public.audit_log (community_id, user_id, action, detail) values (p.community_id, (select auth.uid()), 'player_purge', jsonb_build_object('name', p.name));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pl_remove(uuid), public.pl_restore(uuid), public.pl_purge(uuid) from public, anon;
grant execute on function public.pl_remove(uuid), public.pl_restore(uuid), public.pl_purge(uuid) to authenticated;
notify pgrst, 'reload schema';
