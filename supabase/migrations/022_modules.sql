-- 022_modules.sql : each alliance chooses which features and events its players see. Re-runnable.
-- Keys: buffs, formation, rally, swordland, flamedragon, kvk, triclash. The Schedule is always on.
-- "off" only HIDES: nothing is deleted, switching on again brings everything back. Leadership is never affected.
create table if not exists public.alliance_modules (
  alliance_id  uuid primary key references public.alliances(id) on delete cascade,
  community_id uuid not null references public.communities(id) on delete cascade,
  off          text[] not null default '{}' check (off <@ array['buffs','formation','rally','swordland','flamedragon','kvk','triclash']::text[]),
  updated_at   timestamptz not null default now()
);
alter table public.alliance_modules enable row level security;
drop policy if exists mod_read on public.alliance_modules;
create policy mod_read on public.alliance_modules for select to authenticated using (public.hub_member_of(community_id));
revoke all on public.alliance_modules from anon, authenticated; grant select on public.alliance_modules to authenticated;

-- the alliance of the logged-in approved player of this server (leaders: null, they are never limited)
create or replace function public.my_alliance(p_community uuid) returns uuid language sql stable security definer set search_path = '' as $$
  select case when public.is_leader(p_community) then null
    else (select p.alliance_id from public.players p where p.user_id = (select auth.uid()) and p.community_id = p_community and p.status = 'approved' limit 1) end
$$;
create or replace function public.mod_off(p_alliance uuid, p_key text) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select p_key = any (m.off) from public.alliance_modules m where m.alliance_id = p_alliance), false)
$$;
-- is this event hidden from the person because his alliance switched its type off?
create or replace function public.mod_hidden_event(p_community uuid, p_alliance uuid, p_type text) returns boolean language sql stable security definer set search_path = '' as $$
  select public.mod_off(coalesce(p_alliance, public.my_alliance(p_community)), p_type)
    and not public.is_leader(p_community)
$$;
revoke all on function public.my_alliance(uuid), public.mod_off(uuid, text), public.mod_hidden_event(uuid, uuid, text) from public, anon;
grant execute on function public.my_alliance(uuid), public.mod_off(uuid, text), public.mod_hidden_event(uuid, uuid, text) to authenticated;

create or replace function public.mod_set(p_alliance uuid, p_off text[]) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; o text[];
begin
  select community_id into cid from public.alliances where id = p_alliance;
  if cid is null or not public.can_manage(cid, p_alliance) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  o := coalesce((select array_agg(distinct x order by x) from unnest(coalesce(p_off, '{}')) x), '{}');
  if not (o <@ array['buffs','formation','rally','swordland','flamedragon','kvk','triclash']::text[]) then return jsonb_build_object('ok', false, 'error', 'bad_key'); end if;
  insert into public.alliance_modules (alliance_id, community_id, off, updated_at) values (p_alliance, cid, o, now())
    on conflict (alliance_id) do update set off = excluded.off, updated_at = now();
  insert into public.audit_log (community_id, user_id, action, detail) values (cid, (select auth.uid()), 'modules_set', jsonb_build_object('alliance', p_alliance, 'off', o));
  return jsonb_build_object('ok', true, 'off', o);
end $$;
revoke all on function public.mod_set(uuid, text[]) from public, anon; grant execute on function public.mod_set(uuid, text[]) to authenticated;

-- events: hidden from the players of an alliance that switched that type off (leadership still sees all)
drop policy if exists events_read on public.events;
create policy events_read on public.events for select to authenticated
  using (public.ev_manage(community_id, alliance_id)
         or (status <> 'draft' and case when alliance_id is null then public.hub_member_of(community_id) else public.ac_has(alliance_id) end
             and not public.mod_hidden_event(community_id, alliance_id, type)));
-- everything that reads "am I a member of this event" (plans, registrations) follows the same rule
create or replace function public.ev_member(p_event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event
    and case when e.alliance_id is null then public.hub_member_of(e.community_id) else (public.ac_has(e.alliance_id)) end
    and not public.mod_hidden_event(e.community_id, e.alliance_id, e.type))
$$;
-- formation tests: no new test while the alliance has the module off
drop policy if exists fm_own_insert on public.fm_tests;
create policy fm_own_insert on public.fm_tests for insert to authenticated
  with check (user_id = (select auth.uid()) and public.hub_member_of(community_id) and not public.mod_hidden_event(community_id, null, 'formation'));
-- buffs: no vote while the alliance has the module off
create or replace function public.bf_vote_me(p_round uuid, p_hp text default '', p_ms int default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); cid uuid; nm text;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  select g.community_id into cid from public.bf_rounds r join public.bf_groups g on g.id = r.group_id where r.id = p_round;
  if cid is null then return jsonb_build_object('ok', false, 'error', 'no_poll'); end if;
  if public.mod_hidden_event(cid, null, 'buffs') then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  select p.name into nm from public.players p where p.user_id = uid and p.community_id = cid and p.status = 'approved';
  if nm is null and public.is_leader(cid) then select h.username into nm from public.hub_users h where h.user_id = uid; end if;
  if nm is null then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  return public.bf_vote(p_round, nm, p_hp, p_ms);
end $$;
notify pgrst, 'reload schema';
