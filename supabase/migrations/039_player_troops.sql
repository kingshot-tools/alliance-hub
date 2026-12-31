-- Players keep their troop levels (level + True Gold per troop type) on their profile; event registrations are prefilled from it.
alter table public.players add column if not exists troops jsonb;
alter table public.players add column if not exists troops_at timestamptz;
do $$ begin
  if not exists (select 1 from pg_constraint where conname = 'players_troops_valid') then
    alter table public.players add constraint players_troops_valid check (troops is null or public.fd_valid_troops(troops));
  end if;
end $$;

create or replace function public.pl_troops_get(p_server int) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid; p public.players;
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return jsonb_build_object('ok', false, 'error', 'no_server'); end if;
  select * into p from public.players where user_id = (select auth.uid()) and community_id = cid;
  if not found then return jsonb_build_object('ok', true, 'found', false); end if;
  return jsonb_build_object('ok', true, 'found', true, 'troops', p.troops, 'at', p.troops_at);
end $$;

create or replace function public.pl_troops_set(p_server int, p_troops jsonb) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid; n int;
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return jsonb_build_object('ok', false, 'error', 'no_server'); end if;
  if not public.fd_valid_troops(p_troops) then return jsonb_build_object('ok', false, 'error', 'bad_troops'); end if;
  if public.fd_hit('trs:' || (select auth.uid())::text, 60, 30) is not true then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  update public.players set troops = p_troops, troops_at = now() where user_id = (select auth.uid()) and community_id = cid;
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pl_troops_get(int) from public, anon; grant execute on function public.pl_troops_get(int) to authenticated;
revoke all on function public.pl_troops_set(int, jsonb) from public, anon; grant execute on function public.pl_troops_set(int, jsonb) to authenticated;
notify pgrst, 'reload schema';
