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
