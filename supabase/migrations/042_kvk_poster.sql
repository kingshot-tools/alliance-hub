-- 042: the KvK poster draft is saved on the server (leadership of the event only), so it is the same on phone and PC.
-- Re-runnable.
create table if not exists public.kv_poster (
  event_id   uuid primary key references public.events(id) on delete cascade,
  data       jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.kv_poster enable row level security;
revoke all on public.kv_poster from anon, authenticated;

create or replace function public.kp_get(p_event uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare r public.kv_poster;
begin
  if not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into r from public.kv_poster where event_id = p_event;
  if not found then return jsonb_build_object('found', false); end if;
  return jsonb_build_object('found', true, 'data', r.data, 'at', r.updated_at);
end $$;

create or replace function public.kp_save(p_event uuid, p_data jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or pg_column_size(p_data) > 60000 then return jsonb_build_object('ok', false, 'error', 'bad_data'); end if;
  if not exists (select 1 from public.events where id = p_event and type = 'kvk') then return jsonb_build_object('ok', false, 'error', 'bad_event'); end if;
  if not public.fd_hit('kps:' || (select auth.uid())::text, 60, 60) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  insert into public.kv_poster (event_id, data, updated_by) values (p_event, p_data, (select auth.uid()))
    on conflict (event_id) do update set data = excluded.data, updated_at = now(), updated_by = excluded.updated_by;
  return jsonb_build_object('ok', true);
end $$;

do $$ declare f text; begin
  foreach f in array array['kp_get(uuid)', 'kp_save(uuid, jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
