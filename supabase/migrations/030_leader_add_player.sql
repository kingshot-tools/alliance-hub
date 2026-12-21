-- 030_leader_add_player.sql : leadership adds a player to a Swordland or Tri-Alliance Clash event (the player forgot to register).
-- The entry is marked by_leader. If the player registers himself later, his own answer replaces it.
alter table public.sw_answers add column if not exists by_leader boolean not null default false;
alter table public.tc_regs add column if not exists by_leader boolean not null default false;
alter table public.tc_regs alter column user_id drop not null;
-- sw_answers has column-level grants (the edit token stays hidden): the new column must be readable by leadership
grant select (by_leader) on public.sw_answers to authenticated;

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
  if found and ex.by_leader then
    -- leadership added this player; his own answer now replaces it and he gets the edit token
    tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
    update public.sw_answers set player_name = nm, legion = p_legion, tele = p_tele, squad = sq, by_leader = false, edit_token_hash = encode(sha256(convert_to(tok, 'utf8')), 'hex'), updated_at = now() where id = ex.id;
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

create or replace function public.tc_register(p_event uuid, p_hp text DEFAULT ''::text, p_ms integer DEFAULT 0)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO ''
AS $$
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
  update public.tc_regs set user_id = uid, by_leader = false where event_id = p_event and name_key = k and by_leader and user_id is null;
  if found then return jsonb_build_object('ok', true, 'already', false); end if;
  if (select count(*) from public.tc_regs where event_id = p_event) >= 300 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  insert into public.tc_regs (event_id, user_id, player_name, name_key, alliance_id) values (p_event, uid, nm, k, ev.alliance_id) on conflict do nothing;
  return jsonb_build_object('ok', true, 'already', false);
end $$;

create or replace function public.sw_leader_add(p_event uuid, p_name text, p_legion int, p_tele int, p_squad bigint default 0) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ev public.events; nm text; k text; ty text; sq bigint := coalesce(p_squad, 0); rid uuid;
begin
  select * into ev from public.events where id = p_event and type = 'swordland';
  if not found or not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select p.name into nm from public.players p where p.community_id = ev.community_id and p.status = 'approved' and (ev.alliance_id is null or p.alliance_id = ev.alliance_id) and p.name_key = public.fd_name_key(p_name) limit 1;
  if nm is null then return jsonb_build_object('ok', false, 'error', 'not_a_player'); end if;
  k := public.fd_name_key(nm);
  if p_legion is null or p_legion not in (0, 1, 2) then return jsonb_build_object('ok', false, 'error', 'bad_legion'); end if;
  if p_legion > 0 then
    ty := ev.settings -> 'types' ->> (p_legion - 1);
    if ty = 'Not playing' then return jsonb_build_object('ok', false, 'error', 'bad_legion'); end if;
    if p_tele is null or p_tele not between 1 and 5 then return jsonb_build_object('ok', false, 'error', 'bad_tele'); end if;
    if sq < 0 or sq > 2000000000 then return jsonb_build_object('ok', false, 'error', 'bad_squad'); end if;
  else p_tele := null; sq := 0; end if;
  if exists (select 1 from public.sw_answers where event_id = p_event and name_key = k) then return jsonb_build_object('ok', false, 'error', 'already'); end if;
  if (select count(*) from public.sw_answers where event_id = p_event) >= 300 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  insert into public.sw_answers (event_id, player_name, name_key, legion, tele, squad, by_leader) values (p_event, nm, k, p_legion, p_tele, sq, true) returning id into rid;
  insert into public.audit_log (community_id, user_id, action, detail) values (ev.community_id, (select auth.uid()), 'sw_leader_add', jsonb_build_object('name', nm));
  return jsonb_build_object('ok', true, 'id', rid);
end $$;

create or replace function public.tc_leader_add(p_event uuid, p_name text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ev public.events; nm text; k text; rid uuid;
begin
  select * into ev from public.events where id = p_event and type = 'triclash';
  if not found or not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select p.name into nm from public.players p where p.community_id = ev.community_id and p.status = 'approved' and (ev.alliance_id is null or p.alliance_id = ev.alliance_id) and p.name_key = public.fd_name_key(p_name) limit 1;
  if nm is null then return jsonb_build_object('ok', false, 'error', 'not_a_player'); end if;
  k := public.fd_name_key(nm);
  if exists (select 1 from public.tc_regs where event_id = p_event and name_key = k) then return jsonb_build_object('ok', false, 'error', 'already'); end if;
  if (select count(*) from public.tc_regs where event_id = p_event) >= 300 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  insert into public.tc_regs (event_id, user_id, player_name, name_key, alliance_id, by_leader) values (p_event, null, nm, k, ev.alliance_id, true) returning id into rid;
  insert into public.audit_log (community_id, user_id, action, detail) values (ev.community_id, (select auth.uid()), 'tc_leader_add', jsonb_build_object('name', nm));
  return jsonb_build_object('ok', true, 'id', rid);
end $$;
revoke all on function public.sw_leader_add(uuid, text, int, int, bigint), public.tc_leader_add(uuid, text) from public, anon;
grant execute on function public.sw_leader_add(uuid, text, int, int, bigint), public.tc_leader_add(uuid, text) to authenticated;
notify pgrst, 'reload schema';
