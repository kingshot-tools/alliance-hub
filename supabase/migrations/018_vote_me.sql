-- A player votes for the Buffs poll with one button: the name is his own confirmed name (a leader votes with his login name). Re-runnable.
create or replace function public.bf_vote_me(p_round uuid, p_hp text default '', p_ms int default 0) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); cid uuid; nm text;
begin
  if uid is null then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  select g.community_id into cid from public.bf_rounds r join public.bf_groups g on g.id = r.group_id where r.id = p_round;
  if cid is null then return jsonb_build_object('ok', false, 'error', 'no_poll'); end if;
  select p.name into nm from public.players p where p.user_id = uid and p.community_id = cid and p.status = 'approved';
  if nm is null and public.is_leader(cid) then select h.username into nm from public.hub_users h where h.user_id = uid; end if;
  if nm is null then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  return public.bf_vote(p_round, nm, p_hp, p_ms);
end $$;
revoke all on function public.bf_vote_me(uuid, text, int) from public, anon;
grant execute on function public.bf_vote_me(uuid, text, int) to authenticated;
notify pgrst, 'reload schema';
