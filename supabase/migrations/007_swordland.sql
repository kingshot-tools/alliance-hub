-- 007_swordland.sql : Swordland (weekly match of 2 legions) for the new site.
-- One event per week (type 'swordland', for one alliance). Old weeks stay as archive: "start a new week" simply creates the next event.
-- Players answer through sw_signup() (same protections as Flamedragon). Power is typed by leadership and is NEVER public.
-- The teams, buildings, rally leads and notes that leadership builds live in one document per event (sw_state), saved by leadership only.
-- What players may see is a separate snapshot (sw_published) that is checked to contain no power.

alter table public.events drop constraint events_type_check;
alter table public.events add constraint events_type_check check (type in ('flamedragon', 'swordland'));

-- new servers get a draft event for every type that is "auto_create". Swordland is created per alliance by leadership instead.
alter table public.event_types add column auto_create boolean not null default true;
insert into public.event_types (type, default_name, auto_create) values ('swordland', 'Swordland', false);

create or replace function public.create_server(p_number int, p_name text, p_alliances text[], p_owner_email text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid; uid uuid; a text; tags text[] := '{}';
begin
  if not public.is_platform_admin() then return jsonb_build_object('ok', false, 'error', 'not_admin'); end if;
  if p_number is null or p_number < 1 or p_number > 99999 then return jsonb_build_object('ok', false, 'error', 'bad_number'); end if;
  p_name := btrim(coalesce(p_name, ''));
  if char_length(p_name) < 2 or char_length(p_name) > 60 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  foreach a in array coalesce(p_alliances, '{}') loop
    a := upper(btrim(a));
    if a = '' then continue; end if;
    if char_length(a) < 2 or char_length(a) > 8 or a = any(tags) then return jsonb_build_object('ok', false, 'error', 'bad_alliances'); end if;
    tags := tags || a;
  end loop;
  if coalesce(array_length(tags, 1), 0) < 1 or array_length(tags, 1) > 12 then return jsonb_build_object('ok', false, 'error', 'bad_alliances'); end if;
  if exists (select 1 from public.communities where server_number = p_number) then return jsonb_build_object('ok', false, 'error', 'server_exists'); end if;
  if nullif(btrim(coalesce(p_owner_email, '')), '') is not null then
    select id into uid from auth.users where lower(email) = lower(btrim(p_owner_email));
    if uid is null then return jsonb_build_object('ok', false, 'error', 'no_user'); end if;
  end if;

  insert into public.communities (slug, name, server_number) values ('s' || p_number, p_name, p_number) returning id into cid;
  foreach a in array tags loop insert into public.alliances (community_id, tag) values (cid, a); end loop;
  insert into public.events (community_id, type, name, status) select cid, et.type, et.default_name, 'draft' from public.event_types et where et.auto_create;
  if uid is not null then insert into public.memberships (user_id, community_id, role) values (uid, cid, 'owner'); end if;
  insert into public.audit_log (community_id, action, detail) values (cid, 'create_server', jsonb_build_object('number', p_number));
  return jsonb_build_object('ok', true, 'community_id', cid, 'slug', 's' || p_number);
end $$;

-- ---------------------------------------------------------------- tables
create table public.sw_answers (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  player_name text not null check (char_length(player_name) between 2 and 30 and player_name !~ '^[=+@-]'),
  name_key    text not null check (char_length(name_key) between 2 and 60),
  legion      smallint not null check (legion in (0, 1, 2)),                  -- 0 = not present
  tele        smallint check (tele between 1 and 5),                          -- teleport band: 1 "< 5" ... 5 "More than 30"
  squad       bigint not null default 0 check (squad between 0 and 2000000000), -- squad power the player typed (optional)
  edit_token_hash text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  unique (event_id, name_key),
  check ((legion = 0 and tele is null) or (legion > 0 and tele is not null))
);
alter table public.sw_answers enable row level security;
create policy sw_answers_manage on public.sw_answers for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

-- power of each player, typed by leadership, kept from week to week (per server and alliance). Never public.
create table public.sw_power (
  id           uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  alliance_id  uuid references public.alliances(id) on delete cascade,
  name_key     text not null check (char_length(name_key) between 2 and 60),
  player_name  text not null check (char_length(player_name) between 2 and 30),
  power        bigint not null check (power between 0 and 100000000000),
  updated_at   timestamptz not null default now(),
  unique nulls not distinct (community_id, alliance_id, name_key)
);
alter table public.sw_power enable row level security;
create policy sw_power_manage on public.sw_power for all to authenticated
  using (public.can_manage(community_id, alliance_id)) with check (public.can_manage(community_id, alliance_id));

-- the working document of leadership (teams, leads, buildings, notes)
create table public.sw_state (
  event_id   uuid primary key references public.events(id) on delete cascade,
  state      jsonb not null default '{}'::jsonb check (pg_column_size(state) < 400000),
  updated_at timestamptz not null default now()
);
alter table public.sw_state enable row level security;
create policy sw_state_manage on public.sw_state for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

-- what players see (no power)
create table public.sw_published (
  event_id     uuid primary key references public.events(id) on delete cascade,
  snapshot     jsonb not null check (pg_column_size(snapshot) < 400000),
  published_at timestamptz not null default now()
);
alter table public.sw_published enable row level security;
create policy sw_published_read on public.sw_published for select to anon, authenticated using (true);

-- ---------------------------------------------------------------- privileges (see 006)
grant select (id, event_id, player_name, name_key, legion, tele, squad, created_at, updated_at) on public.sw_answers to authenticated;
grant delete on public.sw_answers to authenticated;
grant select, insert, update, delete on public.sw_power, public.sw_state to authenticated;
grant select on public.sw_published to anon, authenticated;

-- ---------------------------------------------------------------- players answer
-- p_legion: 0 = not present, 1 or 2. p_tele: 1..5. p_squad: optional number (the page turns "12.5m" into 12500000).
-- p_prev: previous in-game name (only if the player renamed): the old answer is replaced. Changing an answer needs the edit token.
create or replace function public.sw_signup(
  p_event uuid, p_name text, p_prev text, p_legion int, p_tele int, p_squad bigint,
  p_token text default null, p_hp text default '', p_ms int default 0
) returns jsonb
language plpgsql security definer set search_path = '' as $$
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

create or replace function public.sw_my_answer(p_event uuid, p_name text, p_token text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.sw_answers;
begin
  select * into r from public.sw_answers where event_id = p_event and name_key = public.fd_name_key(btrim(coalesce(p_name, '')));
  if not found or p_token is null or r.edit_token_hash is null or r.edit_token_hash <> encode(sha256(convert_to(p_token, 'utf8')), 'hex') then
    return jsonb_build_object('ok', false);
  end if;
  return jsonb_build_object('ok', true, 'name', r.player_name, 'legion', r.legion, 'tele', r.tele, 'squad', r.squad);
end $$;

revoke all on function public.sw_signup(uuid, text, text, int, int, bigint, text, text, int) from public;
revoke all on function public.sw_my_answer(uuid, text, text) from public;
grant execute on function public.sw_signup(uuid, text, text, int, int, bigint, text, text, int) to anon, authenticated;
grant execute on function public.sw_my_answer(uuid, text, text) to anon, authenticated;

-- ---------------------------------------------------------------- publish
-- The snapshot is built by the leadership screen. The database refuses it if it mentions power, and only leadership of the event may publish.
create or replace function public.sw_publish(p_event uuid, p_snapshot jsonb) returns void
language plpgsql security definer set search_path = '' as $$
declare ev public.events;
begin
  select * into ev from public.events where id = p_event and type = 'swordland';
  if not found or not public.can_manage(ev.community_id, ev.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_snapshot is null or jsonb_typeof(p_snapshot) <> 'object' or position('power' in lower(p_snapshot::text)) > 0 then raise exception 'sw_bad_snapshot' using errcode = 'P0001'; end if;
  insert into public.sw_published (event_id, snapshot, published_at) values (p_event, p_snapshot, now())
    on conflict (event_id) do update set snapshot = excluded.snapshot, published_at = now();
  update public.events set status = 'published', updated_at = now() where id = p_event;
  insert into public.audit_log (community_id, action, detail) values (ev.community_id, 'sw_publish', jsonb_build_object('event', p_event));
end $$;

create or replace function public.sw_unpublish(p_event uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare ev public.events;
begin
  select * into ev from public.events where id = p_event and type = 'swordland';
  if not found or not public.can_manage(ev.community_id, ev.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.sw_published where event_id = p_event;
  update public.events set status = 'closed', updated_at = now() where id = p_event;
end $$;
revoke all on function public.sw_publish(uuid, jsonb), public.sw_unpublish(uuid) from public, anon;
grant execute on function public.sw_publish(uuid, jsonb), public.sw_unpublish(uuid) to authenticated;

notify pgrst, 'reload schema';
