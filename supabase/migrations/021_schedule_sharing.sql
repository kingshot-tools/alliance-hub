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
