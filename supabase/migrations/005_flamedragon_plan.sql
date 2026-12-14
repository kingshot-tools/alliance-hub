-- 005_flamedragon_plan.sql : plan saving for leadership + one fix.
-- FIX: a player who plays "All the time" is available at teleport time too (the old sheet did the same). 002 treated them as not available.
-- fd_save_plan: replaces the whole plan of an event (rally leaders, who joins which rally in which hour, notes) in ONE transaction.
-- It runs with the caller's rights (row level security) and the triggers of 002 still check every rule.

create or replace function public.fd_ineligible(p_reg uuid, p_hour int) returns text
language plpgsql stable set search_path = '' as $$
declare r public.fd_registrations; part_needs_first boolean;
begin
  select * into r from public.fd_registrations where id = p_reg;
  if not found then return 'x'; end if;
  if exists (select 1 from public.fd_rallies f where f.leader_id = r.id) then return 'l'; end if;
  if r.objective = 'min' then return 'm'; end if;
  if not (r.teleport or r.avail_all) then return 'n'; end if;
  if not (r.avail_all or p_hour = any (r.hours)) then return 'a'; end if;
  select coalesce((e.settings ->> 'partial_needs_first_hour')::boolean, true) into part_needs_first
    from public.events e where e.id = r.event_id;
  if part_needs_first and not r.avail_all and cardinality(r.hours) < 6 and not (1 = any (r.hours)) then return 'f'; end if;
  return '';
end $$;

create or replace function public.fd_publish(p_event uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare snap jsonb; ev public.events;
begin
  select * into ev from public.events where id = p_event;
  if not found or not public.can_manage(ev.community_id, ev.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select jsonb_build_object(
    'size', coalesce((ev.settings ->> 'rally_size')::int, 8),
    'rallies', coalesce((select jsonb_agg(jsonb_build_object('id', f.id, 'leader', l.player_name, 'alliance', al.tag, 'rule', f.rule, 'hours', f.hours) order by f.sort, l.player_name)
                          from public.fd_rallies f join public.fd_registrations l on l.id = f.leader_id join public.alliances al on al.id = l.alliance_id
                         where f.event_id = p_event), '[]'::jsonb),
    'plan', coalesce((select jsonb_object_agg(h::text, per_hour) from (
                select a.hour as h, jsonb_object_agg(a.rally_id::text, names) as per_hour from (
                  select x.hour, x.rally_id, jsonb_agg(jsonb_build_object('n', r.player_name, 'a', al.tag) order by r.player_name) as names
                    from public.fd_assignments x join public.fd_registrations r on r.id = x.registration_id join public.alliances al on al.id = r.alliance_id
                   where x.event_id = p_event group by x.hour, x.rally_id) a group by a.hour) q), '{}'::jsonb),
    'reserve', coalesce((select jsonb_object_agg(h::text, names) from (
                select hh.h, jsonb_agg(jsonb_build_object('n', r.player_name, 'a', al.tag) order by r.player_name) as names
                  from generate_series(1, 6) as hh(h)
                  join public.fd_registrations r on r.event_id = p_event and public.fd_ineligible(r.id, hh.h) in ('', 'f')
                  join public.alliances al on al.id = r.alliance_id
                 where not exists (select 1 from public.fd_assignments x where x.registration_id = r.id and x.hour = hh.h)
                 group by hh.h) q), '{}'::jsonb),
    'points', coalesce((select jsonb_agg(jsonb_build_object('n', r.player_name, 'a', al.tag,
                  'why', case when r.objective = 'min' then 'p' when not (r.teleport or r.avail_all) then 'n' else 't' end) order by r.player_name)
                  from public.fd_registrations r join public.alliances al on al.id = r.alliance_id
                 where r.event_id = p_event and not exists (select 1 from public.fd_rallies f where f.leader_id = r.id)
                   and (r.objective = 'min' or not (r.teleport or r.avail_all)
                        or (public.fd_ineligible(r.id, 1) = 'f' and not exists (select 1 from public.fd_assignments x where x.registration_id = r.id)))), '[]'::jsonb)
  ) into snap;
  insert into public.fd_published (event_id, plan, published_at) values (p_event, snap, now())
    on conflict (event_id) do update set plan = excluded.plan, published_at = excluded.published_at;
  update public.events set status = 'published' where id = p_event;
  insert into public.audit_log (community_id, action, detail) values (ev.community_id, 'fd_publish', jsonb_build_object('event', p_event));
  return snap;
end $$;
revoke all on function public.fd_publish(uuid) from public, anon;
grant execute on function public.fd_publish(uuid) to authenticated;

-- p_rallies: [{"leader": <registration id>, "rule": "any"|"tg8t11", "hours": [1..6]}]   (order = sort order)
-- p_assign : [{"reg": <registration id>, "hour": 1..6, "rally": <registration id of the rally leader>}]
-- p_notes  : {"general": "text", "rallies": {"<leader registration id>": "text"}}
create or replace function public.fd_save_plan(p_event uuid, p_rallies jsonb, p_assign jsonb, p_notes jsonb default '{}'::jsonb) returns void
language plpgsql set search_path = '' as $$
declare ev public.events; r jsonb; a jsonb; n record; rid uuid; txt text; i int := 0;
begin
  select * into ev from public.events where id = p_event and type = 'flamedragon';
  if not found or not public.can_manage(ev.community_id, ev.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if jsonb_typeof(p_rallies) <> 'array' or jsonb_typeof(p_assign) <> 'array'
     or jsonb_array_length(p_rallies) > 60 or jsonb_array_length(p_assign) > 4000 then raise exception 'fd_bad_plan' using errcode = 'P0001'; end if;
  perform pg_advisory_xact_lock(hashtextextended('plan:' || p_event::text, 0));
  delete from public.fd_assignments where event_id = p_event;
  delete from public.fd_notes where event_id = p_event;
  delete from public.fd_rallies where event_id = p_event;
  for r in select * from jsonb_array_elements(p_rallies) loop
    i := i + 1;
    insert into public.fd_rallies (event_id, leader_id, rule, hours, sort)
    values (p_event, (r ->> 'leader')::uuid, coalesce(r ->> 'rule', 'any'),
            coalesce((select array_agg((x #>> '{}')::smallint order by (x #>> '{}')::smallint) from jsonb_array_elements(coalesce(r -> 'hours', '[1,2,3,4,5,6]'::jsonb)) x), '{}'), i);
  end loop;
  for a in select * from jsonb_array_elements(p_assign) loop
    select f.id into rid from public.fd_rallies f where f.event_id = p_event and f.leader_id = (a ->> 'rally')::uuid;
    if rid is null then raise exception 'fd_bad_rally' using errcode = 'P0001'; end if;
    insert into public.fd_assignments (event_id, registration_id, hour, rally_id) values (p_event, (a ->> 'reg')::uuid, (a ->> 'hour')::smallint, rid);
  end loop;
  txt := btrim(coalesce(p_notes ->> 'general', ''));
  if txt <> '' then insert into public.fd_notes (event_id, rally_id, body) values (p_event, null, left(txt, 400)); end if;
  for n in select key, value from jsonb_each_text(coalesce(p_notes -> 'rallies', '{}'::jsonb)) loop
    txt := btrim(coalesce(n.value, ''));
    if txt = '' then continue; end if;
    select f.id into rid from public.fd_rallies f where f.event_id = p_event and f.leader_id = n.key::uuid;
    if rid is not null then insert into public.fd_notes (event_id, rally_id, body) values (p_event, rid, left(txt, 400)); end if;
  end loop;
  insert into public.audit_log (community_id, action, detail) values (ev.community_id, 'fd_save_plan', jsonb_build_object('event', p_event));
end $$;
revoke all on function public.fd_save_plan(uuid, jsonb, jsonb, jsonb) from public, anon;
grant execute on function public.fd_save_plan(uuid, jsonb, jsonb, jsonb) to authenticated;
