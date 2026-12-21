-- 031_tc_legions.sql : Tri-Alliance Clash has Legion 1 and Legion 2, like Swordland.
-- A player picks his legion when he registers (and can change it while registration is open); leadership can change it any time.
-- Each legion has its own three teams and its own map plan (kept in tc_state / tc_published, see leadtc.js).
alter table public.tc_regs add column if not exists legion smallint not null default 1;
alter table public.tc_regs drop constraint if exists tc_regs_legion_check;
alter table public.tc_regs add constraint tc_regs_legion_check check (legion in (1, 2));
grant update (legion) on public.tc_regs to authenticated;      -- the policy tc_regs_manage limits it to leadership of the event

drop function if exists public.tc_register(uuid, text, int);
create or replace function public.tc_register(p_event uuid, p_hp text default '', p_ms int default 0, p_legion int default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ev public.events; uid uuid := (select auth.uid()); nm text; k text;
begin
  select * into ev from public.events where id = p_event and type = 'triclash';
  if not found or uid is null or not public.ev_member(p_event) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if ev.status <> 'open' or (ev.opens_at is not null and now() < ev.opens_at) or (ev.closes_at is not null and now() >= ev.closes_at) then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', true); end if;
  if p_legion is null or p_legion not in (1, 2) then return jsonb_build_object('ok', false, 'error', 'bad_legion'); end if;
  if not public.fd_hit('tc:' || uid::text, 600, 30) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  select p.name into nm from public.players p where p.user_id = uid and p.community_id = ev.community_id and p.status = 'approved' limit 1;
  if nm is null then select h.username into nm from public.hub_users h where h.user_id = uid; end if;
  if nm is null then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  k := public.fd_name_key(nm);
  if exists (select 1 from public.tc_regs where event_id = p_event and user_id = uid) then
    update public.tc_regs set legion = p_legion where event_id = p_event and user_id = uid;
    return jsonb_build_object('ok', true, 'already', true, 'legion', p_legion);
  end if;
  -- leadership added this player: his own choice takes over
  update public.tc_regs set user_id = uid, by_leader = false, legion = p_legion where event_id = p_event and name_key = k and by_leader and user_id is null;
  if found then return jsonb_build_object('ok', true, 'already', false, 'legion', p_legion); end if;
  if (select count(*) from public.tc_regs where event_id = p_event) >= 300 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  insert into public.tc_regs (event_id, user_id, player_name, name_key, alliance_id, legion) values (p_event, uid, nm, k, ev.alliance_id, p_legion) on conflict do nothing;
  return jsonb_build_object('ok', true, 'already', false, 'legion', p_legion);
end $$;
revoke all on function public.tc_register(uuid, text, int, int) from public, anon;
grant execute on function public.tc_register(uuid, text, int, int) to authenticated;

-- my registration: also finds the one leadership typed for me (no account attached yet), so I see the legion he chose
create or replace function public.tc_my(p_event uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.tc_regs; uid uuid := (select auth.uid()); nm text; ev public.events;
begin
  if uid is null or not public.ev_member(p_event) then return jsonb_build_object('ok', false); end if;
  select * into r from public.tc_regs where event_id = p_event and user_id = uid;
  if r.id is null then
    select * into ev from public.events where id = p_event;
    select p.name into nm from public.players p where p.user_id = uid and p.community_id = ev.community_id and p.status = 'approved' limit 1;
    if nm is not null then select * into r from public.tc_regs where event_id = p_event and by_leader and user_id is null and name_key = public.fd_name_key(nm); end if;
  end if;
  return jsonb_build_object('ok', true, 'found', r.id is not null, 'name', r.player_name, 'legion', r.legion, 'by_leader', coalesce(r.by_leader, false));
end $$;

drop function if exists public.tc_leader_add(uuid, text);
create or replace function public.tc_leader_add(p_event uuid, p_name text, p_legion int default 1) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ev public.events; nm text; k text; rid uuid;
begin
  select * into ev from public.events where id = p_event and type = 'triclash';
  if not found or not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_legion is null or p_legion not in (1, 2) then return jsonb_build_object('ok', false, 'error', 'bad_legion'); end if;
  select p.name into nm from public.players p where p.community_id = ev.community_id and p.status = 'approved' and (ev.alliance_id is null or p.alliance_id = ev.alliance_id) and p.name_key = public.fd_name_key(p_name) limit 1;
  if nm is null then return jsonb_build_object('ok', false, 'error', 'not_a_player'); end if;
  k := public.fd_name_key(nm);
  if exists (select 1 from public.tc_regs where event_id = p_event and name_key = k) then return jsonb_build_object('ok', false, 'error', 'already'); end if;
  if (select count(*) from public.tc_regs where event_id = p_event) >= 300 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  insert into public.tc_regs (event_id, user_id, player_name, name_key, alliance_id, by_leader, legion) values (p_event, null, nm, k, ev.alliance_id, true, p_legion) returning id into rid;
  insert into public.audit_log (community_id, user_id, action, detail) values (ev.community_id, (select auth.uid()), 'tc_leader_add', jsonb_build_object('name', nm, 'legion', p_legion));
  return jsonb_build_object('ok', true, 'id', rid);
end $$;
revoke all on function public.tc_leader_add(uuid, text, int) from public, anon;
grant execute on function public.tc_leader_add(uuid, text, int) to authenticated;
notify pgrst, 'reload schema';
