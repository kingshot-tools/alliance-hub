-- 013_players.sql : players have their own account (in-game name + server + password) and must be CONFIRMED by the leadership of their alliance.
-- Replaces the alliance code of 011. After this file:
--   * nothing of a server is readable without logging in (only the list of servers and alliances, needed to register);
--   * an approved player sees the shared things of his server (Schedule, Flamedragon, KvK) and the private things of HIS alliance (Swordland, Buffs);
--   * every leader of the server (of any alliance) manages the shared events (Flamedragon, KvK); an alliance's own things only its leaders (and owners) manage;
--   * a platform admin passes every check.
create extension if not exists pgcrypto with schema extensions;

-- ---------------------------------------------------------------- players
create table public.players (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade,
  community_id uuid not null references public.communities(id) on delete cascade,
  alliance_id  uuid not null references public.alliances(id) on delete cascade,
  name         text not null check (char_length(name) between 2 and 30),
  name_key     text not null,
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected')),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  decided_by   uuid,
  unique (community_id, user_id),
  unique (community_id, name_key)
);
create index players_alliance_idx on public.players (alliance_id, status);
alter table public.players enable row level security;
revoke all on public.players from anon, authenticated;

-- ---------------------------------------------------------------- who may see what
create or replace function public.is_leader(p_community uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin() or exists (select 1 from public.memberships m where m.user_id = (select auth.uid()) and m.community_id = p_community)
$$;
create or replace function public.player_ok(p_alliance uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.players p where p.user_id = (select auth.uid()) and p.alliance_id = p_alliance and p.status = 'approved')
$$;
-- a member of the server: approved player of any alliance of it, or any of its leaders
create or replace function public.hub_member_of(p_community uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_leader(p_community) or exists (select 1 from public.players p where p.user_id = (select auth.uid()) and p.community_id = p_community and p.status = 'approved')
$$;
-- the private things of one alliance: its approved players and its leaders (owners and leaders of all alliances included)
create or replace function public.ac_has(p_alliance uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select p_alliance is not null and (public.player_ok(p_alliance)
    or exists (select 1 from public.alliances a where a.id = p_alliance and public.can_manage(a.community_id, p_alliance)))
$$;
-- management of an event: a shared event (no alliance) by any leader of the server, an alliance's event by the leaders of that alliance
create or replace function public.ev_manage(p_community uuid, p_alliance uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select case when p_alliance is null then public.is_leader(p_community) else public.can_manage(p_community, p_alliance) end
$$;
create or replace function public.can_manage_event(p_event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event and public.ev_manage(e.community_id, e.alliance_id))
$$;
create or replace function public.ev_member(p_event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event
    and case when e.alliance_id is null then public.hub_member_of(e.community_id) else (public.ac_has(e.alliance_id)) end)
$$;
create or replace function public.sc_member(p_community uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.hub_member_of(p_community)
$$;
grant execute on function public.is_leader(uuid), public.player_ok(uuid), public.hub_member_of(uuid), public.ac_has(uuid), public.ev_manage(uuid, uuid),
  public.can_manage_event(uuid), public.ev_member(uuid), public.sc_member(uuid) to anon, authenticated;

-- every function that checked "can_manage(event's community, event's alliance)" now uses the event rule (shared events: any leader of the server)
do $$ declare r record; d text;
begin
  for r in select p.oid from pg_proc p where p.pronamespace = 'public'::regnamespace and pg_get_functiondef(p.oid) like '%public.can_manage(ev.community_id, ev.alliance_id)%' loop
    d := replace(pg_get_functiondef(r.oid), 'public.can_manage(ev.community_id, ev.alliance_id)', 'public.ev_manage(ev.community_id, ev.alliance_id)');
    execute d;
  end loop;
end $$;

-- ---------------------------------------------------------------- policies: nothing without logging in
drop policy events_read on public.events;
create policy events_read on public.events for select to authenticated
  using (public.ev_manage(community_id, alliance_id)
         or (status <> 'draft' and case when alliance_id is null then public.hub_member_of(community_id) else public.ac_has(alliance_id) end));
drop policy events_write on public.events;
create policy events_write on public.events for all to authenticated
  using (public.ev_manage(community_id, alliance_id)) with check (public.ev_manage(community_id, alliance_id));

drop policy fd_published_read on public.fd_published;
create policy fd_published_read on public.fd_published for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.status = 'published') and public.ev_member(event_id));
drop policy fd_notes_public on public.fd_notes;
create policy fd_notes_public on public.fd_notes for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.status = 'published') and public.ev_member(event_id));
drop policy sw_published_read on public.sw_published;
create policy sw_published_read on public.sw_published for select to authenticated using (public.ev_member(event_id));
drop policy sc_types_read on public.sc_types;
create policy sc_types_read on public.sc_types for select to authenticated using (public.hub_member_of(community_id));
drop policy sc_events_read on public.sc_events;
create policy sc_events_read on public.sc_events for select to authenticated using (public.hub_member_of(community_id));

drop policy bf_groups_read on public.bf_groups;       create policy bf_groups_read on public.bf_groups for select to authenticated using (public.ac_has_group(id));
drop policy bf_rounds_read on public.bf_rounds;       create policy bf_rounds_read on public.bf_rounds for select to authenticated using (public.ac_has_group(group_id));
drop policy bf_votes_read on public.bf_votes;         create policy bf_votes_read on public.bf_votes for select to authenticated using (public.ac_has_round(round_id));
drop policy bf_picks_read_public on public.bf_picks;
drop policy bf_picks_read on public.bf_picks;
create policy bf_picks_read on public.bf_picks for select to authenticated using (public.bf_can_manage_round(round_id) or (public.bf_picks_public(round_id) and public.ac_has_round(round_id)));

revoke select on public.events, public.event_types, public.fd_published, public.fd_notes, public.sw_published, public.sc_types, public.sc_events, public.bf_groups, public.bf_votes from anon;
revoke select on public.bf_rounds, public.bf_picks from anon;
-- the types of event (names only) and the servers/alliances stay readable: needed to register and to pick a server
grant select on public.event_types to anon;

-- ---------------------------------------------------------------- sign-ups: only for members
alter function public.fd_register(uuid, text, text, jsonb, boolean, text, jsonb, text, text, int) rename to fd_register_core;
alter function public.fd_my_registration(uuid, text, text) rename to fd_my_registration_core;
revoke all on function public.fd_register_core(uuid, text, text, jsonb, boolean, text, jsonb, text, text, int), public.fd_my_registration_core(uuid, text, text) from public, anon, authenticated;
create function public.fd_register(p_event uuid, p_name text, p_alliance text, p_avail jsonb, p_teleport boolean, p_objective text, p_troops jsonb,
  p_token text default null, p_hp text default '', p_ms int default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ev_member(p_event) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  return public.fd_register_core(p_event, p_name, p_alliance, p_avail, p_teleport, p_objective, p_troops, p_token, p_hp, p_ms);
end $$;
create function public.fd_my_registration(p_event uuid, p_name text, p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ev_member(p_event) then return jsonb_build_object('ok', false); end if;
  return public.fd_my_registration_core(p_event, p_name, p_token);
end $$;
revoke all on function public.fd_register(uuid, text, text, jsonb, boolean, text, jsonb, text, text, int), public.fd_my_registration(uuid, text, text),
  public.sw_signup(uuid, text, text, int, int, bigint, text, text, int), public.sw_my_answer(uuid, text, text),
  public.bf_round_ensure(uuid, date), public.bf_status(uuid), public.bf_vote(uuid, text, text, int) from public, anon;
grant execute on function public.fd_register(uuid, text, text, jsonb, boolean, text, jsonb, text, text, int), public.fd_my_registration(uuid, text, text),
  public.sw_signup(uuid, text, text, int, int, bigint, text, text, int), public.sw_my_answer(uuid, text, text),
  public.bf_round_ensure(uuid, date), public.bf_status(uuid), public.bf_vote(uuid, text, text, int) to authenticated;
create or replace function public.sw_signup(p_event uuid, p_name text, p_prev text, p_legion int, p_tele int, p_squad bigint, p_token text default null, p_hp text default '', p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ev_member(p_event) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  return public.sw_signup_core(p_event, p_name, p_prev, p_legion, p_tele, p_squad, p_token, p_hp, p_ms);
end $$;
create or replace function public.sw_my_answer(p_event uuid, p_name text, p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ev_member(p_event) then return jsonb_build_object('ok', false); end if;
  return public.sw_my_answer_core(p_event, p_name, p_token);
end $$;

-- ---------------------------------------------------------------- the old code is gone
drop function if exists public.ac_login(uuid, text), public.ac_state(uuid), public.ac_list(uuid), public.ac_event_gate(uuid), public.ac_set(uuid, text), public.ac_clear(uuid), public.ac_token_ok(uuid, text);
drop table if exists public.alliance_codes, public.hub_secrets;
drop function if exists public.ac_has_event(uuid);
create or replace function public.ac_has_event(p_event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.ev_member(p_event)
$$;
grant execute on function public.ac_has_event(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- register, ask, decide
create or replace function public.pl_register(p_server int, p_alliance uuid, p_name text, p_password text, p_hp text default '', p_ms int default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); cid uuid; em text; uid uuid; hdr text; ip text;
begin
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', false, 'error', 'blocked'); end if;
  if coalesce(p_ms, 0) < 2500 then return jsonb_build_object('ok', false, 'error', 'too_fast'); end if;
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return jsonb_build_object('ok', false, 'error', 'no_server'); end if;
  if not exists (select 1 from public.alliances where id = p_alliance and community_id = cid) then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;
  em := public.hub_login_email(nm, p_server);
  if em is null or char_length(nm) < 2 or char_length(nm) > 30 or nm ~ '[[:cntrl:]]' then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  if char_length(coalesce(p_password, '')) < 8 or char_length(p_password) > 72 then return jsonb_build_object('ok', false, 'error', 'bad_password'); end if;
  begin hdr := current_setting('request.headers', true); exception when others then hdr := null; end;
  ip := coalesce(nullif(split_part(coalesce((nullif(hdr, '')::json) ->> 'x-forwarded-for', ''), ',', 1), ''), 'unknown');
  if not public.fd_hit('pli:' || encode(sha256(convert_to(ip, 'utf8')), 'hex'), 3600, 8) or not public.fd_hit('plc:' || cid, 3600, 80) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  if exists (select 1 from auth.users where lower(email) = em) or exists (select 1 from public.players where community_id = cid and name_key = public.fd_name_key(nm)) then
    return jsonb_build_object('ok', false, 'error', 'name_taken');
  end if;
  if (select count(*) from public.players where community_id = cid and status = 'pending') >= 300 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  uid := gen_random_uuid();
  insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                          confirmation_token, recovery_token, email_change, email_change_token_new)
  values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em, extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
          '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('name', nm, 'must_change', false), now(), now(), '', '', '', '');
  insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
  values (gen_random_uuid(), uid, jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true, 'phone_verified', false), 'email', uid::text, now(), now(), now());
  insert into public.hub_users (user_id, username, username_key, server_number, created_in) values (uid, nm, public.fd_name_key(nm), p_server, cid);
  insert into public.players (user_id, community_id, alliance_id, name, name_key) values (uid, cid, p_alliance, nm, public.fd_name_key(nm));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pl_register(int, uuid, text, text, text, int) from public;
grant execute on function public.pl_register(int, uuid, text, text, text, int) to anon, authenticated;

-- who am I on this server?  status: leader | approved | pending | rejected | none
create or replace function public.pl_me(p_server int) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid; p public.players;
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return jsonb_build_object('status', 'none'); end if;
  select * into p from public.players where user_id = (select auth.uid()) and community_id = cid;
  if public.is_leader(cid) then
    return jsonb_build_object('status', 'leader', 'name', coalesce(p.name, (select username from public.hub_users where user_id = (select auth.uid()))));
  end if;
  if not found then return jsonb_build_object('status', 'none'); end if;
  return jsonb_build_object('status', p.status, 'name', p.name, 'alliance_id', p.alliance_id, 'tag', (select tag from public.alliances where id = p.alliance_id));
end $$;
revoke all on function public.pl_me(int) from public, anon; grant execute on function public.pl_me(int) to authenticated;

-- leadership: the players of the alliances this leader manages
create or replace function public.pl_list(p_community uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'alliance_id', p.alliance_id, 'tag', a.tag, 'status', p.status, 'created_at', p.created_at)
    order by (p.status = 'pending') desc, a.tag, lower(p.name)), '[]'::jsonb)
  from public.players p join public.alliances a on a.id = p.alliance_id
  where p.community_id = p_community and public.can_manage(p_community, p.alliance_id)
$$;
create or replace function public.pl_decide(p_player uuid, p_approve boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  select * into p from public.players where id = p_player;
  if not found or not public.can_manage(p.community_id, p.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  update public.players set status = case when p_approve then 'approved' else 'rejected' end, decided_at = now(), decided_by = (select auth.uid()) where id = p_player;
  insert into public.audit_log (community_id, user_id, action, detail) values (p.community_id, (select auth.uid()), case when p_approve then 'player_approve' else 'player_reject' end, jsonb_build_object('name', p.name));
  return jsonb_build_object('ok', true);
end $$;
-- remove a player (the name becomes free again). The login account goes too, unless the same person is also a leader.
create or replace function public.pl_remove(p_player uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  select * into p from public.players where id = p_player;
  if not found or not public.can_manage(p.community_id, p.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.players where id = p_player;
  if not exists (select 1 from public.memberships where user_id = p.user_id) and not exists (select 1 from public.players where user_id = p.user_id) then
    delete from auth.users where id = p.user_id;
  end if;
  insert into public.audit_log (community_id, user_id, action, detail) values (p.community_id, (select auth.uid()), 'player_remove', jsonb_build_object('name', p.name));
  return jsonb_build_object('ok', true);
end $$;
-- a leader gives a forgotten-password player a temporary password (the player must change it at the next login)
create or replace function public.pl_reset_password(p_player uuid, p_password text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare p public.players;
begin
  select * into p from public.players where id = p_player;
  if not found or not public.can_manage(p.community_id, p.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if exists (select 1 from public.memberships where user_id = p.user_id) then return jsonb_build_object('ok', false, 'error', 'is_leader'); end if;
  if char_length(coalesce(p_password, '')) < 8 or char_length(p_password) > 72 then return jsonb_build_object('ok', false, 'error', 'bad_password'); end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
    raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"must_change":true}'::jsonb, updated_at = now() where id = p.user_id;
  delete from auth.sessions where user_id = p.user_id;
  insert into public.audit_log (community_id, user_id, action, detail) values (p.community_id, (select auth.uid()), 'player_reset_password', jsonb_build_object('name', p.name));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pl_list(uuid), public.pl_decide(uuid, boolean), public.pl_remove(uuid), public.pl_reset_password(uuid, text) from public, anon;
grant execute on function public.pl_list(uuid), public.pl_decide(uuid, boolean), public.pl_remove(uuid), public.pl_reset_password(uuid, text) to authenticated;

notify pgrst, 'reload schema';
