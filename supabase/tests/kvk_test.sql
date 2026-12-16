-- KvK tests. Runs after players_test.sql.
do $$ declare cid uuid; val uuid; ice uuid; ev uuid; r jsonb; n int; tr jsonb := '{"infantry":{"tg":8,"tier":11},"cavalry":{"tg":8,"tier":11},"archer":{"tg":8,"tier":10}}'; begin
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  r := public.create_server(5151, 'Server 5151', array['VAL','ICE'], null); cid := (r ->> 'community_id')::uuid;
  perform t.ok('new server has no automatic KvK event', not exists (select 1 from public.events where community_id = cid and type = 'kvk'));
  select id into val from public.alliances where community_id = cid and tag = 'VAL';
  select id into ice from public.alliances where community_id = cid and tag = 'ICE';
  insert into public.events (community_id, alliance_id, type, name, status, opens_at, closes_at) values (cid, null, 'kvk', 'KvK 1', 'open', now() - interval '1 day', now() + interval '1 day') returning id into ev;
  perform t.ok('admin creates a shared KvK event', ev is not null);
  reset role;
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000d1','kv1@x'), ('00000000-0000-0000-0000-0000000000d2','kv2@x'), ('00000000-0000-0000-0000-0000000000d3','kv3@x'), ('00000000-0000-0000-0000-0000000000d4','kvleader@x'), ('00000000-0000-0000-0000-0000000000d5','kvpend@x');
  insert into public.players (user_id, community_id, alliance_id, name, name_key, status) values
    ('00000000-0000-0000-0000-0000000000d1', cid, val, 'Kay One', 'kayone', 'approved'),
    ('00000000-0000-0000-0000-0000000000d2', cid, ice, 'Kay Two', 'kaytwo', 'approved'),
    ('00000000-0000-0000-0000-0000000000d5', cid, val, 'Kay Pending', 'kaypending', 'pending');
  insert into public.memberships (user_id, community_id, alliance_id, role) values ('00000000-0000-0000-0000-0000000000d4', cid, ice, 'leader');

  -- players
  perform t.act('00000000-0000-0000-0000-0000000000d1', 'authenticated');
  perform t.ok('approved player sees the KvK event', (select count(*) from public.events where id = ev) = 1);
  perform t.ok('too fast refused', (public.kv_register(ev, 'Kay One', '', tr, '{}', 0, '', 100) ->> 'error') = 'too_fast');
  perform t.ok('bad availability refused', (public.kv_register(ev, 'Kay One', '', tr, '{}', 9, '', 3000) ->> 'error') = 'bad_avail');
  perform t.ok('bad name refused', (public.kv_register(ev, '=x', '', tr, '{}', 0, '', 3000) ->> 'error') = 'bad_name');
  perform t.ok('bad troops refused', (public.kv_register(ev, 'Kay One', '', '{"infantry":{"tg":9,"tier":1}}', '{}', 0, '', 3000) ->> 'error') = 'bad_troops');
  perform t.ok('upgrade that is not better refused', (public.kv_register(ev, 'Kay One', '', tr, '{"infantry":{"tg":8,"tier":11}}', 0, '', 3000) ->> 'error') = 'bad_upgrade');
  perform t.ok('upgrade of an unknown type refused', (public.kv_register(ev, 'Kay One', '', tr, '{"mage":{"tg":8,"tier":11}}', 0, '', 3000) ->> 'error') = 'bad_upgrade');
  perform t.ok('previous name equal to the name refused', (public.kv_register(ev, 'Kay One', 'kay one', tr, '{}', 0, '', 3000) ->> 'error') = 'bad_prev');
  r := public.kv_register(ev, 'Kay One', 'Old Kay', tr, '{"archer":{"tg":8,"tier":11}}', 0, '', 3000);
  perform t.ok('registration works', (r ->> 'ok')::boolean and not (r ->> 'updated')::boolean, r::text);
  r := public.kv_register(ev, 'Kay One', 'Old Kay', tr, '{}', 0, '', 3000);
  perform t.ok('same player changes his registration (no duplicate)', (r ->> 'ok')::boolean and (r ->> 'updated')::boolean, r::text);
  r := public.kv_my(ev);
  perform t.ok('kv_my returns it', (r ->> 'avail') = '0' and (r ->> 'found')::boolean and (r ->> 'prev') = 'Old Kay' and (r -> 'troops' -> 'archer' ->> 'tier') = '10', r::text);
  perform t.hidden('player cannot read registrations', 'public.kv_regs');
  perform t.hidden('player cannot read the state', 'public.kv_state');
  perform t.hidden('player cannot read attendance', 'public.kv_attendance');
  perform t.fails('player cannot write the state', format($q$insert into public.kv_state (event_id, state) values (%L, '{}')$q$, ev), 'row-level security');
  perform t.ok('player cannot see the history', (select count(*) from public.kv_history(cid)) = 0);
  reset role;

  perform t.act('00000000-0000-0000-0000-0000000000d2', 'authenticated');
  perform t.ok('another player cannot take a name in use', (public.kv_register(ev, 'kay one', '', tr, '{}', 0, '', 3000) ->> 'error') = 'name_taken');
  perform t.ok('other alliance player registers', (public.kv_register(ev, 'Kay Two', '', tr, '{}', 0, '', 3000) ->> 'ok')::boolean);
  reset role;
  perform t.act('00000000-0000-0000-0000-0000000000d5', 'authenticated');
  perform t.ok('pending player refused', (public.kv_register(ev, 'Kay Pending', '', tr, '{}', 0, '', 3000) ->> 'error') = 'not_member');
  perform t.ok('pending player does not see the event', (select count(*) from public.events where id = ev) = 0);
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000009', 'authenticated');   -- approved player of ANOTHER server (888)
  perform t.ok('player of another server refused', (public.kv_register(ev, 'Alien Al', '', tr, '{}', 0, '', 3000) ->> 'error') = 'not_member');
  perform t.ok('player of another server does not see the event', (select count(*) from public.events where id = ev) = 0);
  reset role;

  -- leadership: a leader of ONE alliance (ICE) manages the shared event
  perform t.act('00000000-0000-0000-0000-0000000000d4', 'authenticated');
  perform t.ok('any leader of the server reads all registrations', (select count(*) from public.kv_regs where event_id = ev) = 2);
  insert into public.kv_state (event_id, state) values (ev, '{"rallies":[{"id":"c1","kind":"castle","leader":"Boss","cap":25}],"overrides":{}}');
  perform t.ok('leader saves the state', (select count(*) from public.kv_state where event_id = ev) = 1);
  insert into public.kv_attendance (event_id, name_key, player_name, rally, present) values (ev, 'kayone', 'Kay One', 'Castle 1', true), (ev, 'kaytwo', 'Kay Two', 'Castle 1', false);
  perform t.ok('leader writes attendance', (select count(*) from public.kv_attendance where event_id = ev) = 2);
  perform t.fails('attendance is unique per player and KvK', format($q$insert into public.kv_attendance (event_id, name_key, player_name, present) values (%L, 'kayone', 'Kay One', true)$q$, ev), 'duplicate key');
  perform t.ok('history returns the rows', (select count(*) from public.kv_history(cid)) = 2);
  perform t.ok('aliases returns the previous name', (select count(*) from public.kv_aliases(cid) where prev_name = 'Old Kay' and name_key = 'kayone') = 1);
  perform t.fails('snapshot with troops refused', format($q$insert into public.kv_published (event_id, snapshot) values (%L, '{"rallies":[{"members":[{"troops":1}]}]}')$q$, ev), 'violates check');
  insert into public.kv_published (event_id, snapshot) values (ev, '{"rallies":[{"id":"c1","leader":"Boss","members":["Kay One"]}],"bench":[]}');
  update public.events set status = 'published' where id = ev;
  update public.kv_regs set alliance_id = ice where event_id = ev and name_key = 'kayone'; get diagnostics n = row_count;
  perform t.ok('leader edits the registration of a player', n = 1);
  reset role;
  perform t.act('00000000-0000-0000-0000-0000000000d1', 'authenticated');
  perform t.ok('player reads the published plan', (select count(*) from public.kv_published where event_id = ev) = 1);
  perform t.ok('after publishing registration is closed', (public.kv_register(ev, 'Kay One', '', tr, '{}', 0, '', 3000) ->> 'error') = 'closed');
  perform t.hidden('player still cannot read attendance', 'public.kv_attendance');
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000009', 'authenticated');
  perform t.ok('other server never reads the plan', (select count(*) from public.kv_published where event_id = ev) = 0);
  perform t.ok('other server cannot read the history', (select count(*) from public.kv_history(cid)) = 0);
  reset role;
  raise notice 'kvk tests done';
end $$;
