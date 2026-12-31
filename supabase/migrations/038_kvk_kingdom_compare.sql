-- KvK: also keep the leaderboards of our own kingdom (to compare it with the opponent's).
alter table public.kv_kingdom add column if not exists mine_kid int check (mine_kid is null or mine_kid between 1 and 99999);
alter table public.kv_kingdom add column if not exists mine_boards jsonb check (mine_boards is null or (jsonb_typeof(mine_boards) = 'object' and pg_column_size(mine_boards) < 3000000));
alter table public.kv_kingdom add column if not exists mine_captured text;

drop function if exists public.kk_save(uuid, int, jsonb, jsonb, text);
create or replace function public.kk_save(p_event uuid, p_kid int, p_info jsonb, p_boards jsonb, p_captured text,
  p_mine_kid int default null, p_mine_boards jsonb default null, p_mine_captured text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_kid is null or p_kid < 1 or p_kid > 99999 or jsonb_typeof(p_boards) <> 'object' or jsonb_typeof(p_info) <> 'object'
     or (p_mine_boards is not null and (jsonb_typeof(p_mine_boards) <> 'object' or p_mine_kid is null or p_mine_kid < 1 or p_mine_kid > 99999)) then
    return jsonb_build_object('ok', false, 'error', 'bad_input');
  end if;
  if pg_column_size(p_boards) >= 3000000 or coalesce(pg_column_size(p_mine_boards), 0) >= 3000000 then return jsonb_build_object('ok', false, 'error', 'too_big'); end if;
  insert into public.kv_kingdom (event_id, kid, info, boards, captured_at, mine_kid, mine_boards, mine_captured, fetched_by)
  values (p_event, p_kid, p_info, p_boards, left(p_captured, 40), p_mine_kid, p_mine_boards, left(p_mine_captured, 40), (select auth.uid()))
  on conflict (event_id) do update set kid = excluded.kid, info = excluded.info, boards = excluded.boards, captured_at = excluded.captured_at,
    mine_kid = excluded.mine_kid, mine_boards = excluded.mine_boards, mine_captured = excluded.mine_captured, fetched_at = now(), fetched_by = excluded.fetched_by;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.kk_get(p_event uuid) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare r public.kv_kingdom;
begin
  if not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  select * into r from public.kv_kingdom where event_id = p_event;
  if not found then return null; end if;
  return jsonb_build_object('kid', r.kid, 'info', r.info, 'boards', r.boards, 'captured_at', r.captured_at, 'fetched_at', r.fetched_at,
    'mine', case when r.mine_boards is null then null else jsonb_build_object('kid', r.mine_kid, 'boards', r.mine_boards, 'captured_at', r.mine_captured) end);
end $$;

revoke all on function public.kk_save(uuid, int, jsonb, jsonb, text, int, jsonb, text) from public, anon;
grant execute on function public.kk_save(uuid, int, jsonb, jsonb, text, int, jsonb, text) to authenticated;
revoke all on function public.kk_get(uuid) from public, anon;
grant execute on function public.kk_get(uuid) to authenticated;
notify pgrst, 'reload schema';
