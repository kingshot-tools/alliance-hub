-- 003_flamedragon_register.sql : how players register (and change their registration) for Flamedragon.
-- Players never touch the tables. They call fd_register(), which checks everything and limits spam:
--   honeypot field, minimum fill time, limits per name / per visitor / per minute / new names, and a maximum number of players.
-- Changing an existing registration needs the secret "edit token" that was given when registering (kept in the player's browser),
-- so nobody can overwrite somebody else's registration by typing their name. Leadership can always edit in the leadership screens.

alter table public.fd_registrations add column edit_token_hash text;

create table public.fd_rate (
  bucket text not null,
  slot   timestamptz not null,
  n      int not null default 0,
  primary key (bucket, slot)
);
alter table public.fd_rate enable row level security;     -- no policies: nobody but the server functions can touch it
revoke all on public.fd_rate from anon, authenticated;

-- counts one attempt in a fixed time window; true = still allowed
create or replace function public.fd_hit(p_bucket text, p_window_seconds int, p_limit int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare v int; s timestamptz;
begin
  s := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
  insert into public.fd_rate as r (bucket, slot, n) values (p_bucket, s, 1)
    on conflict (bucket, slot) do update set n = r.n + 1 returning n into v;
  if random() < 0.02 then delete from public.fd_rate where slot < now() - interval '1 day'; end if;
  return v <= p_limit;
end $$;
revoke all on function public.fd_hit(text, int, int) from public, anon, authenticated;

create or replace function public.fd_name_key(p_name text) returns text
language sql immutable set search_path = '' as $$
  select lower(regexp_replace(p_name, '[\s_.''’-]+', '', 'g'));
$$;

-- p_avail = {"all": true|false, "hours": [1,2,..]}   p_troops = {"infantry":{"tg":8,"tier":11},"cavalry":{..},"archer":{..}}
-- p_ms = milliseconds the player took to fill the form, p_hp = hidden field (must stay empty), p_token = edit token (to change an existing registration)
create or replace function public.fd_register(
  p_event uuid, p_name text, p_alliance text, p_avail jsonb, p_teleport boolean, p_objective text, p_troops jsonb,
  p_token text default null, p_hp text default '', p_ms int default 0
) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  ev public.events; nm text; k text; al uuid; v_all boolean; v_hours smallint[]; v_tele boolean; ex public.fd_registrations;
  tok text; ip text; hdr text;
begin
  select * into ev from public.events where id = p_event and type = 'flamedragon';
  if not found or ev.status <> 'open' or (ev.opens_at is not null and now() < ev.opens_at) or (ev.closes_at is not null and now() >= ev.closes_at) then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', true, 'token', 'x'); end if;      -- a robot filled the hidden field: pretend, write nothing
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

  select a.id into al from public.alliances a where a.community_id = ev.community_id and upper(a.tag) = upper(coalesce(p_alliance, ''))
     and (ev.alliance_id is null or a.id = ev.alliance_id);
  if al is null then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;

  if p_objective not in ('max', 'min') or p_objective is null then return jsonb_build_object('ok', false, 'error', 'no_objective'); end if;

  if p_avail is null or jsonb_typeof(p_avail) <> 'object' then return jsonb_build_object('ok', false, 'error', 'no_avail'); end if;
  v_all := coalesce(case when jsonb_typeof(p_avail -> 'all') = 'boolean' then (p_avail ->> 'all')::boolean end, false);
  if v_all then v_hours := '{}';
  else
    if jsonb_typeof(p_avail -> 'hours') <> 'array' then v_hours := '{}';
    else
      if exists (select 1 from jsonb_array_elements(p_avail -> 'hours') x
                  where jsonb_typeof(x) <> 'number' or (x #>> '{}')::numeric not between 1 and 6 or (x #>> '{}')::numeric <> trunc((x #>> '{}')::numeric)) then
        return jsonb_build_object('ok', false, 'error', 'no_avail');
      end if;
      select coalesce(array_agg(distinct (x #>> '{}')::smallint order by (x #>> '{}')::smallint), '{}') into v_hours from jsonb_array_elements(p_avail -> 'hours') x;
    end if;
  end if;
  if p_objective = 'max' and not v_all and cardinality(v_hours) = 0 then return jsonb_build_object('ok', false, 'error', 'no_avail'); end if;
  v_tele := coalesce(p_teleport, false) and not v_all;                       -- "All the time" and "Teleport time" are separate choices

  if not public.fd_valid_troops(p_troops) then return jsonb_build_object('ok', false, 'error', 'bad_troops'); end if;

  select * into ex from public.fd_registrations where event_id = p_event and name_key = k;
  if found then
    if p_token is null or ex.edit_token_hash is null or ex.edit_token_hash <> encode(sha256(convert_to(p_token, 'utf8')), 'hex') then
      return jsonb_build_object('ok', false, 'error', 'name_taken');
    end if;
    update public.fd_registrations set player_name = nm, alliance_id = al, avail_all = v_all, hours = v_hours, teleport = v_tele,
           objective = p_objective, troops = p_troops where id = ex.id;
    return jsonb_build_object('ok', true, 'token', p_token, 'updated', true);
  end if;

  if (select count(*) from public.fd_registrations where event_id = p_event) >= 600 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  if not public.fd_hit('new:' || p_event, 600, 40) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  tok := replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', '');
  begin
    insert into public.fd_registrations (event_id, player_name, name_key, alliance_id, avail_all, hours, teleport, objective, troops, edit_token_hash)
    values (p_event, nm, k, al, v_all, v_hours, v_tele, p_objective, p_troops, encode(sha256(convert_to(tok, 'utf8')), 'hex'));
  exception when unique_violation then return jsonb_build_object('ok', false, 'error', 'name_taken');
  end;
  return jsonb_build_object('ok', true, 'token', tok, 'updated', false);
end $$;

-- lets the form show the player's own saved answers again (needs the edit token)
create or replace function public.fd_my_registration(p_event uuid, p_name text, p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.fd_registrations; al text;
begin
  if not public.fd_hit('my:' || p_event, 60, 60) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  select * into r from public.fd_registrations where event_id = p_event and name_key = public.fd_name_key(btrim(coalesce(p_name, '')));
  if not found or p_token is null or r.edit_token_hash is null or r.edit_token_hash <> encode(sha256(convert_to(p_token, 'utf8')), 'hex') then
    return jsonb_build_object('ok', false, 'error', 'not_found');
  end if;
  select tag into al from public.alliances where id = r.alliance_id;
  return jsonb_build_object('ok', true, 'name', r.player_name, 'alliance', al, 'all', r.avail_all, 'hours', r.hours,
                            'teleport', r.teleport, 'objective', r.objective, 'troops', r.troops);
end $$;

revoke all on function public.fd_register(uuid, text, text, jsonb, boolean, text, jsonb, text, text, int) from public;
revoke all on function public.fd_my_registration(uuid, text, text) from public;
grant execute on function public.fd_register(uuid, text, text, jsonb, boolean, text, jsonb, text, text, int) to anon, authenticated;
grant execute on function public.fd_my_registration(uuid, text, text) to anon, authenticated;
-- the token hash must never be readable by anybody through the API
revoke select (edit_token_hash) on public.fd_registrations from anon, authenticated;
