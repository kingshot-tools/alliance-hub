-- 011_alliance_codes.sql : an access code for each alliance. Swordland and Buffs (and the Guide later) of an alliance are for its members only.
-- How it works, without any player account:
--   * leadership of an alliance sets a code (ac_set). Only a bcrypt hash is stored.
--   * a player types the code once (ac_login). If it is right, the database gives back a signed token (made with a secret that only the database knows).
--   * the browser sends its tokens in the request header "x-alliance-codes" with every call. The database rules (RLS) and the player functions look at that header.
--   * changing or removing the code makes all old tokens useless.
-- An alliance with NO code stays open, so nothing breaks before a code is set.
-- Shared on the whole server (no code needed): Schedule, Flamedragon, KvK, Rally Countdown.
create extension if not exists pgcrypto with schema extensions;

create table public.alliance_codes (
  alliance_id uuid primary key references public.alliances(id) on delete cascade,
  code_hash   text not null,
  version     int not null default 1,
  updated_at  timestamptz not null default now()
);
create table public.hub_secrets (name text primary key, value text not null);
alter table public.alliance_codes enable row level security;
alter table public.hub_secrets enable row level security;
revoke all on public.alliance_codes, public.hub_secrets from anon, authenticated;
insert into public.hub_secrets (name, value) values ('ac_hmac', encode(extensions.gen_random_bytes(32), 'hex')) on conflict do nothing;

-- is this token good for this alliance?
create or replace function public.ac_token_ok(p_alliance uuid, p_tok text) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare parts text[] := string_to_array(coalesce(p_tok, ''), '.'); ver int; ex bigint; cur int; sec text;
begin
  if array_length(parts, 1) <> 4 or parts[1] <> p_alliance::text then return false; end if;
  begin ver := parts[2]::int; ex := parts[3]::bigint; exception when others then return false; end;
  if ex < extract(epoch from now()) then return false; end if;
  select version into cur from public.alliance_codes where alliance_id = p_alliance;
  if cur is null or cur <> ver then return false; end if;
  select value into sec from public.hub_secrets where name = 'ac_hmac';
  return encode(extensions.hmac(parts[1] || '.' || parts[2] || '.' || parts[3], sec, 'sha256'), 'hex') = parts[4];
end $$;

-- may the caller see the private things of this alliance? yes when it has no code, or the request carries a good token
create or replace function public.ac_has(p_alliance uuid) returns boolean language plpgsql stable security definer set search_path = '' as $$
declare hdr text; tok text;
begin
  if p_alliance is null or not exists (select 1 from public.alliance_codes where alliance_id = p_alliance) then return true; end if;
  begin hdr := (nullif(current_setting('request.headers', true), '')::json) ->> 'x-alliance-codes'; exception when others then hdr := null; end;
  if hdr is null or hdr = '' then return false; end if;
  foreach tok in array string_to_array(hdr, ',') loop
    if public.ac_token_ok(p_alliance, btrim(tok)) then return true; end if;
  end loop;
  return false;
end $$;

create or replace function public.ac_has_any(p_alliances uuid[]) returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from unnest(p_alliances) a where public.ac_has(a))
$$;
create or replace function public.ac_has_event(p_event uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select e.alliance_id is null or public.ac_has(e.alliance_id) or public.can_manage(e.community_id, e.alliance_id) from public.events e where e.id = p_event), true)
$$;
create or replace function public.ac_has_group(p_group uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select public.ac_has_any(g.alliance_ids) or public.can_manage(g.community_id, null) from public.bf_groups g where g.id = p_group), false)
$$;
create or replace function public.ac_has_round(p_round uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select coalesce((select public.ac_has_group(r.group_id) from public.bf_rounds r where r.id = p_round), false)
$$;

-- leadership: set or change the code (4 to 40 characters; capitals do not matter), or remove it
create or replace function public.ac_set(p_alliance uuid, p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; c text := lower(btrim(coalesce(p_code, '')));
begin
  select community_id into cid from public.alliances where id = p_alliance;
  if cid is null or not public.can_manage(cid, p_alliance) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if char_length(c) < 4 or char_length(c) > 40 or c ~ '[[:cntrl:]]' then return jsonb_build_object('ok', false, 'error', 'bad_code'); end if;
  insert into public.alliance_codes (alliance_id, code_hash) values (p_alliance, extensions.crypt(c, extensions.gen_salt('bf', 8)))
    on conflict (alliance_id) do update set code_hash = excluded.code_hash, version = public.alliance_codes.version + 1, updated_at = now();
  insert into public.audit_log (community_id, action, detail) values (cid, 'ac_set', jsonb_build_object('alliance', p_alliance));
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.ac_clear(p_alliance uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  select community_id into cid from public.alliances where id = p_alliance;
  if cid is null or not public.can_manage(cid, p_alliance) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.alliance_codes where alliance_id = p_alliance;
  insert into public.audit_log (community_id, action, detail) values (cid, 'ac_clear', jsonb_build_object('alliance', p_alliance));
  return jsonb_build_object('ok', true);
end $$;

-- everybody: does this alliance have a code, and does this request already carry a good token?
create or replace function public.ac_state(p_alliance uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('has_code', exists (select 1 from public.alliance_codes where alliance_id = p_alliance), 'unlocked', public.ac_has(p_alliance))
$$;

-- a player types the code. Right code -> a token for 90 days. Wrong attempts are limited.
create or replace function public.ac_login(p_alliance uuid, p_code text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare r public.alliance_codes; c text := lower(btrim(coalesce(p_code, ''))); hdr text; ip text; ex bigint; sec text; base text;
begin
  select * into r from public.alliance_codes where alliance_id = p_alliance;
  if not found then return jsonb_build_object('ok', true, 'open', true); end if;
  begin hdr := current_setting('request.headers', true); exception when others then hdr := null; end;
  ip := coalesce(nullif(split_part(coalesce((nullif(hdr, '')::json) ->> 'x-forwarded-for', ''), ',', 1), ''), 'unknown');
  if not public.fd_hit('acg:' || p_alliance, 600, 60) or not public.fd_hit('aci:' || p_alliance || ':' || encode(sha256(convert_to(ip, 'utf8')), 'hex'), 600, 12) then
    return jsonb_build_object('ok', false, 'error', 'busy');
  end if;
  if c = '' or r.code_hash <> extensions.crypt(c, r.code_hash) then return jsonb_build_object('ok', false, 'error', 'bad_code'); end if;
  ex := extract(epoch from now() + interval '90 days')::bigint;
  select value into sec from public.hub_secrets where name = 'ac_hmac';
  base := p_alliance::text || '.' || r.version || '.' || ex;
  return jsonb_build_object('ok', true, 'token', base || '.' || encode(extensions.hmac(base, sec, 'sha256'), 'hex'));
end $$;

revoke all on function public.ac_token_ok(uuid, text), public.ac_set(uuid, text), public.ac_clear(uuid) from public, anon;
grant execute on function public.ac_set(uuid, text), public.ac_clear(uuid) to authenticated;
revoke all on function public.ac_login(uuid, text), public.ac_state(uuid) from public;
grant execute on function public.ac_login(uuid, text), public.ac_state(uuid) to anon, authenticated;
grant execute on function public.ac_has(uuid), public.ac_has_any(uuid[]), public.ac_has_event(uuid), public.ac_has_group(uuid), public.ac_has_round(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- what becomes private
-- Swordland events (list, sign-up page, published plan)
drop policy events_read on public.events;
create policy events_read on public.events for select to anon, authenticated
  using (public.can_manage(community_id, alliance_id) or (status <> 'draft' and (type <> 'swordland' or alliance_id is null or public.ac_has(alliance_id))));
drop policy sw_published_read on public.sw_published;
create policy sw_published_read on public.sw_published for select to anon, authenticated using (public.ac_has_event(event_id));

alter function public.sw_signup(uuid, text, text, int, int, bigint, text, text, int) rename to sw_signup_core;
alter function public.sw_my_answer(uuid, text, text) rename to sw_my_answer_core;
revoke all on function public.sw_signup_core(uuid, text, text, int, int, bigint, text, text, int), public.sw_my_answer_core(uuid, text, text) from public, anon, authenticated;
create function public.sw_signup(p_event uuid, p_name text, p_prev text, p_legion int, p_tele int, p_squad bigint, p_token text default null, p_hp text default '', p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ac_has_event(p_event) then return jsonb_build_object('ok', false, 'error', 'need_code'); end if;
  return public.sw_signup_core(p_event, p_name, p_prev, p_legion, p_tele, p_squad, p_token, p_hp, p_ms);
end $$;
create function public.sw_my_answer(p_event uuid, p_name text, p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ac_has_event(p_event) then return jsonb_build_object('ok', false); end if;
  return public.sw_my_answer_core(p_event, p_name, p_token);
end $$;
revoke all on function public.sw_signup(uuid, text, text, int, int, bigint, text, text, int), public.sw_my_answer(uuid, text, text) from public;
grant execute on function public.sw_signup(uuid, text, text, int, int, bigint, text, text, int), public.sw_my_answer(uuid, text, text) to anon, authenticated;

-- Buffs: groups, weeks, votes, chosen players. A group is open to members of ANY of its alliances.
drop policy bf_groups_read on public.bf_groups;       create policy bf_groups_read on public.bf_groups for select to anon, authenticated using (public.ac_has_group(id));
drop policy bf_rounds_read on public.bf_rounds;       create policy bf_rounds_read on public.bf_rounds for select to anon, authenticated using (public.ac_has_group(group_id));
drop policy bf_votes_read on public.bf_votes;         create policy bf_votes_read on public.bf_votes for select to anon, authenticated using (public.ac_has_round(round_id));
drop policy bf_picks_read_public on public.bf_picks;  create policy bf_picks_read_public on public.bf_picks for select to anon using (public.bf_picks_public(round_id) and public.ac_has_round(round_id));
drop policy bf_picks_read on public.bf_picks;         create policy bf_picks_read on public.bf_picks for select to authenticated using (public.bf_can_manage_round(round_id) or (public.bf_picks_public(round_id) and public.ac_has_round(round_id)));

alter function public.bf_round_ensure(uuid, date) rename to bf_round_ensure_core;
alter function public.bf_status(uuid) rename to bf_status_core;
alter function public.bf_vote(uuid, text, text, int) rename to bf_vote_core;
revoke all on function public.bf_round_ensure_core(uuid, date), public.bf_status_core(uuid), public.bf_vote_core(uuid, text, text, int) from public, anon, authenticated;
create function public.bf_round_ensure(p_group uuid, p_week date default null) returns uuid language plpgsql security definer set search_path = '' as $$
begin
  if not public.ac_has_group(p_group) then raise exception 'need_code' using errcode = '42501'; end if;
  return public.bf_round_ensure_core(p_group, p_week);
end $$;
create function public.bf_status(p_round uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ac_has_round(p_round) then return jsonb_build_object('ok', false, 'error', 'need_code'); end if;
  return public.bf_status_core(p_round);
end $$;
create function public.bf_vote(p_round uuid, p_name text, p_hp text default '', p_ms int default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.ac_has_round(p_round) then return jsonb_build_object('ok', false, 'error', 'need_code'); end if;
  return public.bf_vote_core(p_round, p_name, p_hp, p_ms);
end $$;
revoke all on function public.bf_round_ensure(uuid, date), public.bf_status(uuid), public.bf_vote(uuid, text, text, int) from public;
grant execute on function public.bf_round_ensure(uuid, date), public.bf_status(uuid), public.bf_vote(uuid, text, text, int) to anon, authenticated;

notify pgrst, 'reload schema';

-- ---------------------------------------------------------------- helpers for the screens
-- alliances of a server with: has a code? is this browser unlocked?
create or replace function public.ac_list(p_community uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'tag', a.tag, 'name', a.name,
    'has_code', exists (select 1 from public.alliance_codes c where c.alliance_id = a.id), 'unlocked', public.ac_has(a.id)) order by a.tag), '[]'::jsonb)
  from public.alliances a where a.community_id = p_community
$$;
-- a player opened the link of an event he cannot see yet: which alliance owns it? (shows nothing else)
create or replace function public.ac_event_gate(p_event uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select coalesce((select jsonb_build_object('alliance_id', a.id, 'tag', a.tag, 'community_id', e.community_id, 'server', c.server_number)
    from public.events e join public.alliances a on a.id = e.alliance_id join public.communities c on c.id = e.community_id
    where e.id = p_event and e.status <> 'draft' and e.type = 'swordland' and exists (select 1 from public.alliance_codes x where x.alliance_id = a.id)), 'null'::jsonb)
$$;
revoke all on function public.ac_list(uuid), public.ac_event_gate(uuid) from public;
grant execute on function public.ac_list(uuid), public.ac_event_gate(uuid) to anon, authenticated;
notify pgrst, 'reload schema';
