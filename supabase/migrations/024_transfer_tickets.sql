-- 024_transfer_tickets.sql : two kinds of transfer tickets and a history. Re-runnable.
--   normal tickets: players whose power is at or below the server cap.  special tickets: players above the cap.
--   A season has its own totals for both kinds; an alliance may have its own share of both (empty = no limit of its own).
alter table public.tr_seasons add column if not exists power_cap bigint check (power_cap >= 0);
alter table public.tr_seasons add column if not exists special_tickets int not null default 0 check (special_tickets between 0 and 5000);
alter table public.tr_alloc alter column tickets drop not null; alter table public.tr_alloc alter column tickets drop default;
alter table public.tr_alloc add column if not exists special int check (special between 0 and 5000);
alter table public.tr_cands add column if not exists ticket text check (ticket in ('normal', 'special'));
revoke update on public.tr_seasons from authenticated; grant update (name, starts_on, ends_on, tickets, special_tickets, power_cap) on public.tr_seasons to authenticated;

update public.tr_cands set ticket = 'normal' where status in ('invited', 'arrived') and ticket is null;

drop function if exists public.tr_used(uuid);
create or replace function public.tr_used(p_season uuid) returns table (alliance_id uuid, used int, used_special int, alloc int, alloc_special int)
language sql stable security definer set search_path = '' as $$
  select a.id,
    (select count(*)::int from public.tr_cands c where c.season_id = p_season and c.alliance_id = a.id and c.status in ('invited', 'arrived') and c.ticket = 'normal'),
    (select count(*)::int from public.tr_cands c where c.season_id = p_season and c.alliance_id = a.id and c.status in ('invited', 'arrived') and c.ticket = 'special'),
    (select t.tickets from public.tr_alloc t where t.season_id = p_season and t.alliance_id = a.id),
    (select t.special from public.tr_alloc t where t.season_id = p_season and t.alliance_id = a.id)
  from public.alliances a join public.tr_seasons s on s.id = p_season and s.community_id = a.community_id where public.tr_can_see_season(p_season)
$$;
revoke all on function public.tr_used(uuid) from public, anon; grant execute on function public.tr_used(uuid) to authenticated;

-- the record of every season of a server: tickets used per alliance, normal and special (leadership and the manager see it, so it stays fair)
create or replace function public.tr_history(p_community uuid) returns table (season_id uuid, alliance_id uuid, used int, used_special int, alloc int, alloc_special int)
language sql stable security definer set search_path = '' as $$
  select s.id, a.id,
    (select count(*)::int from public.tr_cands c where c.season_id = s.id and c.alliance_id = a.id and c.status in ('invited', 'arrived') and c.ticket = 'normal'),
    (select count(*)::int from public.tr_cands c where c.season_id = s.id and c.alliance_id = a.id and c.status in ('invited', 'arrived') and c.ticket = 'special'),
    (select t.tickets from public.tr_alloc t where t.season_id = s.id and t.alliance_id = a.id),
    (select t.special from public.tr_alloc t where t.season_id = s.id and t.alliance_id = a.id)
  from public.tr_seasons s join public.alliances a on a.community_id = s.community_id
  where s.community_id = p_community and public.tr_can_see_season(s.id)
$$;
revoke all on function public.tr_history(uuid) from public, anon; grant execute on function public.tr_history(uuid) to authenticated;

create or replace function public.tr_invite(p_cand uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.tr_cands; s public.tr_seasons; kind text; used_all int; used_al int; al int; lim int; al_row boolean;
begin
  select * into c from public.tr_cands where id = p_cand; select * into s from public.tr_seasons where id = c.season_id;
  if c.id is null or not public.tr_is_manager(c.season_id) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if c.status <> 'approved' then return jsonb_build_object('ok', false, 'error', 'wrong_status'); end if;
  kind := case when s.power_cap is not null and c.power is not null and c.power > s.power_cap then 'special' else 'normal' end;
  lim := case when kind = 'special' then s.special_tickets else s.tickets end;
  select count(*) into used_all from public.tr_cands where season_id = c.season_id and status in ('invited', 'arrived') and ticket = kind;
  if used_all >= lim then return jsonb_build_object('ok', false, 'error', case when kind = 'special' then 'no_special_server' else 'no_tickets_server' end); end if;
  select case when kind = 'special' then t.special else t.tickets end into al from public.tr_alloc t where t.season_id = c.season_id and t.alliance_id = c.alliance_id;
  if al is not null then
    select count(*) into used_al from public.tr_cands where season_id = c.season_id and alliance_id = c.alliance_id and status in ('invited', 'arrived') and ticket = kind;
    if used_al >= al then return jsonb_build_object('ok', false, 'error', case when kind = 'special' then 'no_special_alliance' else 'no_tickets_alliance' end); end if;
  end if;
  update public.tr_cands set status = 'invited', invited_at = now(), ticket = kind where id = p_cand;
  return jsonb_build_object('ok', true, 'status', 'invited', 'ticket', kind);
end $$;

create or replace function public.tr_undo(p_cand uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare c public.tr_cands; ns text;
begin
  select * into c from public.tr_cands where id = p_cand;
  if c.id is null or not public.tr_is_manager(c.season_id) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  ns := case c.status when 'arrived' then 'invited' when 'invited' then 'approved' else null end;
  if ns is null then return jsonb_build_object('ok', false, 'error', 'wrong_status'); end if;
  update public.tr_cands set status = ns, invited_at = case when ns = 'approved' then null else invited_at end, ticket = case when ns = 'approved' then null else ticket end where id = p_cand;
  return jsonb_build_object('ok', true, 'status', ns);
end $$;
-- an alliance cannot change a candidate's ticket kind by editing the power after the invite: the kind is fixed when the invite is sent
notify pgrst, 'reload schema';
