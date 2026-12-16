-- Swordland tests. Runs after plan_test.sql.
do $$ declare cid uuid; al uuid; ev uuid; r jsonb; tok text; n int; begin
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  r := public.create_server(888, 'Server 888', array['VAL','ICE'], null); cid := (r ->> 'community_id')::uuid;
  perform t.ok('new server has no auto Swordland event', not exists (select 1 from public.events where community_id = cid and type = 'swordland'));
  select id into al from public.alliances where community_id = cid and tag = 'VAL';
  insert into public.events (community_id, alliance_id, type, name, status, settings) values (cid, al, 'swordland', 'Swordland week 1', 'open',
     '{"types":["Summit","Not playing"],"hours":["12:00","20:00"]}') returning id into ev;
  perform t.ok('admin can create a swordland event', ev is not null);
  reset role;
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000009','swplayer@x');
  insert into public.players (user_id, community_id, alliance_id, name, name_key, status) values ('00000000-0000-0000-0000-000000000009', cid, al, 'Sw Player', 'swplayer', 'approved');

  perform t.act('00000000-0000-0000-0000-000000000009', 'authenticated');
  r := public.sw_signup(ev, 'Alpha One', '', 1, 3, 12500000, null, '', 3000);
  perform t.ok('signup works', (r ->> 'ok')::boolean and (r ->> 'updated')::boolean = false, r::text); tok := r ->> 'token';
  perform t.ok('too fast refused', (public.sw_signup(ev, 'Fast One', '', 1, 3, 0, null, '', 100) ->> 'error') = 'too_fast');
  perform t.ok('robot field: pretends it worked', (public.sw_signup(ev, 'Robot', '', 1, 3, 0, null, 'x', 3000) ->> 'ok')::boolean);
  perform t.ok('legion that does not play refused', (public.sw_signup(ev, 'Beta Two', '', 2, 3, 0, null, '', 3000) ->> 'error') = 'bad_legion');
  perform t.ok('teleports required when present', (public.sw_signup(ev, 'Beta Two', '', 1, null, 0, null, '', 3000) ->> 'error') = 'bad_tele');
  perform t.ok('bad name refused', (public.sw_signup(ev, '=cmd', '', 1, 3, 0, null, '', 3000) ->> 'error') = 'bad_name');
  perform t.ok('not present needs no teleports', (public.sw_signup(ev, 'Gamma Away', '', 0, null, 0, null, '', 3000) ->> 'ok')::boolean);
  perform t.ok('same name without token refused', (public.sw_signup(ev, 'alpha one', '', 1, 2, 0, null, '', 3000) ->> 'error') = 'name_taken');
  perform t.ok('same name with wrong token refused', (public.sw_signup(ev, 'alpha one', '', 1, 2, 0, 'nope', '', 3000) ->> 'error') = 'name_taken');
  r := public.sw_signup(ev, 'Alpha One', '', 1, 5, 9000000, tok, '', 3000);
  perform t.ok('same name with token updates', (r ->> 'ok')::boolean and (r ->> 'updated')::boolean, r::text);
  r := public.sw_my_answer(ev, 'ALPHA one', tok);
  perform t.ok('my answer is returned with token', (r ->> 'ok')::boolean and (r ->> 'tele') = '5' and (r ->> 'squad') = '9000000', r::text);
  perform t.ok('my answer refused without token', not (public.sw_my_answer(ev, 'Alpha One', 'bad') ->> 'ok')::boolean);
  r := public.sw_signup(ev, 'Alpha Renamed', 'Alpha One', 1, 5, 9000000, tok, '', 3000);
  perform t.ok('rename with previous name and token moves the answer', (r ->> 'ok')::boolean and (r ->> 'updated')::boolean, r::text);
  r := public.sw_signup(ev, 'Thief Name', 'Alpha Renamed', 1, 5, 0, 'wrong', '', 3000);
  perform t.ok('rename without the right token refused', (r ->> 'error') = 'name_taken');
  perform t.hidden('player cannot read answers', 'public.sw_answers');
  perform t.hidden('player cannot read power', 'public.sw_power');
  reset role;

  -- leadership
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  perform t.ok('leadership reads answers (2: renamed player and the absent one; robot wrote nothing)', (select count(*) from public.sw_answers where event_id = ev) = 2);
  perform t.ok('rename moved the answer to the new name', exists (select 1 from public.sw_answers where event_id = ev and name_key = 'alpharenamed') and not exists (select 1 from public.sw_answers where event_id = ev and name_key = 'alphaone'));
  perform t.fails('leadership cannot read edit-key hash', 'select edit_token_hash from public.sw_answers', 'permission denied');
  insert into public.sw_power (community_id, alliance_id, name_key, player_name, power) values (cid, al, 'alpharenamed', 'Alpha Renamed', 123456789);
  perform t.ok('leadership writes power', (select power from public.sw_power where name_key = 'alpharenamed') = 123456789);
  perform t.fails('power is unique per player', format($q$insert into public.sw_power (community_id, alliance_id, name_key, player_name, power) values (%L, %L, 'alpharenamed', 'Alpha Renamed', 5)$q$, cid, al), 'duplicate key');
  insert into public.sw_state (event_id, state) values (ev, '{"legions":[]}');
  perform t.ok('leadership saves state', (select count(*) from public.sw_state where event_id = ev) = 1);
  perform t.fails('snapshot with power refused', format($q$select public.sw_publish(%L, '{"legions":[{"n":"x","power":5}]}'::jsonb)$q$, ev), 'sw_bad_snapshot');
  perform public.sw_publish(ev, '{"legions":[{"name":"Legion 1","groups":[]}]}'::jsonb);
  perform t.ok('published: event status', (select status from public.events where id = ev) = 'published');
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000009', 'authenticated');
  perform t.ok('approved player reads the published snapshot', (select count(*) from public.sw_published where event_id = ev) = 1);
  perform t.ok('after publish signup is closed', (public.sw_signup(ev, 'Late Joiner', '', 1, 3, 0, null, '', 3000) ->> 'error') = 'closed');
  perform t.hidden('player cannot read state', 'public.sw_state');
  reset role;
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  perform public.sw_unpublish(ev);
  perform t.ok('unpublish removes snapshot', (select count(*) from public.sw_published where event_id = ev) = 0 and (select status from public.events where id = ev) = 'closed');
  reset role;
  -- other server's leader cannot see this server
  perform t.act('00000000-0000-0000-0000-0000000000bb', 'authenticated');
  perform t.ok('leader of another server sees no answers or power', (select count(*) from public.sw_answers) = 0 and (select count(*) from public.sw_power) = 0);
  perform t.fails('leader of another server cannot publish', format($q$select public.sw_publish(%L, '{"a":1}'::jsonb)$q$, ev), 'not_allowed');
  reset role;
end $$;
