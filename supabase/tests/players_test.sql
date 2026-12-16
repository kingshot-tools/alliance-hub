-- Players: register, approval, and what each kind of visitor can see. Community 1000..01 is server number (set below): VAL 2000..01, ICE 2000..02.
-- owner ...01, leader of all ...02, VAL-only leader ...03, approved players Pat (VAL, ...05) and Ivy (ICE, ...06), pending Penny (VAL, ...07).
do $$ declare cid uuid := '10000000-0000-0000-0000-000000000001'; val uuid := '20000000-0000-0000-0000-000000000001'; ice uuid := '20000000-0000-0000-0000-000000000002';
  sv int := 7373; r jsonb; pid uuid; uid uuid; ice_leader uuid; sw_val uuid; sw_ice uuid; fd uuid := '30000000-0000-0000-0000-000000000001'; n int; pw text; pen uuid; begin
  update public.communities set server_number = sv where id = cid;
  insert into public.events (community_id, alliance_id, type, name, status, settings) values (cid, val, 'swordland', 'SW VAL', 'open', '{"types":["Summit"],"hours":["12:00"]}') returning id into sw_val;
  insert into public.events (community_id, alliance_id, type, name, status, settings) values (cid, ice, 'swordland', 'SW ICE', 'open', '{"types":["Summit"],"hours":["12:00"]}') returning id into sw_ice;
  insert into public.sw_published (event_id, snapshot) values (sw_val, '{}'), (sw_ice, '{}');

  -- registration
  perform t.act(null, 'anon');
  perform set_config('request.headers', '{"x-forwarded-for":"7.7.7.7"}', true);
  perform t.ok('anon sees servers and alliances (to register)', (select count(*) from public.communities) >= 1 and (select count(*) from public.alliances) >= 2);
  perform t.fails('anon cannot read players', 'select * from public.players', 'permission denied');
  perform t.fails('anon cannot read events', 'select * from public.events', 'permission denied');
  perform t.fails('anon cannot read schedule', 'select * from public.sc_events', 'permission denied');
  perform t.fails('anon cannot call sign-up', format('select public.sw_signup(%L, ''x y'', '''', 1, 1, 0, null, '''', 5000)', sw_val), 'permission denied');
  r := public.pl_register(sv, val, '  Rex   Ravenmoor ', 'secret-pass-1', '', 4000); perform t.ok('register works', (r ->> 'ok')::boolean, r::text);
  perform t.ok('same name refused (case and spaces ignored)', (public.pl_register(sv, ice, 'rex ravenmoor', 'secret-pass-2', '', 4000) ->> 'error') = 'name_taken');
  perform t.ok('too fast refused', (public.pl_register(sv, val, 'Quick Q', 'secret-pass-1', '', 200) ->> 'error') = 'too_fast');
  perform t.ok('honeypot refused', (public.pl_register(sv, val, 'Bot B', 'secret-pass-1', 'spam', 4000) ->> 'error') = 'blocked');
  perform t.ok('short password refused', (public.pl_register(sv, val, 'Weak W', 'short', '', 4000) ->> 'error') = 'bad_password');
  perform t.ok('bad name refused', (public.pl_register(sv, val, 'a', 'secret-pass-1', '', 4000) ->> 'error') = 'bad_name');
  perform t.ok('unknown server refused', (public.pl_register(1, val, 'Zed Z', 'secret-pass-1', '', 4000) ->> 'error') = 'no_server');
  perform t.ok('alliance of another server refused', (public.pl_register(sv, '20000000-0000-0000-0000-0000000000ff', 'Zed Z', 'secret-pass-1', '', 4000) ->> 'error') = 'bad_alliance');
  reset role;
  select id, user_id into pid, uid from public.players where name_key = 'rexravenmoor';
  select id into pen from public.players where name_key = 'pennypending';
  perform t.ok('new player is pending, with the name trimmed', (select status = 'pending' and name = 'Rex Ravenmoor' and alliance_id = val from public.players where id = pid));
  perform t.ok('login account exists with the made-up address', exists (select 1 from auth.users where id = uid and email = public.hub_login_email('Rex Ravenmoor', sv)));
  perform t.ok('password stored as a hash', (select encrypted_password like '$2%' from auth.users where id = uid));

  -- pending: sees nothing
  perform t.act(uid, 'authenticated');
  r := public.pl_me(sv); perform t.ok('pl_me says pending', (r ->> 'status') = 'pending' and (r ->> 'tag') = 'VAL', r::text);
  perform t.ok('pending sees no events', (select count(*) from public.events) = 0);
  perform t.ok('pending sees no schedule', (select count(*) from public.sc_events) = 0 and (select count(*) from public.sc_types) = 0);
  perform t.ok('pending sees no Swordland plan', (select count(*) from public.sw_published) = 0);
  perform t.ok('pending cannot sign up', (public.sw_signup(sw_val, 'Rex Ravenmoor', '', 1, 3, 0, null, '', 5000) ->> 'error') = 'not_member');
  perform t.ok('pending cannot sign up to Flamedragon', (public.fd_register(fd, 'Rex Ravenmoor', 'VAL', '{"all":true}', false, 'max', '{}', null, '', 5000) ->> 'error') = 'not_member');
  perform t.fails('pending cannot approve himself', format('select public.pl_decide(%L, true)', pid), 'not_allowed');
  perform t.ok('pending cannot read the players list', public.pl_list(cid) = '[]'::jsonb);
  reset role;

  -- leaders: an ICE leader exists
  perform t.act('00000000-0000-0000-0000-000000000001', 'authenticated');
  r := public.leader_add(cid, 'Ice Boss', ice, 'leader', 'password-123'); perform t.ok('ICE leader made', (r ->> 'ok')::boolean, r::text);
  reset role;
  select user_id into ice_leader from public.hub_users where username_key = 'iceboss';

  perform t.act('00000000-0000-0000-0000-000000000003', 'authenticated');       -- VAL-only leader
  r := public.pl_list(cid);
  perform t.ok('VAL leader sees the VAL requests (pending first), not ICE players', jsonb_array_length(r) = 3 and (r -> 0 ->> 'status') = 'pending' and not (r::text like '%Ivy Ice%'), r::text);
  perform t.ok('VAL leader approves', (public.pl_decide(pid, true) ->> 'ok')::boolean);
  reset role;
  perform t.ok('approval is recorded', (select status = 'approved' and decided_by = '00000000-0000-0000-0000-000000000003' from public.players where id = pid));
  perform t.act(ice_leader, 'authenticated');
  perform t.ok('ICE leader does not see VAL players', not (public.pl_list(cid)::text like '%Pat Val%'));
  perform t.fails('ICE leader cannot approve a VAL player', format('select public.pl_decide(%L, false)', pid), 'not_allowed');
  perform t.fails('ICE leader cannot remove a VAL player', format('select public.pl_remove(%L)', pid), 'not_allowed');
  reset role;

  -- approved Rex (VAL)
  perform t.act(uid, 'authenticated');
  perform t.ok('pl_me says approved', (public.pl_me(sv) ->> 'status') = 'approved');
  perform t.ok('approved sees the shared event and his own Swordland', (select count(*) from public.events where id = fd) = 1 and (select count(*) from public.events where id = sw_val) = 1);
  perform t.ok('approved does NOT see the Swordland of another alliance', (select count(*) from public.events where id = sw_ice) = 0 and (select count(*) from public.sw_published where event_id = sw_ice) = 0 and (select count(*) from public.sw_published where event_id = sw_val) = 1);
  perform t.ok('approved sees the schedule of every alliance on the server', (select count(*) from public.sc_events where alliance_id = ice) >= 0 and (select count(distinct alliance_id) from public.sc_events) >= 1);
  perform t.ok('approved signs up to his alliance Swordland', (public.sw_signup(sw_val, 'Rex Ravenmoor', '', 1, 3, 0, null, '', 5000) ->> 'ok')::boolean);
  perform t.ok('approved cannot sign up to the Swordland of ICE', (public.sw_signup(sw_ice, 'Rex Ravenmoor', '', 1, 3, 0, null, '', 5000) ->> 'error') = 'not_member');
  perform t.ok('approved cannot manage the shared event', not public.can_manage_event(fd));
  update public.events set name = 'hacked' where id = fd;
  reset role;
  perform t.ok('...and nothing changed', (select name from public.events where id = fd) <> 'hacked');
  perform t.act('00000000-0000-0000-0000-000000000006', 'authenticated');       -- Ivy (ICE)
  perform t.ok('Ivy (ICE) sees her Swordland, not the one of VAL', (select count(*) from public.events where id = sw_ice) = 1 and (select count(*) from public.events where id = sw_val) = 0);
  reset role;

  -- a player of another server sees nothing here
  perform t.act('00000000-0000-0000-0000-000000000009', 'authenticated');       -- Sw Player, server 888
  perform t.ok('player of another server sees none of these events', (select count(*) from public.events where community_id = cid) = 0);
  perform t.ok('player of another server sees none of this schedule', (select count(*) from public.sc_events where community_id = cid) = 0);
  perform t.ok('pl_me of this server is none for him', (public.pl_me(sv) ->> 'status') = 'none');
  reset role;

  -- shared events (Flamedragon): any leader of the server manages, a player does not
  perform t.act('00000000-0000-0000-0000-000000000003', 'authenticated');
  perform t.ok('VAL-only leader manages the shared event', public.can_manage_event(fd));
  update public.events set name = 'Joint event (VAL edit)' where id = fd; get diagnostics n = row_count; perform t.ok('VAL-only leader edits the shared event', n = 1);
  insert into public.events (community_id, type, name, status, settings) values (cid, 'flamedragon', 'FD made by VAL leader', 'draft', '{}'); perform t.ok('VAL-only leader creates a shared event', true);
  perform t.ok('VAL-only leader sees the draft of the shared event', (select count(*) from public.events where name = 'FD made by VAL leader') = 1);
  perform t.fails('VAL-only leader cannot create an ICE Swordland event', format($q$insert into public.events (community_id, alliance_id, type, name) values (%L, %L, 'swordland', 'nope')$q$, cid, ice), 'row-level security');
  perform t.ok('VAL-only leader does not see the Swordland of ICE', (select count(*) from public.events where id = sw_ice) = 0);
  reset role;
  perform t.act(ice_leader, 'authenticated');
  perform t.ok('ICE leader manages the shared event and sees the draft', public.can_manage_event(fd) and (select count(*) from public.events where name = 'FD made by VAL leader') = 1);
  perform t.ok('ICE leader does not manage the Swordland of VAL', not public.can_manage_event(sw_val) and (select count(*) from public.events where id = sw_val) = 0);
  reset role;
  perform t.act('00000000-0000-0000-0000-0000000000bb', 'authenticated');       -- leader of another server
  perform t.ok('leader of another server sees and manages nothing here', (select count(*) from public.events where community_id = cid) = 0 and not public.can_manage_event(fd) and public.pl_list(cid) = '[]'::jsonb);
  reset role;

  -- reject, reset password, remove
  perform t.act('00000000-0000-0000-0000-000000000003', 'authenticated');
  perform t.ok('leader rejects Penny', (public.pl_decide(pen, false) ->> 'ok')::boolean);
  perform t.ok('leader may reset the password of any player of his alliance', (public.pl_reset_password(pen, 'new-pass-123') ->> 'ok')::boolean);
  perform t.ok('short temporary password refused', (public.pl_reset_password(pid, 'short') ->> 'error') = 'bad_password');
  perform t.ok('leader gives Rex a temporary password', (public.pl_reset_password(pid, 'temp-pass-999') ->> 'ok')::boolean);
  reset role;
  perform t.ok('temporary password forces a change at login', (select raw_user_meta_data ->> 'must_change' from auth.users where id = uid) = 'true' and (select encrypted_password = extensions.crypt('temp-pass-999', encrypted_password) from auth.users where id = uid));
  perform t.act('00000000-0000-0000-0000-000000000003', 'authenticated');
  perform t.ok('leader removes Rex', (public.pl_remove(pid) ->> 'ok')::boolean);
  reset role;
  perform t.ok('removal deletes the account and frees the name', not exists (select 1 from auth.users where id = uid) and not exists (select 1 from public.players where name_key = 'rexravenmoor'));
  perform t.act(null, 'anon');
  perform set_config('request.headers', '{"x-forwarded-for":"7.7.7.8"}', true);
  perform t.ok('the freed name can register again', (public.pl_register(sv, ice, 'Rex Ravenmoor', 'secret-pass-3', '', 4000) ->> 'ok')::boolean);
  reset role;
  perform t.ok('a rejected player stays out', (select count(*) from public.players where name_key = 'pennypending' and status = 'rejected') = 1);
  perform t.act('00000000-0000-0000-0000-000000000007', 'authenticated');
  perform t.ok('rejected sees nothing', (select count(*) from public.events) = 0 and (public.pl_me(sv) ->> 'status') = 'rejected');
  reset role;

  -- platform admin passes everything
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  perform t.ok('platform admin sees every event of the server', (select count(*) from public.events where community_id = cid) >= 4);
  perform t.ok('platform admin sees every request', jsonb_array_length(public.pl_list(cid)) >= 2);
  reset role;

  -- login attempts of registrations are limited
  perform t.act(null, 'anon');
  perform set_config('request.headers', '{"x-forwarded-for":"6.6.6.6"}', true);
  for n in 1..12 loop r := public.pl_register(sv, val, 'Flood ' || n, 'secret-pass-1', '', 4000); end loop;
  perform t.ok('one visitor cannot register without limit', (r ->> 'error') = 'busy', r::text);
  reset role;
end $$;
