-- Player lookup: allow a bigger kept record (all heroes + gear + pictures) and no longer require the paths list.
create or replace function public.mp_save(p_server int, p_governor text, p_name text, p_kid int, p_kept jsonb, p_paths text[], p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid; uid uuid := (select auth.uid());
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null or not public.is_leader(cid) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_governor !~ '^[0-9]{3,12}$' or jsonb_typeof(p_kept) <> 'object' or cardinality(coalesce(p_paths, '{}')) > 3000 then return jsonb_build_object('ok', false, 'error', 'bad_input'); end if;
  if pg_column_size(p_kept) >= 250000 then return jsonb_build_object('ok', false, 'error', 'too_big'); end if;
  if (select count(*) from public.player_intel where community_id = cid) >= 2000 and not exists (select 1 from public.player_intel where community_id = cid and governor_id = p_governor) then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;
  insert into public.player_intel (community_id, governor_id, name, kid, kept, paths, note, created_by)
  values (cid, p_governor, left(p_name, 60), p_kid, p_kept, coalesce(p_paths, '{}'), left(nullif(btrim(p_note), ''), 300), uid)
  on conflict (community_id, governor_id) do update set name = excluded.name, kid = excluded.kid, kept = excluded.kept, paths = excluded.paths,
    note = coalesce(excluded.note, public.player_intel.note), fetched_at = now();
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.mp_save(int, text, text, int, jsonb, text[], text) from public, anon;
grant execute on function public.mp_save(int, text, text, int, jsonb, text[], text) to authenticated;
notify pgrst, 'reload schema';
