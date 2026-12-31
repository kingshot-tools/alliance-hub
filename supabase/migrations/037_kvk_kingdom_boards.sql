-- KvK: the opponent kingdom's leaderboards (from MightPulse), one snapshot per event, leadership of the server only.
create table if not exists public.kv_kingdom (
  event_id   uuid primary key references public.events(id) on delete cascade,
  kid        int not null check (kid between 1 and 99999),
  info       jsonb not null default '{}'::jsonb check (jsonb_typeof(info) = 'object' and pg_column_size(info) < 3000000),
  boards     jsonb not null default '{}'::jsonb check (jsonb_typeof(boards) = 'object' and pg_column_size(boards) < 3000000),
  captured_at text,
  fetched_at timestamptz not null default now(),
  fetched_by uuid
);
alter table public.kv_kingdom enable row level security;   -- no policies: reached only through the functions below

create or replace function public.kk_get(p_event uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.kv_kingdom;
begin
  if not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into r from public.kv_kingdom where event_id = p_event;
  if not found then return null; end if;
  return jsonb_build_object('kid', r.kid, 'info', r.info, 'boards', r.boards, 'captured_at', r.captured_at, 'fetched_at', r.fetched_at);
end $$;

create or replace function public.kk_save(p_event uuid, p_kid int, p_info jsonb, p_boards jsonb, p_captured text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_kid is null or p_kid < 1 or p_kid > 99999 or jsonb_typeof(p_boards) <> 'object' or jsonb_typeof(p_info) <> 'object' then return jsonb_build_object('ok', false, 'error', 'bad_input'); end if;
  if pg_column_size(p_boards) >= 3000000 then return jsonb_build_object('ok', false, 'error', 'too_big'); end if;
  insert into public.kv_kingdom (event_id, kid, info, boards, captured_at, fetched_by) values (p_event, p_kid, p_info, p_boards, left(p_captured, 40), (select auth.uid()))
  on conflict (event_id) do update set kid = excluded.kid, info = excluded.info, boards = excluded.boards, captured_at = excluded.captured_at, fetched_at = now(), fetched_by = excluded.fetched_by;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.kk_delete(p_event uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.kv_kingdom where event_id = p_event;
end $$;

do $$ declare f text; begin
  foreach f in array array['kk_get(uuid)', 'kk_save(uuid, int, jsonb, jsonb, text)', 'kk_delete(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
