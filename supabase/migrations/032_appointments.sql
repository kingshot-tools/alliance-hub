-- 032_appointments.sql : Ministerial appointments (module of a server, OFF by default). Re-runnable.
-- The server owner switches it on, writes the form (questions), the rules and the positions. Players of every alliance of the server fill the form while it is open.
-- Leadership of the server sees the answers, plans the half-hour slots (Mon-Fri, UTC) and publishes. Players see the published schedule of the whole server.
-- Everything goes through functions: the tables cannot be read or written directly. Power is never asked or stored.
create table if not exists public.appt_settings (
  community_id uuid primary key references public.communities(id) on delete cascade,
  enabled      boolean not null default false,
  opens_at     timestamptz,
  closes_at    timestamptz,
  questions    jsonb not null default '[]'::jsonb,
  rules        jsonb not null default '{}'::jsonb,
  positions    jsonb not null default '[]'::jsonb,
  updated_at   timestamptz not null default now()
);
create table if not exists public.appt_requests (
  id           uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  user_id      uuid not null references auth.users(id) on delete cascade,
  name         text not null,
  alliance_id  uuid references public.alliances(id) on delete set null,
  answers      jsonb not null default '{}'::jsonb,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (community_id, user_id)
);
create table if not exists public.appt_plan (
  community_id uuid primary key references public.communities(id) on delete cascade,
  draft        jsonb not null default '{}'::jsonb,
  published    jsonb,
  published_at timestamptz,
  updated_at   timestamptz not null default now()
);
alter table public.appt_settings enable row level security;
alter table public.appt_requests enable row level security;
alter table public.appt_plan enable row level security;
revoke all on public.appt_settings, public.appt_requests, public.appt_plan from anon, authenticated;

-- the starting form (the one server 657 used) and the six positions of the game
create or replace function public.appt_default_questions() returns jsonb language sql immutable set search_path = '' as $$
  select '[
   {"id":"q1","label":"Training speedups (days)","type":"number","required":true,"rank":"high"},
   {"id":"q2","label":"Construction speedups (days)","type":"number","required":true},
   {"id":"q3","label":"Research speedups (days)","type":"number","required":true},
   {"id":"q4","label":"Enough resources for the full period?","type":"yesno","required":true,"must":"yes"},
   {"id":"q5","label":"Available for the castle battle?","type":"yesno","required":true,"must":"yes"},
   {"id":"q6","label":"On the voice call?","type":"yesno","required":true},
   {"id":"q7","label":"Preferred times (UTC)","type":"times","required":false}
  ]'::jsonb
$$;
create or replace function public.appt_default_positions() returns jsonb language sql immutable set search_path = '' as $$
  select '[
   {"key":"noble","name":"Noble Advisor","on":true,"days":[1,2,3,4,5],"from":0,"to":48,"note":"+50% training speed, +200 training capacity"},
   {"key":"chief","name":"Chief Minister","on":true,"days":[1,2,3,4,5],"from":0,"to":48,"note":"+10% construction, research and training speed"},
   {"key":"justice","name":"Minister of Justice","on":false,"days":[1,2,3,4,5],"from":0,"to":48,"note":""},
   {"key":"interior","name":"Minister of the Interior","on":false,"days":[1,2,3,4,5],"from":0,"to":48,"note":""},
   {"key":"field","name":"Field Commander","on":false,"days":[1,2,3,4,5],"from":0,"to":48,"note":""},
   {"key":"marshal","name":"Marshal","on":false,"days":[1,2,3,4,5],"from":0,"to":48,"note":""}
  ]'::jsonb
$$;
create or replace function public.appt_default_rules() returns jsonb language sql immutable set search_path = '' as $$
  select '{"maxSlots":1,"fallback":false}'::jsonb
$$;

-- checks the form, the rules and the positions an owner wants to save; returns null when fine, else a short error code
create or replace function public.appt_check_config(q jsonb, r jsonb, p jsonb) returns text language plpgsql immutable set search_path = '' as $$
declare x jsonb; o jsonb; ids text[] := '{}'; keys text[] := '{}'; d jsonb; tc int := 0;
begin
  if jsonb_typeof(q) <> 'array' or jsonb_array_length(q) > 30 then return 'bad_questions'; end if;
  for x in select * from jsonb_array_elements(q) loop
    if jsonb_typeof(x) <> 'object' or coalesce(x->>'id', '') !~ '^[a-z0-9_]{1,12}$' or (x->>'id') = any (ids) then return 'bad_questions'; end if;
    ids := ids || (x->>'id');
    if char_length(coalesce(x->>'label', '')) not between 1 and 90 then return 'bad_questions'; end if;
    if coalesce(x->>'type', '') not in ('number', 'yesno', 'choice', 'multi', 'text', 'times') then return 'bad_questions'; end if;
    if x->>'type' = 'times' then tc := tc + 1; end if;
    if x->>'type' in ('choice', 'multi') then
      if coalesce(jsonb_typeof(x->'options'), '') <> 'array' or jsonb_array_length(x->'options') not between 2 and 20 then return 'bad_questions'; end if;
      for o in select * from jsonb_array_elements(x->'options') loop if jsonb_typeof(o) <> 'string' or char_length(o #>> '{}') not between 1 and 40 then return 'bad_questions'; end if; end loop;
    end if;
    if x ? 'rank' and (x->>'rank' not in ('high', 'low') or x->>'type' <> 'number') then return 'bad_questions'; end if;
    if x ? 'must' and (x->>'must' <> 'yes' or x->>'type' <> 'yesno') then return 'bad_questions'; end if;
    if x ? 'min' and (coalesce(jsonb_typeof(x->'min'), '') <> 'number' or x->>'type' <> 'number') then return 'bad_questions'; end if;
  end loop;
  if tc > 1 then return 'bad_questions'; end if;
  if jsonb_typeof(r) <> 'object' or coalesce((r->>'maxSlots')::int, 1) not between 1 and 10 then return 'bad_rules'; end if;
  if jsonb_typeof(p) <> 'array' or jsonb_array_length(p) > 12 then return 'bad_positions'; end if;
  for x in select * from jsonb_array_elements(p) loop
    if jsonb_typeof(x) <> 'object' or coalesce(x->>'key', '') !~ '^[a-z0-9_]{1,16}$' or (x->>'key') = any (keys) then return 'bad_positions'; end if;
    keys := keys || (x->>'key');
    if char_length(coalesce(x->>'name', '')) not between 1 and 40 or char_length(coalesce(x->>'note', '')) > 200 then return 'bad_positions'; end if;
    if coalesce(jsonb_typeof(x->'on'), '') <> 'boolean' or coalesce(jsonb_typeof(x->'days'), '') <> 'array' then return 'bad_positions'; end if;
    for d in select * from jsonb_array_elements(x->'days') loop if jsonb_typeof(d) <> 'number' or (d #>> '{}')::numeric not between 1 and 5 then return 'bad_positions'; end if; end loop;
    if coalesce(jsonb_typeof(x->'from'), '') <> 'number' or coalesce(jsonb_typeof(x->'to'), '') <> 'number' or (x->>'from')::int < 0 or (x->>'to')::int > 48 or (x->>'from')::int >= (x->>'to')::int then return 'bad_positions'; end if;
  end loop;
  return null;
exception when others then return 'bad_config';
end $$;

-- what the form screen needs. Everybody of the server: whether it is on, the window, the questions, the open positions, and his own answers.
-- Leadership also gets the rules; the owner flag says who may change the settings.
create or replace function public.appt_info(p_community uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.appt_settings; uid uuid := (select auth.uid()); lead boolean; own boolean; st text; mine jsonb; pub boolean;
begin
  if uid is null or not public.hub_member_of(p_community) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  lead := public.is_leader(p_community); own := public.is_owner(p_community);
  select * into s from public.appt_settings where community_id = p_community;
  if not found then s.enabled := false; s.questions := public.appt_default_questions(); s.rules := public.appt_default_rules(); s.positions := public.appt_default_positions(); end if;
  if not s.enabled and not own then return jsonb_build_object('ok', true, 'enabled', false, 'owner', false, 'leader', lead); end if;
  st := case when not s.enabled then 'off' when s.opens_at is not null and now() < s.opens_at then 'soon' when s.closes_at is not null and now() >= s.closes_at then 'closed' when s.opens_at is null and s.closes_at is null then 'closed' else 'open' end;
  select jsonb_build_object('answers', r.answers, 'updated_at', r.updated_at) into mine from public.appt_requests r where r.community_id = p_community and r.user_id = uid;
  select (published is not null) into pub from public.appt_plan where community_id = p_community;
  return jsonb_build_object('ok', true, 'enabled', s.enabled, 'owner', own, 'leader', lead, 'state', st, 'opens_at', s.opens_at, 'closes_at', s.closes_at, 'now', now(),
    'questions', s.questions, 'positions', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(s.positions) x where lead or (x->>'on')::boolean),
    'rules', case when lead then s.rules else null end, 'mine', mine, 'published', coalesce(pub, false));
end $$;
create or replace function public.appt_on(p_community uuid) returns boolean language sql stable security definer set search_path = '' as $$
  select public.hub_member_of(p_community) and coalesce((select enabled from public.appt_settings where community_id = p_community), false)
$$;

create or replace function public.appt_settings_save(p_community uuid, p_enabled boolean, p_opens timestamptz, p_closes timestamptz, p_questions jsonb, p_rules jsonb, p_positions jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare e text;
begin
  if (select auth.uid()) is null or not public.is_owner(p_community) then return jsonb_build_object('ok', false, 'error', 'not_owner'); end if;
  e := public.appt_check_config(p_questions, p_rules, p_positions);
  if e is not null then return jsonb_build_object('ok', false, 'error', e); end if;
  if p_opens is not null and p_closes is not null and p_closes <= p_opens then return jsonb_build_object('ok', false, 'error', 'bad_times'); end if;
  insert into public.appt_settings (community_id, enabled, opens_at, closes_at, questions, rules, positions, updated_at)
    values (p_community, coalesce(p_enabled, false), p_opens, p_closes, p_questions, p_rules, p_positions, now())
    on conflict (community_id) do update set enabled = excluded.enabled, opens_at = excluded.opens_at, closes_at = excluded.closes_at, questions = excluded.questions, rules = excluded.rules, positions = excluded.positions, updated_at = now();
  insert into public.audit_log (community_id, user_id, action, detail) values (p_community, (select auth.uid()), 'appt_settings', jsonb_build_object('enabled', coalesce(p_enabled, false)));
  return jsonb_build_object('ok', true);
end $$;

-- the answers of one player: checked against the questions of the server, only known questions are kept
create or replace function public.appt_submit(p_community uuid, p_answers jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); s public.appt_settings; nm text; aid uuid; q jsonb; v jsonb; clean jsonb := '{}'::jsonb; id text; ty text; n numeric; a jsonb; o jsonb; okv boolean; arr jsonb;
  win text[] := array['00-02','02-04','04-06','06-08','08-10','10-12','12-14','14-16','16-18','18-20','20-22','22-24'];
begin
  if uid is null or not public.hub_member_of(p_community) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  select * into s from public.appt_settings where community_id = p_community;
  if not found or not s.enabled then return jsonb_build_object('ok', false, 'error', 'off'); end if;
  if not ((s.opens_at is null or now() >= s.opens_at) and (s.closes_at is null or now() < s.closes_at) and (s.opens_at is not null or s.closes_at is not null)) then return jsonb_build_object('ok', false, 'error', 'closed'); end if;
  if p_answers is null or jsonb_typeof(p_answers) <> 'object' or char_length(p_answers::text) > 6000 then return jsonb_build_object('ok', false, 'error', 'bad_answers'); end if;
  select p.name, p.alliance_id into nm, aid from public.players p where p.user_id = uid and p.community_id = p_community and p.status = 'approved';
  if nm is null then select h.username into nm from public.hub_users h where h.user_id = uid; end if;
  if nm is null then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  for q in select * from jsonb_array_elements(s.questions) loop
    id := q->>'id'; ty := q->>'type'; v := p_answers->id;
    if v is null or v = 'null'::jsonb or (jsonb_typeof(v) = 'string' and btrim(v #>> '{}') = '') or (jsonb_typeof(v) = 'array' and jsonb_array_length(v) = 0) then
      if coalesce((q->>'required')::boolean, true) then return jsonb_build_object('ok', false, 'error', 'missing', 'question', id); end if;
      continue;
    end if;
    if ty = 'number' then
      begin n := (v #>> '{}')::numeric; exception when others then return jsonb_build_object('ok', false, 'error', 'bad_number', 'question', id); end;
      if n < 0 or n > 10000000 then return jsonb_build_object('ok', false, 'error', 'bad_number', 'question', id); end if;
      clean := clean || jsonb_build_object(id, trim_scale(round(n, 2)));
    elsif ty = 'yesno' then
      if (v #>> '{}') not in ('yes', 'no') then return jsonb_build_object('ok', false, 'error', 'bad_answers', 'question', id); end if;
      clean := clean || jsonb_build_object(id, v #>> '{}');
    elsif ty = 'choice' then
      okv := exists (select 1 from jsonb_array_elements(q->'options') x where x = v);
      if not okv then return jsonb_build_object('ok', false, 'error', 'bad_answers', 'question', id); end if;
      clean := clean || jsonb_build_object(id, v);
    elsif ty in ('multi', 'times') then
      if jsonb_typeof(v) <> 'array' then return jsonb_build_object('ok', false, 'error', 'bad_answers', 'question', id); end if;
      arr := '[]'::jsonb;
      for a in select * from jsonb_array_elements(v) loop
        if ty = 'times' then okv := (a #>> '{}') = any (win); else okv := exists (select 1 from jsonb_array_elements(q->'options') x where x = a); end if;
        if not okv then return jsonb_build_object('ok', false, 'error', 'bad_answers', 'question', id); end if;
        if not arr @> jsonb_build_array(a) then arr := arr || jsonb_build_array(a); end if;
      end loop;
      clean := clean || jsonb_build_object(id, arr);
    else
      if char_length(v #>> '{}') > 300 then return jsonb_build_object('ok', false, 'error', 'bad_answers', 'question', id); end if;
      clean := clean || jsonb_build_object(id, to_jsonb(btrim(v #>> '{}')));
    end if;
  end loop;
  insert into public.appt_requests (community_id, user_id, name, alliance_id, answers) values (p_community, uid, nm, aid, clean)
    on conflict (community_id, user_id) do update set name = excluded.name, alliance_id = excluded.alliance_id, answers = excluded.answers, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.appt_withdraw(p_community uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not public.hub_member_of(p_community) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  delete from public.appt_requests where community_id = p_community and user_id = (select auth.uid());
  return jsonb_build_object('ok', true);
end $$;

-- leadership of the server: all the requests, and the plan
create or replace function public.appt_requests_list(p_community uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not public.is_leader(p_community) then return jsonb_build_object('ok', false, 'error', 'not_leader'); end if;
  return jsonb_build_object('ok', true, 'rows', (select coalesce(jsonb_agg(jsonb_build_object('name', r.name, 'tag', a.tag, 'answers', r.answers, 'at', r.updated_at) order by r.updated_at), '[]'::jsonb)
    from public.appt_requests r left join public.alliances a on a.id = r.alliance_id where r.community_id = p_community));
end $$;
create or replace function public.appt_plan_get(p_community uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.appt_plan;
begin
  if (select auth.uid()) is null or not public.is_leader(p_community) then return jsonb_build_object('ok', false, 'error', 'not_leader'); end if;
  select * into r from public.appt_plan where community_id = p_community;
  return jsonb_build_object('ok', true, 'draft', coalesce(r.draft, '{}'::jsonb), 'published', r.published, 'published_at', r.published_at, 'same', r.published is not null and r.published = r.draft);
end $$;
create or replace function public.appt_plan_save(p_community uuid, p_draft jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare k text; dd text; ss text; nm jsonb;
begin
  if (select auth.uid()) is null or not public.is_leader(p_community) then return jsonb_build_object('ok', false, 'error', 'not_leader'); end if;
  if p_draft is null or jsonb_typeof(p_draft) <> 'object' or char_length(p_draft::text) > 80000 then return jsonb_build_object('ok', false, 'error', 'bad_plan'); end if;
  for k in select jsonb_object_keys(p_draft) loop
    if k !~ '^[a-z0-9_]{1,16}$' or jsonb_typeof(p_draft->k) <> 'object' then return jsonb_build_object('ok', false, 'error', 'bad_plan'); end if;
    for dd in select jsonb_object_keys(p_draft->k) loop
      if dd !~ '^[1-5]$' or jsonb_typeof(p_draft->k->dd) <> 'object' then return jsonb_build_object('ok', false, 'error', 'bad_plan'); end if;
      for ss in select jsonb_object_keys(p_draft->k->dd) loop
        nm := p_draft->k->dd->ss;
        if ss !~ '^([0-9]|[1-3][0-9]|4[0-7])$' or jsonb_typeof(nm) <> 'string' or char_length(nm #>> '{}') not between 1 and 40 then return jsonb_build_object('ok', false, 'error', 'bad_plan'); end if;
      end loop;
    end loop;
  end loop;
  insert into public.appt_plan (community_id, draft, updated_at) values (p_community, p_draft, now())
    on conflict (community_id) do update set draft = excluded.draft, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;
create or replace function public.appt_publish(p_community uuid, p_on boolean default true) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null or not public.is_leader(p_community) then return jsonb_build_object('ok', false, 'error', 'not_leader'); end if;
  insert into public.appt_plan (community_id) values (p_community) on conflict do nothing;
  if coalesce(p_on, true) then update public.appt_plan set published = draft, published_at = now() where community_id = p_community;
  else update public.appt_plan set published = null, published_at = null where community_id = p_community; end if;
  insert into public.audit_log (community_id, user_id, action, detail) values (p_community, (select auth.uid()), case when coalesce(p_on, true) then 'appt_publish' else 'appt_unpublish' end, '{}'::jsonb);
  return jsonb_build_object('ok', true);
end $$;
-- players of the server: the published schedule of the whole server (all alliances see the same)
create or replace function public.appt_schedule(p_community uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare s public.appt_settings; r public.appt_plan;
begin
  if (select auth.uid()) is null or not public.hub_member_of(p_community) then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  select * into s from public.appt_settings where community_id = p_community;
  if not found or not s.enabled then return jsonb_build_object('ok', true, 'enabled', false); end if;
  select * into r from public.appt_plan where community_id = p_community;
  return jsonb_build_object('ok', true, 'enabled', true, 'published', r.published, 'published_at', r.published_at,
    'positions', (select coalesce(jsonb_agg(x), '[]'::jsonb) from jsonb_array_elements(s.positions) x where (x->>'on')::boolean or (r.published ? (x->>'key'))));
end $$;

revoke all on function public.appt_default_questions(), public.appt_default_positions(), public.appt_default_rules(), public.appt_check_config(jsonb, jsonb, jsonb) from public, anon, authenticated;
revoke all on function public.appt_info(uuid), public.appt_on(uuid), public.appt_settings_save(uuid, boolean, timestamptz, timestamptz, jsonb, jsonb, jsonb), public.appt_submit(uuid, jsonb), public.appt_withdraw(uuid),
  public.appt_requests_list(uuid), public.appt_plan_get(uuid), public.appt_plan_save(uuid, jsonb), public.appt_publish(uuid, boolean), public.appt_schedule(uuid) from public, anon;
grant execute on function public.appt_info(uuid), public.appt_on(uuid), public.appt_settings_save(uuid, boolean, timestamptz, timestamptz, jsonb, jsonb, jsonb), public.appt_submit(uuid, jsonb), public.appt_withdraw(uuid),
  public.appt_requests_list(uuid), public.appt_plan_get(uuid), public.appt_plan_save(uuid, jsonb), public.appt_publish(uuid, boolean), public.appt_schedule(uuid) to authenticated;
notify pgrst, 'reload schema';
