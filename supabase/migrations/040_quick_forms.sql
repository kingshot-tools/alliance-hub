-- 040: quick forms for Flamedragon, Swordland and Tri-Alliance Clash (KvK has its own since 034).
-- Leadership switches on an optional link-only form for one event. Nobody needs an account. The form is the same as the normal registration.
--  * a quick-form player is added as "quick form, not verified"; leadership can place him in the plan like anyone else and taps "Confirm name"
--  * the same name again: an unverified quick entry is updated. A verified quick entry or an account registration is NOT touched (answer: name already registered)
--  * a player who later registers with his account takes over the quick entry of the same name (his place in the plan stays)
-- Re-runnable.

alter table public.fd_registrations add column if not exists src text not null default 'account' check (src in ('account', 'quick'));
alter table public.fd_registrations add column if not exists verified boolean not null default true;
alter table public.sw_answers add column if not exists src text not null default 'account' check (src in ('account', 'quick'));
alter table public.sw_answers add column if not exists verified boolean not null default true;
alter table public.tc_regs add column if not exists src text not null default 'account' check (src in ('account', 'quick'));
alter table public.tc_regs add column if not exists verified boolean not null default true;
grant select (src, verified) on public.fd_registrations to authenticated;
grant select (src, verified) on public.sw_answers to authenticated;

create table if not exists public.ev_quick (
  event_id   uuid primary key references public.events(id) on delete cascade,
  enabled    boolean not null default false,
  token      text not null,
  alliances  uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);
alter table public.ev_quick enable row level security;
revoke all on public.ev_quick from anon, authenticated;

-- ---------------------------------------------------------------- takeover by a real registration
create or replace function public.fd_register(p_event uuid, p_name text, p_alliance text, p_avail jsonb, p_teleport boolean, p_objective text, p_troops jsonb,
  p_token text default null, p_hp text default '', p_ms int default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
declare k text; q uuid; tok text;
begin
  if not public.ev_member(p_event) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  -- an entry of the quick form with the same name becomes his own registration (leadership keeps him in the plan)
  k := public.fd_name_key(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')));
  select id into q from public.fd_registrations where event_id = p_event and name_key = k and src = 'quick' and not verified;
  if q is not null then
    tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    update public.fd_registrations set edit_token_hash = encode(sha256(convert_to(tok, 'utf8')), 'hex'), src = 'account', verified = true where id = q;
    return public.fd_register_core(p_event, p_name, p_alliance, p_avail, p_teleport, p_objective, p_troops, tok, p_hp, p_ms);
  end if;
  return public.fd_register_core(p_event, p_name, p_alliance, p_avail, p_teleport, p_objective, p_troops, p_token, p_hp, p_ms);
end $$;
create or replace function public.sw_signup_core(p_event uuid, p_name text, p_prev text, p_legion integer, p_tele integer, p_squad bigint, p_token text DEFAULT NULL::text, p_hp text DEFAULT ''::text, p_ms integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
declare
  ev public.events; nm text; k text; pk text; ex public.sw_answers; old public.sw_answers; tok text; ip text; hdr text; ty text; sq bigint := coalesce(p_squad, 0);
begin
  select * into ev from public.events where id = p_event and type = 'swordland';
  if not found or ev.status <> 'open' or (ev.opens_at is not null and now() < ev.opens_at) or (ev.closes_at is not null and now() >= ev.closes_at) then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', true, 'token', 'x'); end if;
  if coalesce(p_ms, 0) < 1200 then return jsonb_build_object('ok', false, 'error', 'too_fast'); end if;

  begin hdr := current_setting('request.headers', true); exception when others then hdr := null; end;
  ip := coalesce(nullif(split_part(coalesce((nullif(hdr, '')::json) ->> 'x-forwarded-for', ''), ',', 1), ''), 'unknown');
  if not public.fd_hit('g:' || p_event, 60, 120) or not public.fd_hit('ip:' || p_event || ':' || encode(sha256(convert_to(ip, 'utf8')), 'hex'), 600, 30) then
    return jsonb_build_object('ok', false, 'error', 'busy');
  end if;

  nm := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  if char_length(nm) not between 2 and 30 or nm ~ '^[=+@-]' or nm ~ '[[:cntrl:]<>"`\\]' or nm ~* 'https?:|www\.|\.(com|net|org|gg|io)\M' then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;
  k := public.fd_name_key(nm);
  if char_length(k) < 2 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  if not public.fd_hit('n:' || p_event || ':' || k, 600, 6) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;

  if p_legion is null or p_legion not in (0, 1, 2) then return jsonb_build_object('ok', false, 'error', 'bad_legion'); end if;
  if p_legion > 0 then
    ty := ev.settings -> 'types' ->> (p_legion - 1);
    if ty = 'Not playing' then return jsonb_build_object('ok', false, 'error', 'bad_legion'); end if;
    if p_tele is null or p_tele not between 1 and 5 then return jsonb_build_object('ok', false, 'error', 'bad_tele'); end if;
    if sq < 0 or sq > 2000000000 then return jsonb_build_object('ok', false, 'error', 'bad_squad'); end if;
  else
    p_tele := null; sq := 0;
  end if;

  select * into ex from public.sw_answers where event_id = p_event and name_key = k;
  if found and (ex.by_leader or (ex.src = 'quick' and not ex.verified)) then
    -- leadership added this player; his own answer now replaces it and he gets the edit token
    tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    update public.sw_answers set player_name = nm, legion = p_legion, tele = p_tele, squad = sq, by_leader = false, src = 'account', verified = true, edit_token_hash = encode(sha256(convert_to(tok, 'utf8')), 'hex'), updated_at = now() where id = ex.id;
    return jsonb_build_object('ok', true, 'token', tok, 'updated', true);
  end if;
  if found then
    if p_token is null or ex.edit_token_hash is null or ex.edit_token_hash <> encode(sha256(convert_to(p_token, 'utf8')), 'hex') then
      return jsonb_build_object('ok', false, 'error', 'name_taken');
    end if;
    update public.sw_answers set player_name = nm, legion = p_legion, tele = p_tele, squad = sq, updated_at = now() where id = ex.id;
    return jsonb_build_object('ok', true, 'token', p_token, 'updated', true);
  end if;

  -- renamed player: the answer under the old name moves to the new name (needs the same edit token)
  pk := public.fd_name_key(btrim(coalesce(p_prev, '')));
  if char_length(pk) >= 2 and pk <> k then
    select * into old from public.sw_answers where event_id = p_event and name_key = pk;
    if found then
      if p_token is null or old.edit_token_hash is null or old.edit_token_hash <> encode(sha256(convert_to(p_token, 'utf8')), 'hex') then
        return jsonb_build_object('ok', false, 'error', 'name_taken');
      end if;
      update public.sw_answers set player_name = nm, name_key = k, legion = p_legion, tele = p_tele, squad = sq, updated_at = now() where id = old.id;
      return jsonb_build_object('ok', true, 'token', p_token, 'updated', true);
    end if;
  end if;

  if (select count(*) from public.sw_answers where event_id = p_event) >= 300 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  if not public.fd_hit('new:' || p_event, 600, 40) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  begin
    insert into public.sw_answers (event_id, player_name, name_key, legion, tele, squad, edit_token_hash)
    values (p_event, nm, k, p_legion, p_tele, sq, encode(sha256(convert_to(tok, 'utf8')), 'hex'));
  exception when unique_violation then return jsonb_build_object('ok', false, 'error', 'name_taken');
  end;
  return jsonb_build_object('ok', true, 'token', tok, 'updated', false);
end $$;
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
  update public.tc_regs set user_id = uid, by_leader = false, src = 'account', verified = true, legion = p_legion where event_id = p_event and name_key = k and (by_leader or (src = 'quick' and not verified)) and user_id is null;
  if found then return jsonb_build_object('ok', true, 'already', false, 'legion', p_legion); end if;
  if (select count(*) from public.tc_regs where event_id = p_event) >= 300 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  insert into public.tc_regs (event_id, user_id, player_name, name_key, alliance_id, legion) values (p_event, uid, nm, k, ev.alliance_id, p_legion) on conflict do nothing;
  return jsonb_build_object('ok', true, 'already', false, 'legion', p_legion);
end $$;

-- ---------------------------------------------------------------- leadership: settings and "Confirm name"
create or replace function public.eq_settings_get(p_event uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q public.ev_quick;
begin
  if not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into q from public.ev_quick where event_id = p_event;
  if not found then return jsonb_build_object('enabled', false, 'token', null, 'alliances', '[]'::jsonb); end if;
  return jsonb_build_object('enabled', q.enabled, 'token', q.token, 'alliances', to_jsonb(q.alliances));
end $$;

create or replace function public.eq_settings_save(p_event uuid, p_enabled boolean, p_alliances uuid[], p_new_token boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ev public.events; al uuid[]; q public.ev_quick;
begin
  select * into ev from public.events where id = p_event and type in ('flamedragon', 'swordland', 'triclash');
  if not found or not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if ev.alliance_id is not null then al := array[ev.alliance_id];       -- an event of one alliance: that alliance only
  else select coalesce(array_agg(a.id), '{}') into al from public.alliances a where a.community_id = ev.community_id and a.id = any (coalesce(p_alliances, '{}')); end if;
  if p_enabled and cardinality(al) = 0 then return jsonb_build_object('ok', false, 'error', 'no_alliance'); end if;
  select * into q from public.ev_quick where event_id = p_event;
  if not found then
    insert into public.ev_quick (event_id, enabled, token, alliances) values (p_event, p_enabled, replace(gen_random_uuid()::text, '-', ''), al);
  else
    update public.ev_quick set enabled = p_enabled, alliances = al, updated_at = now(),
      token = case when p_new_token then replace(gen_random_uuid()::text, '-', '') else token end where event_id = p_event;
  end if;
  return public.eq_settings_get(p_event) || jsonb_build_object('ok', true);
end $$;

create or replace function public.eq_confirm(p_event uuid, p_name_key text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare ev public.events;
begin
  select * into ev from public.events where id = p_event;
  if not found or not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if ev.type = 'flamedragon' then update public.fd_registrations set verified = true where event_id = p_event and name_key = p_name_key;
  elsif ev.type = 'swordland' then update public.sw_answers set verified = true where event_id = p_event and name_key = p_name_key;
  elsif ev.type = 'triclash' then update public.tc_regs set verified = true where event_id = p_event and name_key = p_name_key;
  else return jsonb_build_object('ok', false, 'error', 'bad_type'); end if;
  return jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- public: the form
create or replace function public.eq_find(p_server int, p_token text, p_type text) returns public.events language sql stable security definer set search_path = '' as $$
  select e.* from public.events e join public.communities c on c.id = e.community_id join public.ev_quick k on k.event_id = e.id
  where c.server_number = p_server and k.token = p_token and k.enabled and e.type = p_type limit 1
$$;
revoke all on function public.eq_find(int, text, text) from public, anon, authenticated;

create or replace function public.eq_info(p_server int, p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare ev public.events; q public.ev_quick; al jsonb;
begin
  if not public.fd_hit('eqi:' || coalesce(p_server, 0)::text, 60, 240) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  select e.* into ev from public.events e join public.communities c on c.id = e.community_id join public.ev_quick k on k.event_id = e.id
    where c.server_number = p_server and k.token = p_token and k.enabled and e.type in ('flamedragon', 'swordland', 'triclash');
  if not found then return jsonb_build_object('ok', false, 'error', 'no_link'); end if;
  select * into q from public.ev_quick where event_id = ev.id;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'tag', a.tag) order by a.tag), '[]'::jsonb) into al from public.alliances a where a.id = any (q.alliances);
  return jsonb_build_object('ok', true, 'server', p_server,
    'event', jsonb_build_object('id', ev.id, 'type', ev.type, 'name', ev.name, 'settings', ev.settings, 'alliance_id', ev.alliance_id, 'status', ev.status, 'opens_at', ev.opens_at, 'closes_at', ev.closes_at),
    'alliances', al, 'open', (ev.status = 'open' and (ev.opens_at is null or now() >= ev.opens_at) and (ev.closes_at is null or now() < ev.closes_at)));
end $$;
revoke all on function public.eq_info(int, text) from public; grant execute on function public.eq_info(int, text) to anon, authenticated;

-- Flamedragon: the same answers as fd_register
create or replace function public.fq_submit(p_server int, p_token text, p_name text, p_alliance uuid, p_avail jsonb, p_teleport boolean, p_objective text, p_troops jsonb, p_hp text default '', p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ev public.events; q public.ev_quick; k text; tag text; ex public.fd_registrations; tmp text; r jsonb; was boolean;
begin
  ev := public.eq_find(p_server, p_token, 'flamedragon');
  if ev.id is null then return jsonb_build_object('ok', false, 'error', 'no_link'); end if;
  select * into q from public.ev_quick where event_id = ev.id;
  select a.tag into tag from public.alliances a where a.id = p_alliance and a.id = any (q.alliances);
  if tag is null then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;
  k := public.fd_name_key(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')));
  select * into ex from public.fd_registrations where event_id = ev.id and name_key = k;
  was := ex.id is not null;
  if was and not (ex.src = 'quick' and not ex.verified) then return jsonb_build_object('ok', false, 'error', 'name_taken'); end if;
  if was then      -- his earlier quick answer: allow the update with a one-time key
    tmp := replace(gen_random_uuid()::text, '-', '');
    update public.fd_registrations set edit_token_hash = encode(sha256(convert_to(tmp, 'utf8')), 'hex') where id = ex.id;
  end if;
  r := public.fd_register_core(ev.id, p_name, tag, p_avail, p_teleport, p_objective, p_troops, tmp, p_hp, p_ms);
  if (r ->> 'ok') = 'true' and coalesce(r ->> 'token', '') <> 'x' then
    update public.fd_registrations set src = 'quick', verified = false, edit_token_hash = null where event_id = ev.id and name_key = k;
    return jsonb_build_object('ok', true, 'status', case when was then 'updated' else 'added' end);
  end if;
  if was and (r ->> 'ok') <> 'true' then update public.fd_registrations set edit_token_hash = null where id = ex.id; end if;
  return r - 'token';
end $$;
revoke all on function public.fq_submit(int, text, text, uuid, jsonb, boolean, text, jsonb, text, int) from public; grant execute on function public.fq_submit(int, text, text, uuid, jsonb, boolean, text, jsonb, text, int) to anon, authenticated;

-- Swordland: the same answers as sw_signup
create or replace function public.sq_submit(p_server int, p_token text, p_name text, p_legion int, p_tele int, p_squad bigint, p_hp text default '', p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ev public.events; k text; ex public.sw_answers; tmp text; r jsonb; was boolean;
begin
  ev := public.eq_find(p_server, p_token, 'swordland');
  if ev.id is null then return jsonb_build_object('ok', false, 'error', 'no_link'); end if;
  k := public.fd_name_key(btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')));
  select * into ex from public.sw_answers where event_id = ev.id and name_key = k;
  was := ex.id is not null;
  if was and not (ex.by_leader or (ex.src = 'quick' and not ex.verified)) then return jsonb_build_object('ok', false, 'error', 'name_taken'); end if;
  if was and not ex.by_leader then
    tmp := replace(gen_random_uuid()::text, '-', '');
    update public.sw_answers set edit_token_hash = encode(sha256(convert_to(tmp, 'utf8')), 'hex') where id = ex.id;
  end if;
  r := public.sw_signup_core(ev.id, p_name, '', p_legion, p_tele, p_squad, tmp, p_hp, p_ms);
  if (r ->> 'ok') = 'true' and coalesce(r ->> 'token', '') <> 'x' then
    update public.sw_answers set src = 'quick', verified = false, edit_token_hash = null where event_id = ev.id and name_key = k;
    return jsonb_build_object('ok', true, 'status', case when was then 'updated' else 'added' end);
  end if;
  if was and not ex.by_leader and (r ->> 'ok') <> 'true' then update public.sw_answers set edit_token_hash = null where id = ex.id; end if;
  return r - 'token';
end $$;
revoke all on function public.sq_submit(int, text, text, int, int, bigint, text, int) from public; grant execute on function public.sq_submit(int, text, text, int, int, bigint, text, int) to anon, authenticated;

-- Tri-Alliance Clash: name, alliance, legion
create or replace function public.tq_submit(p_server int, p_token text, p_name text, p_alliance uuid, p_legion int, p_hp text default '', p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ev public.events; q public.ev_quick; nm text; k text; ex public.tc_regs; ip text; hdr text;
begin
  ev := public.eq_find(p_server, p_token, 'triclash');
  if ev.id is null then return jsonb_build_object('ok', false, 'error', 'no_link'); end if;
  select * into q from public.ev_quick where event_id = ev.id;
  if ev.status <> 'open' or (ev.opens_at is not null and now() < ev.opens_at) or (ev.closes_at is not null and now() >= ev.closes_at) then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', true, 'status', 'added'); end if;
  if coalesce(p_ms, 0) < 1200 then return jsonb_build_object('ok', false, 'error', 'too_fast'); end if;
  begin hdr := current_setting('request.headers', true); exception when others then hdr := null; end;
  ip := coalesce(nullif(split_part(coalesce((nullif(hdr, '')::json) ->> 'x-forwarded-for', ''), ',', 1), ''), 'unknown');
  if not public.fd_hit('tqg:' || ev.id::text, 60, 120) or not public.fd_hit('tqip:' || ev.id::text || ':' || encode(sha256(convert_to(ip, 'utf8')), 'hex'), 600, 30) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  nm := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  if char_length(nm) not between 2 and 30 or nm ~ '^[=+@-]' or nm ~ '[[:cntrl:]<>"`\\]' or nm ~* 'https?:|www\.|\.(com|net|org|gg|io)\M' then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  k := public.fd_name_key(nm);
  if char_length(k) < 2 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  if not public.fd_hit('tqn:' || ev.id::text || ':' || k, 600, 6) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  if p_alliance is null or not (p_alliance = any (q.alliances)) then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;
  if p_legion is null or p_legion not in (1, 2) then return jsonb_build_object('ok', false, 'error', 'bad_legion'); end if;
  select * into ex from public.tc_regs where event_id = ev.id and name_key = k;
  if ex.id is null then
    if (select count(*) from public.tc_regs where event_id = ev.id) >= 300 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
    insert into public.tc_regs (event_id, user_id, player_name, name_key, alliance_id, legion, src, verified) values (ev.id, null, nm, k, p_alliance, p_legion, 'quick', false);
    return jsonb_build_object('ok', true, 'status', 'added');
  end if;
  if ex.user_id is null and (ex.by_leader or (ex.src = 'quick' and not ex.verified)) then
    update public.tc_regs set player_name = nm, alliance_id = p_alliance, legion = p_legion, by_leader = false, src = 'quick', verified = false where id = ex.id;
    return jsonb_build_object('ok', true, 'status', 'updated');
  end if;
  return jsonb_build_object('ok', false, 'error', 'name_taken');
end $$;
revoke all on function public.tq_submit(int, text, text, uuid, int, text, int) from public; grant execute on function public.tq_submit(int, text, text, uuid, int, text, int) to anon, authenticated;

do $$ declare f text; begin
  foreach f in array array['eq_settings_get(uuid)', 'eq_settings_save(uuid, boolean, uuid[], boolean)', 'eq_confirm(uuid, text)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
