-- 025_fd_map.sql : Flamedragon map. Leadership places the targets (the 4 aeries and the Palace, in order) and the teleport
-- pins for each hour; the map is copied into the published plan when leadership presses Publish. Re-runnable.
-- data = {"1": {"tg": ["attack","palace"], "pins": [{"x": 205, "y": 150, "n": "Group A"}]}, "2": {...}}   (hours 1..6)
create or replace function public.fd_valid_map(d jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare k text; h jsonb; p jsonb; seen text[]; b text;
begin
  if d is null or jsonb_typeof(d) <> 'object' or pg_column_size(d) > 12000 then return false; end if;
  for k in select jsonb_object_keys(d) loop
    if k not in ('1', '2', '3', '4', '5', '6') then return false; end if;
    h := d -> k;
    if jsonb_typeof(h) <> 'object' or jsonb_typeof(h -> 'tg') <> 'array' or jsonb_typeof(h -> 'pins') <> 'array' then return false; end if;
    if jsonb_array_length(h -> 'tg') > 5 or jsonb_array_length(h -> 'pins') > 14 then return false; end if;
    seen := '{}';
    for b in select jsonb_array_elements_text(h -> 'tg') loop
      if b not in ('palace', 'attack', 'lethality', 'defence', 'health') or b = any (seen) then return false; end if;
      seen := seen || b;
    end loop;
    for p in select jsonb_array_elements(h -> 'pins') loop
      if jsonb_typeof(p) <> 'object' or jsonb_typeof(p -> 'x') <> 'number' or jsonb_typeof(p -> 'y') <> 'number' or jsonb_typeof(p -> 'n') <> 'string' then return false; end if;
      if (p ->> 'x')::numeric not between 0 and 800 or (p ->> 'y')::numeric not between 0 and 625 or char_length(p ->> 'n') > 24 then return false; end if;
    end loop;
  end loop;
  return true;
end $$;

create table if not exists public.fd_map (
  event_id   uuid primary key references public.events(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb check (public.fd_valid_map(data)),
  updated_at timestamptz not null default now()
);
alter table public.fd_map enable row level security;
drop policy if exists fd_map_manage on public.fd_map;
create policy fd_map_manage on public.fd_map for all to authenticated
  using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));
revoke all on public.fd_map from anon, public;
grant select, insert, update, delete on public.fd_map to authenticated;
-- players never read this table: they get the copy inside the published plan.

create or replace function public.fd_publish(p_event uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare snap jsonb; ev public.events;
begin
  select * into ev from public.events where id = p_event;
  if not found or not public.ev_manage(ev.community_id, ev.alliance_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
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
    ,'map', coalesce((select m.data from public.fd_map m where m.event_id = p_event), '{}'::jsonb)
  ) into snap;
  insert into public.fd_published (event_id, plan, published_at) values (p_event, snap, now())
    on conflict (event_id) do update set plan = excluded.plan, published_at = excluded.published_at;
  update public.events set status = 'published' where id = p_event;
  insert into public.audit_log (community_id, action, detail) values (ev.community_id, 'fd_publish', jsonb_build_object('event', p_event));
  return snap;
end $$;
revoke all on function public.fd_publish(uuid) from public, anon;
grant execute on function public.fd_publish(uuid) to authenticated;
notify pgrst, 'reload schema';
