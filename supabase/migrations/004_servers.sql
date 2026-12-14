-- 004_servers.sql : game servers + platform admin (you).
-- A game server (for example 569, 657) is one community. Everything is stored per community, so servers never see each other.
-- Only a platform admin can create a server. Every new server automatically gets one draft event of every type in event_types.

alter table public.communities add column server_number int unique check (server_number between 1 and 99999);

create table public.platform_admins (
  user_id uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.platform_admins enable row level security;     -- no policies: nobody can read it directly
revoke all on public.platform_admins from anon, authenticated;

create or replace function public.is_platform_admin() returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.platform_admins p where p.user_id = (select auth.uid()));
$$;

-- a platform admin may manage every server
create or replace function public.is_owner(p_community uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin() or exists (select 1 from public.memberships m
                 where m.user_id = (select auth.uid()) and m.community_id = p_community and m.role = 'owner');
$$;
create or replace function public.can_manage(p_community uuid, p_alliance uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin() or exists (select 1 from public.memberships m
                 where m.user_id = (select auth.uid()) and m.community_id = p_community
                   and (m.role = 'owner' or m.alliance_id is null or (p_alliance is not null and m.alliance_id = p_alliance)));
$$;

-- the kinds of event every server starts with. Add a row here when a new module (Swordland, KvK ...) is built.
create table public.event_types (
  type text primary key,
  default_name text not null
);
alter table public.event_types enable row level security;
create policy event_types_read on public.event_types for select to anon, authenticated using (true);
insert into public.event_types values ('flamedragon', 'Flamedragon');

create or replace function public.is_admin_me() returns boolean language sql stable security definer set search_path = '' as $$
  select public.is_platform_admin();
$$;

-- create_server(657, 'Server 657', array['VAL','ICE'], 'me@mail.com')
-- returns {ok:true, community_id, slug} or {ok:false, error: not_admin | bad_number | bad_name | bad_alliances | server_exists | no_user}
create or replace function public.create_server(p_number int, p_name text, p_alliances text[], p_owner_email text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid; uid uuid; a text; tags text[] := '{}';
begin
  if not public.is_platform_admin() then return jsonb_build_object('ok', false, 'error', 'not_admin'); end if;
  if p_number is null or p_number < 1 or p_number > 99999 then return jsonb_build_object('ok', false, 'error', 'bad_number'); end if;
  p_name := btrim(coalesce(p_name, ''));
  if char_length(p_name) < 2 or char_length(p_name) > 60 then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  foreach a in array coalesce(p_alliances, '{}') loop
    a := upper(btrim(a));
    if a = '' then continue; end if;
    if char_length(a) < 2 or char_length(a) > 8 or a = any(tags) then return jsonb_build_object('ok', false, 'error', 'bad_alliances'); end if;
    tags := tags || a;
  end loop;
  if coalesce(array_length(tags, 1), 0) < 1 or array_length(tags, 1) > 12 then return jsonb_build_object('ok', false, 'error', 'bad_alliances'); end if;
  if exists (select 1 from public.communities where server_number = p_number) then return jsonb_build_object('ok', false, 'error', 'server_exists'); end if;
  if nullif(btrim(coalesce(p_owner_email, '')), '') is not null then
    select id into uid from auth.users where lower(email) = lower(btrim(p_owner_email));
    if uid is null then return jsonb_build_object('ok', false, 'error', 'no_user'); end if;
  end if;

  insert into public.communities (slug, name, server_number) values ('s' || p_number, p_name, p_number) returning id into cid;
  foreach a in array tags loop insert into public.alliances (community_id, tag) values (cid, a); end loop;
  insert into public.events (community_id, type, name, status) select cid, et.type, et.default_name, 'draft' from public.event_types et;
  if uid is not null then insert into public.memberships (user_id, community_id, role) values (uid, cid, 'owner'); end if;
  insert into public.audit_log (community_id, action, detail) values (cid, 'create_server', jsonb_build_object('number', p_number));
  return jsonb_build_object('ok', true, 'community_id', cid, 'slug', 's' || p_number);
end $$;

revoke execute on function public.create_server(int, text, text[], text) from public, anon;
grant execute on function public.create_server(int, text, text[], text) to authenticated;
grant execute on function public.is_admin_me() to authenticated;
