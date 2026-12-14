-- 006_grants.sql : table privileges. Row level security (the policies) decides WHICH rows; these grants decide whether a role may touch the table at all.
-- Supabase projects do not hand out table privileges automatically any more, so we state exactly what the public site (anon) and logged-in leadership (authenticated) may do.

grant usage on schema public to anon, authenticated;

-- the public site (not logged in): only what players need to see
grant select on public.communities, public.alliances, public.events, public.event_types, public.fd_published, public.fd_notes to anon;

-- leadership (logged in). The policies still limit them to their own server.
grant select on public.communities, public.alliances, public.events, public.event_types, public.memberships, public.audit_log,
                public.fd_rallies, public.fd_assignments, public.fd_notes, public.fd_published to authenticated;
grant update on public.communities to authenticated;
grant insert, update, delete on public.alliances, public.memberships, public.events to authenticated;
grant insert on public.audit_log to authenticated;
grant insert, update, delete on public.fd_rallies, public.fd_assignments, public.fd_notes to authenticated;
-- registrations: every column EXCEPT edit_token_hash (the secret check of the player's edit key)
grant select (id, event_id, player_name, name_key, alliance_id, avail_all, hours, teleport, objective, troops, created_at, updated_at) on public.fd_registrations to authenticated;
grant delete on public.fd_registrations to authenticated;
grant usage on all sequences in schema public to authenticated;

-- functions used inside the row level security policies and triggers
grant execute on function public.is_owner(uuid), public.can_manage(uuid, uuid), public.is_platform_admin() to anon, authenticated;
grant execute on function public.fd_ineligible(uuid, int) to authenticated;

-- fd_ineligible read the whole registration row (select *), which needs the secret column too. Read only the columns it needs.
create or replace function public.fd_ineligible(p_reg uuid, p_hour int) returns text
language plpgsql stable set search_path = '' as $$
declare r_event uuid; r_obj text; r_tele boolean; r_all boolean; r_hours smallint[]; part_needs_first boolean;
begin
  select event_id, objective, teleport, avail_all, hours into r_event, r_obj, r_tele, r_all, r_hours from public.fd_registrations where id = p_reg;
  if not found then return 'x'; end if;
  if exists (select 1 from public.fd_rallies f where f.leader_id = p_reg) then return 'l'; end if;
  if r_obj = 'min' then return 'm'; end if;
  if not (r_tele or r_all) then return 'n'; end if;
  if not (r_all or p_hour = any (r_hours)) then return 'a'; end if;
  select coalesce((e.settings ->> 'partial_needs_first_hour')::boolean, true) into part_needs_first from public.events e where e.id = r_event;
  if part_needs_first and not r_all and cardinality(r_hours) < 6 and not (1 = any (r_hours)) then return 'f'; end if;
  return '';
end $$;
grant execute on function public.fd_ineligible(uuid, int) to authenticated;

notify pgrst, 'reload schema';
