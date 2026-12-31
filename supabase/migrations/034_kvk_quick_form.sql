-- 034: KvK quick form. Leadership can switch on a link-only form (no account) for one KvK event. Optional; off by default.
--  * leadership chooses the alliances shown in the form; the link holds the server number and a secret token (can be replaced at any time)
--  * a new name is added to the KvK list as "quick form, not verified"; leadership confirms it
--  * the same name again: an unverified quick entry is updated; a verified quick entry or an account registration is NOT touched, the new answers wait as a proposed change that leadership accepts or dismisses
--  * a player who later registers with his account takes over the quick entry of the same name
-- Re-runnable.

alter table public.kv_regs add column if not exists src text not null default 'account' check (src in ('account', 'quick'));
alter table public.kv_regs add column if not exists verified boolean not null default true;

create table if not exists public.kv_quick (
  event_id   uuid primary key references public.events(id) on delete cascade,
  enabled    boolean not null default false,
  token      text not null,
  alliances  uuid[] not null default '{}',
  updated_at timestamptz not null default now()
);
create table if not exists public.kv_quick_changes (
  id          uuid primary key default gen_random_uuid(),
  event_id    uuid not null references public.events(id) on delete cascade,
  name_key    text not null,
  player_name text not null,
  prev_name   text,
  alliance_id uuid references public.alliances(id) on delete set null,
  troops      jsonb not null,
  avail       smallint not null check (avail between 0 and 5),
  created_at  timestamptz not null default now(),
  unique (event_id, name_key)
);
alter table public.kv_quick enable row level security;
alter table public.kv_quick_changes enable row level security;
revoke all on public.kv_quick, public.kv_quick_changes from anon, authenticated;

-- a player's own registration takes over a quick-form entry of the same name
create or replace function public.kv_register(p_event uuid, p_name text, p_prev text, p_troops jsonb, p_upgrade jsonb, p_avail int, p_hp text default '', p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  ev public.events; uid uuid := (select auth.uid()); nm text; pv text; k text; al uuid; ex public.kv_regs; tk text;
begin
  select * into ev from public.events where id = p_event and type = 'kvk';
  if not found or uid is null or not public.ev_member(p_event) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if ev.status <> 'open' or (ev.opens_at is not null and now() < ev.opens_at) or (ev.closes_at is not null and now() >= ev.closes_at) then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', true); end if;
  if coalesce(p_ms, 0) < 1200 then return jsonb_build_object('ok', false, 'error', 'too_fast'); end if;
  if not public.fd_hit('kv:' || uid::text, 600, 30) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;

  nm := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  if char_length(nm) not between 2 and 30 or nm ~ '^[=+@-]' or nm ~ '[[:cntrl:]<>"`\\]' or nm ~* 'https?:|www\.|\.(com|net|org|gg|io)\M' then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;
  k := public.fd_name_key(nm);
  if char_length(k) < 2 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  pv := nullif(btrim(regexp_replace(coalesce(p_prev, ''), '\s+', ' ', 'g')), '');
  if pv is not null then
    if char_length(pv) not between 2 and 30 or pv ~ '^[=+@-]' or pv ~ '[[:cntrl:]<>"`\\]' or pv ~* 'https?:|www\.|\.(com|net|org|gg|io)\M' or public.fd_name_key(pv) = k then
      return jsonb_build_object('ok', false, 'error', 'bad_prev');
    end if;
  end if;
  if p_avail is null or p_avail not between 0 and 5 then return jsonb_build_object('ok', false, 'error', 'bad_avail'); end if;
  if not public.fd_valid_troops(p_troops) then return jsonb_build_object('ok', false, 'error', 'bad_troops'); end if;
  p_upgrade := coalesce(p_upgrade, '{}'::jsonb);
  if not public.kv_valid_upgrade(p_upgrade) then return jsonb_build_object('ok', false, 'error', 'bad_upgrade'); end if;
  -- an upgrade has to be better than what the player has now
  for tk in select jsonb_object_keys(p_upgrade) loop
    if (p_upgrade -> tk ->> 'tg')::int <= (p_troops -> tk ->> 'tg')::int and (p_upgrade -> tk ->> 'tier')::int <= (p_troops -> tk ->> 'tier')::int then
      return jsonb_build_object('ok', false, 'error', 'bad_upgrade');
    end if;
  end loop;

  select p.alliance_id into al from public.players p where p.user_id = uid and p.community_id = ev.community_id and p.status = 'approved';
  select * into ex from public.kv_regs where event_id = p_event and user_id = uid;
  if ex.id is null then      -- a quick-form entry with the same name becomes his own registration
    select * into ex from public.kv_regs where event_id = p_event and name_key = k and user_id is null;
    if ex.id is not null then
      update public.kv_regs set user_id = uid, src = 'account', verified = true, player_name = nm, prev_name = pv, alliance_id = coalesce(al, alliance_id), troops = p_troops, upgrade = p_upgrade, avail = p_avail where id = ex.id;
      delete from public.kv_quick_changes where event_id = p_event and name_key = k;
      return jsonb_build_object('ok', true, 'updated', true);
    end if;
  end if;
  if exists (select 1 from public.kv_regs where event_id = p_event and name_key = k and user_id is distinct from uid) then
    return jsonb_build_object('ok', false, 'error', 'name_taken');
  end if;
  if ex.id is not null then
    update public.kv_regs set player_name = nm, name_key = k, prev_name = pv, alliance_id = coalesce(al, alliance_id), troops = p_troops, upgrade = p_upgrade, avail = p_avail where id = ex.id;
    return jsonb_build_object('ok', true, 'updated', true);
  end if;
  if (select count(*) from public.kv_regs where event_id = p_event) >= 800 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
  insert into public.kv_regs (event_id, user_id, player_name, name_key, prev_name, alliance_id, troops, upgrade, avail) values (p_event, uid, nm, k, pv, al, p_troops, p_upgrade, p_avail);
  return jsonb_build_object('ok', true, 'updated', false);
end $$;

revoke all on function public.kv_register(uuid, text, text, jsonb, jsonb, int, text, int) from public, anon;
grant execute on function public.kv_register(uuid, text, text, jsonb, jsonb, int, text, int) to authenticated;


-- ---------------------------------------------------------------- leadership: settings
create or replace function public.kq_settings_get(p_event uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q public.kv_quick;
begin
  if not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into q from public.kv_quick where event_id = p_event;
  if not found then return jsonb_build_object('enabled', false, 'token', null, 'alliances', '[]'::jsonb); end if;
  return jsonb_build_object('enabled', q.enabled, 'token', q.token, 'alliances', to_jsonb(q.alliances));
end $$;

create or replace function public.kq_settings_save(p_event uuid, p_enabled boolean, p_alliances uuid[], p_new_token boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ev public.events; al uuid[]; q public.kv_quick;
begin
  select * into ev from public.events where id = p_event and type = 'kvk';
  if not found or not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select coalesce(array_agg(a.id), '{}') into al from public.alliances a where a.community_id = ev.community_id and a.id = any (coalesce(p_alliances, '{}'));
  if p_enabled and cardinality(al) = 0 then return jsonb_build_object('ok', false, 'error', 'no_alliance'); end if;
  select * into q from public.kv_quick where event_id = p_event;
  if not found then
    insert into public.kv_quick (event_id, enabled, token, alliances) values (p_event, p_enabled, replace(gen_random_uuid()::text, '-', ''), al);
  else
    update public.kv_quick set enabled = p_enabled, alliances = al, updated_at = now(),
      token = case when p_new_token then replace(gen_random_uuid()::text, '-', '') else token end where event_id = p_event;
  end if;
  return public.kq_settings_get(p_event) || jsonb_build_object('ok', true);
end $$;

-- ---------------------------------------------------------------- public: the form
create or replace function public.kq_info(p_server int, p_token text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare ev public.events; q public.kv_quick; al jsonb;
begin
  if not public.fd_hit('kqi:' || coalesce(p_server, 0)::text, 60, 240) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  select e.* into ev from public.events e join public.communities c on c.id = e.community_id join public.kv_quick k on k.event_id = e.id
    where c.server_number = p_server and k.token = p_token and k.enabled and e.type = 'kvk';
  if not found then return jsonb_build_object('ok', false, 'error', 'no_link'); end if;
  select * into q from public.kv_quick where event_id = ev.id;
  select coalesce(jsonb_agg(jsonb_build_object('id', a.id, 'tag', a.tag) order by a.tag), '[]'::jsonb) into al from public.alliances a where a.id = any (q.alliances);
  return jsonb_build_object('ok', true, 'server', p_server, 'alliances', al,
    'open', (ev.status = 'open' and (ev.opens_at is null or now() >= ev.opens_at) and (ev.closes_at is null or now() < ev.closes_at)));
end $$;
revoke all on function public.kq_info(int, text) from public; grant execute on function public.kq_info(int, text) to anon, authenticated;

create or replace function public.kq_submit(p_server int, p_token text, p_name text, p_prev text, p_alliance uuid, p_troops jsonb, p_avail int, p_hp text default '', p_ms int default 0)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare ev public.events; q public.kv_quick; nm text; pv text; k text; ex public.kv_regs;
begin
  select e.* into ev from public.events e join public.communities c on c.id = e.community_id join public.kv_quick kq on kq.event_id = e.id
    where c.server_number = p_server and kq.token = p_token and kq.enabled and e.type = 'kvk';
  if not found then return jsonb_build_object('ok', false, 'error', 'no_link'); end if;
  select * into q from public.kv_quick where event_id = ev.id;
  if ev.status <> 'open' or (ev.opens_at is not null and now() < ev.opens_at) or (ev.closes_at is not null and now() >= ev.closes_at) then
    return jsonb_build_object('ok', false, 'error', 'closed');
  end if;
  if coalesce(p_hp, '') <> '' then return jsonb_build_object('ok', true); end if;
  if coalesce(p_ms, 0) < 1500 then return jsonb_build_object('ok', false, 'error', 'too_fast'); end if;
  if not public.fd_hit('kq:' || ev.id::text, 60, 90) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;

  nm := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g'));
  if char_length(nm) not between 2 and 30 or nm ~ '^[=+@-]' or nm ~ '[[:cntrl:]<>"`\\]' or nm ~* 'https?:|www\.|\.(com|net|org|gg|io)\M' then
    return jsonb_build_object('ok', false, 'error', 'bad_name');
  end if;
  k := public.fd_name_key(nm);
  if char_length(k) < 2 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  if not public.fd_hit('kqn:' || ev.id::text || ':' || k, 600, 6) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  pv := nullif(btrim(regexp_replace(coalesce(p_prev, ''), '\s+', ' ', 'g')), '');
  if pv is not null and (char_length(pv) not between 2 and 30 or pv ~ '^[=+@-]' or pv ~ '[[:cntrl:]<>"`\\]' or pv ~* 'https?:|www\.|\.(com|net|org|gg|io)\M' or public.fd_name_key(pv) = k) then
    return jsonb_build_object('ok', false, 'error', 'bad_prev');
  end if;
  if p_alliance is null or not (p_alliance = any (q.alliances)) then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;
  if p_avail is null or p_avail not between 0 and 5 then return jsonb_build_object('ok', false, 'error', 'bad_avail'); end if;
  if not public.fd_valid_troops(p_troops) then return jsonb_build_object('ok', false, 'error', 'bad_troops'); end if;

  select * into ex from public.kv_regs where event_id = ev.id and name_key = k;
  if ex.id is null then
    if (select count(*) from public.kv_regs where event_id = ev.id) >= 800 then return jsonb_build_object('ok', false, 'error', 'full_event'); end if;
    insert into public.kv_regs (event_id, user_id, player_name, name_key, prev_name, alliance_id, troops, upgrade, avail, src, verified)
    values (ev.id, null, nm, k, pv, p_alliance, p_troops, '{}'::jsonb, p_avail, 'quick', false);
    return jsonb_build_object('ok', true, 'status', 'added');
  end if;
  if ex.user_id is null and not ex.verified then
    update public.kv_regs set player_name = nm, prev_name = pv, alliance_id = p_alliance, troops = p_troops, avail = p_avail where id = ex.id;
    return jsonb_build_object('ok', true, 'status', 'updated');
  end if;
  insert into public.kv_quick_changes (event_id, name_key, player_name, prev_name, alliance_id, troops, avail)
  values (ev.id, k, nm, pv, p_alliance, p_troops, p_avail)
  on conflict (event_id, name_key) do update set player_name = excluded.player_name, prev_name = excluded.prev_name, alliance_id = excluded.alliance_id,
    troops = excluded.troops, avail = excluded.avail, created_at = now();
  return jsonb_build_object('ok', true, 'status', 'pending');
end $$;
revoke all on function public.kq_submit(int, text, text, text, uuid, jsonb, int, text, int) from public; grant execute on function public.kq_submit(int, text, text, text, uuid, jsonb, int, text, int) to anon, authenticated;

-- ---------------------------------------------------------------- leadership: proposed changes
drop function if exists public.kq_pending(uuid);
create or replace function public.kq_pending(p_event uuid) returns table (id uuid, player_name text, prev_name text, alliance_id uuid, troops jsonb, avail smallint, created_at timestamptz, cur_troops jsonb, cur_avail smallint, cur_alliance uuid)
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query select c.id, c.player_name, c.prev_name, c.alliance_id, c.troops, c.avail, c.created_at, r.troops, r.avail, r.alliance_id
    from public.kv_quick_changes c left join public.kv_regs r on r.event_id = c.event_id and r.name_key = c.name_key
    where c.event_id = p_event order by c.created_at;
end $$;

create or replace function public.kq_decide(p_change uuid, p_accept boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.kv_quick_changes;
begin
  select * into c from public.kv_quick_changes where id = p_change;
  if not found then return jsonb_build_object('ok', false, 'error', 'gone'); end if;
  if not public.can_manage_event(c.event_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_accept then
    update public.kv_regs set player_name = c.player_name, prev_name = c.prev_name, alliance_id = c.alliance_id, troops = c.troops, avail = c.avail
      where event_id = c.event_id and name_key = c.name_key;
  end if;
  delete from public.kv_quick_changes where id = p_change;
  return jsonb_build_object('ok', true);
end $$;

do $$ declare f text; begin
  foreach f in array array['kq_settings_get(uuid)', 'kq_settings_save(uuid, boolean, uuid[], boolean)', 'kq_pending(uuid)', 'kq_decide(uuid, boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;

notify pgrst, 'reload schema';
