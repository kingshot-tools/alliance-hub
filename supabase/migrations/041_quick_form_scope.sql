-- 041: who may open the quick form for which alliance.
--  * server owner (and platform admin) and leaders of the whole server: any alliance of the server (shared events such as Flamedragon)
--  * leader of one alliance: only his own alliance. The other alliances already in the form are left untouched.
--  * an event that belongs to one alliance (Swordland, Tri-Alliance Clash) always uses that alliance.
-- Re-runnable. Replaces eq_settings_get / eq_settings_save from 040.

create or replace function public.eq_scope(p_community uuid) returns uuid[] language sql stable security definer set search_path = '' as $$
  select case
    when public.is_owner(p_community) or exists (select 1 from public.memberships m where m.user_id = (select auth.uid()) and m.community_id = p_community and m.alliance_id is null)
      then coalesce((select array_agg(a.id) from public.alliances a where a.community_id = p_community), '{}')
    else coalesce((select array_agg(distinct m.alliance_id) from public.memberships m where m.user_id = (select auth.uid()) and m.community_id = p_community and m.alliance_id is not null), '{}')
  end
$$;
revoke all on function public.eq_scope(uuid) from public, anon, authenticated;

create or replace function public.eq_settings_get(p_event uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare q public.ev_quick; ev public.events; sc uuid[]; allc int;
begin
  select * into ev from public.events where id = p_event;
  if not found or not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  sc := public.eq_scope(ev.community_id);
  select count(*) into allc from public.alliances where community_id = ev.community_id;
  select * into q from public.ev_quick where event_id = p_event;
  return jsonb_build_object('enabled', coalesce(q.enabled, false), 'token', q.token, 'alliances', to_jsonb(coalesce(q.alliances, '{}')),
                            'scope', to_jsonb(sc), 'full', cardinality(sc) >= allc);
end $$;

create or replace function public.eq_settings_save(p_event uuid, p_enabled boolean, p_alliances uuid[], p_new_token boolean default false) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare ev public.events; sc uuid[]; cur uuid[]; al uuid[]; q public.ev_quick; allc int; is_full boolean; en boolean;
begin
  select * into ev from public.events where id = p_event and type in ('flamedragon', 'swordland', 'triclash');
  if not found or not public.can_manage_event(p_event) then raise exception 'not_allowed' using errcode = '42501'; end if;
  sc := public.eq_scope(ev.community_id);
  select count(*) into allc from public.alliances where community_id = ev.community_id; is_full := cardinality(sc) >= allc;
  select * into q from public.ev_quick where event_id = p_event;
  cur := coalesce(q.alliances, '{}');
  if ev.alliance_id is not null then
    al := case when p_enabled then array[ev.alliance_id] else '{}' end; en := p_enabled;
  else
    -- what he may not manage stays as it is; what he may manage follows his choice
    select coalesce(array_agg(x), '{}') into al from (
      select x from unnest(cur) x where not (x = any (sc))
      union select a.id from public.alliances a where a.community_id = ev.community_id and a.id = any (sc) and a.id = any (coalesce(p_alliances, '{}')) and p_enabled) s;
    en := case when is_full then p_enabled else cardinality(al) > 0 and (p_enabled or coalesce(q.enabled, false)) end;
  end if;
  if p_enabled and cardinality(al) = 0 then return jsonb_build_object('ok', false, 'error', 'no_alliance'); end if;
  if p_new_token and not is_full and ev.alliance_id is null then return jsonb_build_object('ok', false, 'error', 'owner_only'); end if;
  if q.event_id is null then
    insert into public.ev_quick (event_id, enabled, token, alliances) values (p_event, en, replace(gen_random_uuid()::text, '-', ''), al);
  else
    update public.ev_quick set enabled = en, alliances = al, updated_at = now(),
      token = case when p_new_token then replace(gen_random_uuid()::text, '-', '') else token end where event_id = p_event;
  end if;
  return public.eq_settings_get(p_event) || jsonb_build_object('ok', true);
end $$;

do $$ declare f text; begin
  foreach f in array array['eq_settings_get(uuid)', 'eq_settings_save(uuid, boolean, uuid[], boolean)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
