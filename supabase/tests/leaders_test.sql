-- Leadership accounts by in-game name. Uses the community and users of rules_test.sql (owner ...01, leader ...02, VAL leader ...03, nobody ...04).
update public.communities set server_number = 999 where id = '10000000-0000-0000-0000-000000000001';
insert into auth.users (id, email, encrypted_password) values
 ('00000000-0000-0000-0000-0000000000c1', public.hub_login_email('Dragon Bob', 999), 'x'),
 ('00000000-0000-0000-0000-0000000000c2', public.hub_login_email('龍王', 999), 'x'),
 ('00000000-0000-0000-0000-0000000000c3', public.hub_login_email('Shared Sue', 999), 'x');
do $$ declare r jsonb; cid uuid := '10000000-0000-0000-0000-000000000001'; val uuid := '20000000-0000-0000-0000-000000000001'; mid uuid; n int; l jsonb; begin
  perform t.ok('plain name -> readable address', public.hub_login_email('Dragon  Bob', 999) = 'dragonbob.s999@players.kingshot-hub.app');
  perform t.ok('same name written differently = same address', public.hub_login_email('dragon_bob', 999) = public.hub_login_email('DRAGON BOB', 999));
  perform t.ok('same name on another server = another address', public.hub_login_email('Dragon Bob', 657) <> public.hub_login_email('Dragon Bob', 999));
  perform t.ok('Chinese name -> hex address', public.hub_login_email('龍王', 999) like 'u\_%.s999@players.kingshot-hub.app');
  perform t.ok('address is ascii', public.hub_login_email('龍王', 999) ~ '^[a-z0-9_@.\-]+$');
  perform t.act(null, 'anon'); perform t.ok('anon may ask the domain', public.hub_user_domain() <> ''); perform t.fails('anon cannot add leaders', format('select public.leader_add(%L, ''Dragon Bob'', null)', cid), 'permission denied'); reset role;
  perform t.act('00000000-0000-0000-0000-000000000002', 'authenticated');
  perform t.fails('leader (not owner) cannot add', format('select public.leader_add(%L, ''Dragon Bob'', null)', cid), 'not_allowed');
  perform t.fails('leader (not owner) cannot create accounts', format('select public.leader_add(%L, ''Fresh Fred'', null, ''leader'', ''Temp-Pass-123'')', cid), 'not_allowed');
  perform t.fails('leader (not owner) cannot list', format('select public.leader_list(%L)', cid), 'not_allowed'); reset role;

  perform t.act('00000000-0000-0000-0000-000000000001', 'authenticated');
  r := public.leader_add(cid, 'Dragon Bob', val, 'leader'); perform t.ok('owner adds a leader limited to VAL', (r ->> 'ok')::boolean, r::text); mid := (r ->> 'membership_id')::uuid;
  perform t.ok('missing account is reported', (public.leader_add(cid, 'Nobody Here', null) ->> 'error') = 'no_user');
  perform t.ok('bad name refused', (public.leader_add(cid, 'x', null) ->> 'error') = 'bad_name');
  perform t.ok('bad role refused', (public.leader_add(cid, 'Dragon Bob', null, 'god') ->> 'error') = 'bad_role');
  perform t.ok('alliance of another server refused', (public.leader_add(cid, 'Dragon Bob', gen_random_uuid()) ->> 'error') = 'bad_alliance');
  r := public.leader_add(cid, '龍王', null, 'leader'); perform t.ok('owner adds a leader with a Chinese name', (r ->> 'ok')::boolean, r::text);
  r := public.leader_add(cid, 'Fresh Fred', val, 'leader', 'short'); perform t.ok('short password refused when creating', (r ->> 'error') = 'bad_password');
  r := public.leader_add(cid, 'Fresh Fred', val, 'leader', 'Temp-Pass-123'); perform t.ok('account is created with a password', (r ->> 'ok')::boolean and (r ->> 'created')::boolean, r::text);
  r := public.leader_add(cid, 'Dragon Bob', val, 'leader', 'Other-Pass-999'); perform t.ok('existing account: not created again', (r ->> 'ok')::boolean and not (r ->> 'created')::boolean, r::text);
  l := public.leader_list(cid);
  perform t.ok('list shows the names', l::text like '%Dragon Bob%' and l::text like '%龍王%' and jsonb_array_length(l) = 7, l::text);
  reset role;
  perform t.ok('new account row is complete', (select u.aud = 'authenticated' and u.role = 'authenticated' and u.email_confirmed_at is not null and u.confirmation_token = '' and u.recovery_token = ''
        and u.encrypted_password = extensions.crypt('Temp-Pass-123', u.encrypted_password) and u.raw_user_meta_data ->> 'must_change' = 'true' and u.email = public.hub_login_email('Fresh Fred', 999)
        and exists (select 1 from auth.identities i where i.user_id = u.id and i.provider = 'email' and i.provider_id = u.id::text and i.identity_data ->> 'email' = u.email) from auth.users u where u.email = public.hub_login_email('Fresh Fred', 999)));
  perform t.ok('existing account password untouched', (select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000000c1') = 'x');
  perform t.act('00000000-0000-0000-0000-0000000000c1', 'authenticated');
  perform t.ok('the new leader can manage VAL events', public.can_manage(cid, val) and not public.can_manage(cid, null)); reset role;

  perform t.act('00000000-0000-0000-0000-000000000001', 'authenticated');
  r := public.leader_set(mid, null, 'leader'); perform t.ok('access changed to all alliances', (r ->> 'ok')::boolean and (select alliance_id from public.memberships where id = mid) is null, r::text);
  r := public.leader_set(mid, null, 'owner'); perform t.ok('promoted to owner', (r ->> 'ok')::boolean);
  r := public.leader_set(mid, null, 'leader'); perform t.ok('and back to leader', (r ->> 'ok')::boolean);
  perform t.ok('the only owner cannot be demoted', (public.leader_set((select id from public.memberships where user_id = '00000000-0000-0000-0000-000000000001'), null, 'leader') ->> 'error') = 'last_owner');
  perform t.ok('the only owner cannot be removed', (public.leader_remove((select id from public.memberships where user_id = '00000000-0000-0000-0000-000000000001')) ->> 'error') = 'last_owner');

  -- password reset
  r := public.leader_reset_password(mid, 'Temp-Pass-123'); perform t.ok('owner resets the password of a name account', (r ->> 'ok')::boolean, r::text);
  reset role;
  perform t.ok('password stored as a hash', (select encrypted_password from auth.users where id = '00000000-0000-0000-0000-0000000000c1') like '$2%');
  perform t.ok('password matches', (select encrypted_password = extensions.crypt('Temp-Pass-123', encrypted_password) from auth.users where id = '00000000-0000-0000-0000-0000000000c1'));
  perform t.ok('must-change flag set', (select raw_user_meta_data ->> 'must_change' from auth.users where id = '00000000-0000-0000-0000-0000000000c1') = 'true');
  perform t.act('00000000-0000-0000-0000-000000000001', 'authenticated');
  perform t.ok('short password refused', (public.leader_reset_password(mid, 'short') ->> 'error') = 'bad_password');
  perform t.ok('email accounts cannot be reset', (public.leader_reset_password((select id from public.memberships where user_id = '00000000-0000-0000-0000-000000000002'), 'Temp-Pass-123') ->> 'error') = 'not_by_name');
  perform t.ok('own password is not reset here', (public.leader_reset_password((select id from public.memberships where user_id = '00000000-0000-0000-0000-000000000001'), 'Temp-Pass-123') ->> 'error') = 'self');
  r := public.leader_remove(mid); perform t.ok('leader removed', (r ->> 'ok')::boolean and not exists (select 1 from public.memberships where id = mid));
  reset role;
  perform t.act('00000000-0000-0000-0000-0000000000c1', 'authenticated'); perform t.ok('removed leader has no access', not public.can_manage(cid, null)); reset role;

  -- an account that leads two servers cannot be reset by one owner
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  r := public.create_server(6161, 'Server 6161', array['AAA'], null); reset role;
  insert into public.memberships (user_id, community_id, role) values ('00000000-0000-0000-0000-0000000000c3', cid, 'leader'), ('00000000-0000-0000-0000-0000000000c3', (r ->> 'community_id')::uuid, 'leader');
  insert into public.hub_users (user_id, username, username_key) values ('00000000-0000-0000-0000-0000000000c3', 'Shared Sue', 'sharedsue');
  perform t.act('00000000-0000-0000-0000-000000000001', 'authenticated');
  perform t.ok('account on two servers cannot be reset by one owner', (public.leader_reset_password((select id from public.memberships where user_id = '00000000-0000-0000-0000-0000000000c3' and community_id = cid), 'Temp-Pass-123') ->> 'error') = 'other_server');
  perform t.fails('owner cannot touch another server', format('select public.leader_remove(%L)', (select id from public.memberships where user_id = '00000000-0000-0000-0000-0000000000c3' and community_id = (r ->> 'community_id')::uuid)), 'not_allowed');
  perform t.fails('owner cannot list another server', format('select public.leader_list(%L)', r ->> 'community_id'), 'not_allowed');
  perform t.fails('table hub_users is not readable', 'select * from public.hub_users', 'permission denied');
  reset role;
end $$;
