-- 009_leaders.sql : leadership accounts by IN-GAME NAME (nobody has to share an email).
-- A leader logs in with the in-game name AND the server number (the same name can exist on two servers). Behind the scenes the account has a made-up address:
-- <name>.s<server>@<hub_user_domain()>. No mail is ever sent to it.
-- The owner of a server creates the account from the site (leader_add below makes the login account itself: the sign-up service would refuse a made-up address),
-- gives a temporary password, and the person must choose their own at the first login.
-- Nothing here needs a secret key. Passwords are stored only as bcrypt hashes. Public sign-ups can stay switched OFF in Supabase.
create extension if not exists pgcrypto with schema extensions;

-- the made-up domain. To change it, replace the text below (and only before the first account is made).
create or replace function public.hub_user_domain() returns text language sql immutable set search_path = '' as $$ select 'players.kingshot-hub.app'::text $$;

-- name + server -> login address. Plain a-z0-9 names stay readable; names with other characters (Thai, Chinese, accents...) become u_<hex>.
drop function if exists public.hub_login_email(text);
create or replace function public.hub_login_email(p_name text, p_server int) returns text language plpgsql immutable set search_path = '' as $$
declare k text := public.fd_name_key(coalesce(p_name, '')); sv text := '.s' || coalesce(p_server, 0)::text;
begin
  if k = '' then return null; end if;
  if k ~ '^[a-z0-9]{1,40}$' then return k || sv || '@' || public.hub_user_domain(); end if;
  return 'u_' || encode(convert_to(k, 'utf8'), 'hex') || sv || '@' || public.hub_user_domain();
end $$;

-- who the in-game-name accounts are (nobody can read this table directly)
drop table if exists public.hub_users cascade;          -- (only holds the names of test accounts; safe to run again)
create table public.hub_users (
  user_id      uuid primary key references auth.users(id) on delete cascade,
  username     text not null check (char_length(username) between 2 and 30),
  username_key text not null,
  server_number int,
  created_in   uuid references public.communities(id) on delete set null,
  created_at   timestamptz not null default now()
);
alter table public.hub_users enable row level security;
revoke all on public.hub_users from anon, authenticated;

-- list of the people with access to one server (owner only)
create or replace function public.leader_list(p_community uuid) returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_owner(p_community) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', m.id, 'name', coalesce(h.username, u.email), 'by_name', h.user_id is not null, 'role', m.role,
                    'alliance_id', m.alliance_id, 'me', m.user_id = (select auth.uid()), 'created_at', m.created_at) order by m.role, coalesce(h.username, u.email))
                   from public.memberships m join auth.users u on u.id = m.user_id left join public.hub_users h on h.user_id = m.user_id
                   where m.community_id = p_community), '[]'::jsonb);
end $$;

-- give an existing login account access to this server. The account must exist already (the site makes it first, with the sign-up service).
drop function if exists public.leader_add(uuid, text, uuid, text);
-- Gives access to a name account. If the account does not exist and a temporary password is given, the account is created here (created = true).
create or replace function public.leader_add(p_community uuid, p_name text, p_alliance uuid, p_role text default 'leader', p_password text default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare nm text := btrim(regexp_replace(coalesce(p_name, ''), '\s+', ' ', 'g')); uid uuid; mid uuid; em text; made boolean := false;
begin
  if not public.is_owner(p_community) then raise exception 'not_allowed' using errcode = '42501'; end if;
  em := public.hub_login_email(p_name, (select server_number from public.communities where id = p_community));
  if em is null or char_length(nm) < 2 or char_length(nm) > 30 or nm ~ '[[:cntrl:]]' then return jsonb_build_object('ok', false, 'error', 'bad_name'); end if;
  if p_role not in ('leader', 'owner') then return jsonb_build_object('ok', false, 'error', 'bad_role'); end if;
  if p_alliance is not null and not exists (select 1 from public.alliances where id = p_alliance and community_id = p_community) then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;
  if p_role = 'owner' then p_alliance := null; end if;
  select id into uid from auth.users where lower(email) = em;
  if uid is null then
    if p_password is null then return jsonb_build_object('ok', false, 'error', 'no_user'); end if;
    if char_length(p_password) < 8 or char_length(p_password) > 72 then return jsonb_build_object('ok', false, 'error', 'bad_password'); end if;
    uid := gen_random_uuid(); made := true;
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change, email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em, extensions.crypt(p_password, extensions.gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('name', nm, 'must_change', true), now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true, 'phone_verified', false), 'email', uid::text, now(), now(), now());
  end if;
  insert into public.hub_users (user_id, username, username_key, server_number, created_in) values (uid, nm, public.fd_name_key(nm), (select server_number from public.communities where id = p_community), p_community) on conflict (user_id) do nothing;
  insert into public.memberships (user_id, community_id, alliance_id, role) values (uid, p_community, p_alliance, p_role)
    on conflict (user_id, community_id, alliance_id) do update set role = excluded.role returning id into mid;
  insert into public.audit_log (community_id, action, detail) values (p_community, 'leader_add', jsonb_build_object('name', nm, 'role', p_role));
  return jsonb_build_object('ok', true, 'membership_id', mid, 'created', made);
end $$;

-- change the access or role of somebody
create or replace function public.leader_set(p_membership uuid, p_alliance uuid, p_role text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  select * into m from public.memberships where id = p_membership;
  if not found or not public.is_owner(m.community_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_role not in ('leader', 'owner') then return jsonb_build_object('ok', false, 'error', 'bad_role'); end if;
  if p_alliance is not null and not exists (select 1 from public.alliances where id = p_alliance and community_id = m.community_id) then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;
  if p_role = 'owner' then p_alliance := null; end if;
  if m.role = 'owner' and p_role <> 'owner' and (select count(*) from public.memberships where community_id = m.community_id and role = 'owner') < 2 and not public.is_platform_admin() then
    return jsonb_build_object('ok', false, 'error', 'last_owner');
  end if;
  if exists (select 1 from public.memberships where community_id = m.community_id and user_id = m.user_id and alliance_id is not distinct from p_alliance and id <> m.id) then
    return jsonb_build_object('ok', false, 'error', 'duplicate');
  end if;
  update public.memberships set alliance_id = p_alliance, role = p_role where id = m.id;
  insert into public.audit_log (community_id, action, detail) values (m.community_id, 'leader_set', jsonb_build_object('membership', m.id, 'role', p_role));
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.leader_remove(p_membership uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  select * into m from public.memberships where id = p_membership;
  if not found or not public.is_owner(m.community_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if m.role = 'owner' and (select count(*) from public.memberships where community_id = m.community_id and role = 'owner') < 2 and not public.is_platform_admin() then
    return jsonb_build_object('ok', false, 'error', 'last_owner');
  end if;
  delete from public.memberships where id = m.id;
  insert into public.audit_log (community_id, action, detail) values (m.community_id, 'leader_remove', jsonb_build_object('membership', m.id));
  return jsonb_build_object('ok', true);
end $$;

-- a new temporary password for somebody who forgot theirs. Only for in-game-name accounts that belong to this server alone
-- (an account that also leads another server could be taken over otherwise). The person must choose a new password at the next login.
create or replace function public.leader_reset_password(p_membership uuid, p_password text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.memberships;
begin
  select * into m from public.memberships where id = p_membership;
  if not found or not public.is_owner(m.community_id) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if m.user_id = (select auth.uid()) then return jsonb_build_object('ok', false, 'error', 'self'); end if;
  if char_length(coalesce(p_password, '')) < 8 or char_length(p_password) > 72 then return jsonb_build_object('ok', false, 'error', 'bad_password'); end if;
  if not exists (select 1 from public.hub_users where user_id = m.user_id) then return jsonb_build_object('ok', false, 'error', 'not_by_name'); end if;
  if exists (select 1 from public.memberships where user_id = m.user_id and community_id <> m.community_id) then return jsonb_build_object('ok', false, 'error', 'other_server'); end if;
  update auth.users set encrypted_password = extensions.crypt(p_password, extensions.gen_salt('bf')),
         raw_user_meta_data = coalesce(raw_user_meta_data, '{}'::jsonb) || '{"must_change": true}'::jsonb where id = m.user_id;
  begin delete from auth.sessions where user_id = m.user_id; exception when undefined_table then null; end;     -- logs the old sessions out
  insert into public.audit_log (community_id, action, detail) values (m.community_id, 'leader_reset', jsonb_build_object('membership', m.id));
  return jsonb_build_object('ok', true);
end $$;

revoke all on function public.leader_list(uuid), public.leader_add(uuid, text, uuid, text, text), public.leader_set(uuid, uuid, text), public.leader_remove(uuid), public.leader_reset_password(uuid, text) from public, anon;
grant execute on function public.leader_list(uuid), public.leader_add(uuid, text, uuid, text, text), public.leader_set(uuid, uuid, text), public.leader_remove(uuid), public.leader_reset_password(uuid, text) to authenticated;
grant execute on function public.hub_user_domain(), public.hub_login_email(text, int) to anon, authenticated;

notify pgrst, 'reload schema';
