-- 028_alliance_add.sql : an owner of a server (or the platform owner) can add an alliance to that server after it was created.
create or replace function public.alliance_add(p_community uuid, p_tag text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare t text := upper(btrim(coalesce(p_tag, ''))); aid uuid;
begin
  if not exists (select 1 from public.communities where id = p_community) then return jsonb_build_object('ok', false, 'error', 'no_server'); end if;
  if not public.is_owner(p_community) then return jsonb_build_object('ok', false, 'error', 'not_admin'); end if;
  if char_length(t) < 2 or char_length(t) > 8 then return jsonb_build_object('ok', false, 'error', 'bad_alliances'); end if;
  if exists (select 1 from public.alliances where community_id = p_community and upper(tag) = t) then return jsonb_build_object('ok', false, 'error', 'alliance_exists'); end if;
  if (select count(*) from public.alliances where community_id = p_community) >= 12 then return jsonb_build_object('ok', false, 'error', 'too_many'); end if;
  insert into public.alliances (community_id, tag) values (p_community, t) returning id into aid;
  insert into public.audit_log (community_id, action, detail) values (p_community, 'alliance_add', jsonb_build_object('tag', t));
  return jsonb_build_object('ok', true, 'alliance_id', aid);
end $$;
revoke all on function public.alliance_add(uuid, text) from public, anon;
grant execute on function public.alliance_add(uuid, text) to authenticated;
notify pgrst, 'reload schema';
