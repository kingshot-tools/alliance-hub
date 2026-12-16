-- DEV ONLY. Creates 60 approved test players "VALtest01" .. "VALtest60" in alliance VAL on server 999.
-- Password of all of them: TestPlayer99   (they are not leaders; log in on the site with the name + this password)
-- Safe to run again: names that already exist are skipped.
-- To delete them all later, run the second block at the bottom of this file.
do $$
declare cid uuid; aid uuid; i int; nm text; em text; uid uuid; made int := 0;
begin
  select id into cid from public.communities where server_number = 999;
  if cid is null then raise exception 'Server 999 does not exist on this project'; end if;
  select id into aid from public.alliances where community_id = cid and upper(tag) = 'VAL';
  if aid is null then raise exception 'Alliance VAL does not exist on server 999'; end if;
  for i in 1..60 loop
    nm := 'VALtest' || lpad(i::text, 2, '0');
    em := public.hub_login_email(nm, 999);
    if exists (select 1 from auth.users where lower(email) = em)
       or exists (select 1 from public.players where community_id = cid and name_key = public.fd_name_key(nm)) then continue; end if;
    uid := gen_random_uuid();
    insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                            confirmation_token, recovery_token, email_change, email_change_token_new)
    values ('00000000-0000-0000-0000-000000000000', uid, 'authenticated', 'authenticated', em, extensions.crypt('TestPlayer99', extensions.gen_salt('bf')), now(),
            '{"provider":"email","providers":["email"]}'::jsonb, jsonb_build_object('name', nm, 'must_change', false), now(), now(), '', '', '', '');
    insert into auth.identities (id, user_id, identity_data, provider, provider_id, last_sign_in_at, created_at, updated_at)
    values (gen_random_uuid(), uid, jsonb_build_object('sub', uid::text, 'email', em, 'email_verified', true, 'phone_verified', false), 'email', uid::text, now(), now(), now());
    insert into public.hub_users (user_id, username, username_key, server_number, created_in) values (uid, nm, public.fd_name_key(nm), 999, cid);
    insert into public.players (user_id, community_id, alliance_id, name, name_key, status, decided_at) values (uid, cid, aid, nm, public.fd_name_key(nm), 'approved', now());
    made := made + 1;
  end loop;
  raise notice 'Created % test players', made;
end $$;

-- ===== DELETE ALL TEST PLAYERS (run only when you want them gone) =====
-- delete from auth.users where id in (select user_id from public.players where community_id = (select id from public.communities where server_number = 999) and name like 'VALtest%');
