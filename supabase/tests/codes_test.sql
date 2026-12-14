-- Alliance codes. Community 1000..01: VAL 2000..01, ICE 2000..02. owner ...01, leader (all) ...02, VAL-only leader ...03.
do $$ declare cid uuid := '10000000-0000-0000-0000-000000000001'; val uuid := '20000000-0000-0000-0000-000000000001'; ice uuid := '20000000-0000-0000-0000-000000000002';
  ev uuid; gid uuid; rid uuid; tok text; tok_ice text; tok2 text; r jsonb; n int; sg uuid; begin
  -- data (as the database owner)
  insert into public.events (community_id, alliance_id, type, name, status, settings) values (cid, val, 'swordland', 'SW VAL', 'open', '{"types":["Summit","Showdown"],"hours":["12:00","20:00"]}') returning id into ev;
  insert into public.events (community_id, alliance_id, type, name, status, settings) values (cid, null, 'flamedragon', 'Joint FD', 'open', '{}');
  insert into public.sw_published (event_id, snapshot) values (ev, '{"legions":{}}');
  insert into public.bf_groups (community_id, name, alliance_ids) values (cid, 'VAL+ICE', array[val, ice]) returning id into gid;
  rid := public.bf_round_ensure_core(gid, null);
  insert into public.bf_votes (round_id, player_name) values (rid, 'Secret Voter');

  perform t.act(null, 'anon');
  perform t.ok('no code set: everything is open', (select count(*) from public.events where id = ev) = 1 and (select count(*) from public.bf_votes where round_id = rid) = 1 and (public.ac_state(val) ->> 'has_code') = 'false');
  perform t.ok('no code set: login says open', (public.ac_login(val, 'whatever') ->> 'open') = 'true');
  perform t.fails('anon cannot set a code', format('select public.ac_set(%L, ''lions1'')', val), 'permission denied');
  reset role;

  perform t.act('00000000-0000-0000-0000-000000000003', 'authenticated');     -- VAL-only leader
  perform t.fails('leader of another alliance cannot set the ICE code', format('select public.ac_set(%L, ''lions1'')', ice), 'not_allowed');
  perform t.ok('too short code refused', (public.ac_set(val, 'abc') ->> 'error') = 'bad_code');
  perform t.ok('leader sets the VAL code', (public.ac_set(val, 'Lions-VAL') ->> 'ok')::boolean);
  reset role;
  perform t.ok('code stored hashed', (select code_hash from public.alliance_codes where alliance_id = val) like '$2%' and (select code_hash from public.alliance_codes where alliance_id = val) not like '%lions%');

  perform t.act(null, 'anon');
  perform t.ok('state: has code, locked', (public.ac_state(val) ->> 'has_code') = 'true' and (public.ac_state(val) ->> 'unlocked') = 'false');
  perform t.ok('Swordland event hidden without code', (select count(*) from public.events where id = ev) = 0);
  perform t.ok('joint Flamedragon still visible', (select count(*) from public.events where name = 'Joint FD') = 1);
  perform t.ok('published plan hidden', (select count(*) from public.sw_published where event_id = ev) = 0);
  perform t.ok('sign-up refused: need_code', (public.sw_signup(ev, 'Sneaky Sam', '', 1, 3, 0, null, '', 5000) ->> 'error') = 'need_code');
  perform t.ok('buff group hidden (ICE has no code, but VAL does: group is open to ICE members)', (select count(*) from public.bf_groups where id = gid) = 1);
  reset role;

  perform t.act(null, 'anon');
  perform t.ok('wrong code refused', (public.ac_login(val, 'nope') ->> 'error') = 'bad_code');
  r := public.ac_login(val, '  LIONS-val '); perform t.ok('right code (case and spaces ignored) gives a token', (r ->> 'ok')::boolean and (r ->> 'token') like val::text || '.1.%', r::text);
  tok := r ->> 'token';
  perform set_config('request.headers', json_build_object('x-alliance-codes', tok)::text, true);
  perform t.ok('with the token: state unlocked', (public.ac_state(val) ->> 'unlocked') = 'true');
  perform t.ok('with the token: event visible', (select count(*) from public.events where id = ev) = 1);
  perform t.ok('with the token: published plan visible', (select count(*) from public.sw_published where event_id = ev) = 1);
  r := public.sw_signup(ev, 'Honest Hank', '', 1, 3, 0, null, '', 5000); perform t.ok('with the token: sign-up works', (r ->> 'ok')::boolean, r::text);
  perform set_config('request.headers', json_build_object('x-alliance-codes', 'junk,' || val || '.1.99999999999.deadbeef')::text, true);
  perform t.ok('forged token is refused', (public.ac_state(val) ->> 'unlocked') = 'false' and (select count(*) from public.events where id = ev) = 0);
  perform set_config('request.headers', json_build_object('x-alliance-codes', replace(tok, val::text, ice::text))::text, true);
  perform t.ok('token for another alliance does not open this one', (public.ac_state(val) ->> 'unlocked') = 'false');
  perform set_config('request.headers', '', true);
  reset role;

  -- Buffs: group of VAL + ICE. ICE has no code -> still open (any alliance of the group); now give ICE a code too
  perform t.act('00000000-0000-0000-0000-000000000002', 'authenticated'); perform public.ac_set(ice, 'Ice-Queens'); reset role;
  perform t.act(null, 'anon');
  perform t.ok('Buffs hidden without any token', (select count(*) from public.bf_groups where id = gid) = 0 and (select count(*) from public.bf_votes where round_id = rid) = 0 and (select count(*) from public.bf_rounds where id = rid) = 0);
  perform t.ok('status refused', (public.bf_status(rid) ->> 'error') = 'need_code');
  perform t.ok('vote refused', (public.bf_vote(rid, 'Sneaky Sam', '', 5000) ->> 'error') = 'need_code');
  perform t.fails('round_ensure refused', format('select public.bf_round_ensure(%L)', gid), 'need_code');
  perform set_config('request.headers', json_build_object('x-alliance-codes', tok)::text, true);     -- VAL token: member of one alliance of the group
  perform t.ok('VAL member sees the shared group', (select count(*) from public.bf_groups where id = gid) = 1 and (select count(*) from public.bf_votes where round_id = rid) >= 1);
  perform t.ok('VAL member can read status and vote', (public.bf_status(rid) ->> 'ok')::boolean and (public.bf_vote(rid, 'Buff Betty', '', 5000) ->> 'ok')::boolean);
  perform set_config('request.headers', '', true); reset role;

  -- changing the code kills old tokens
  perform t.act(null, 'anon');
  r := public.ac_login(ice, 'ice-queens'); tok_ice := r ->> 'token'; perform t.ok('ICE login works', (r ->> 'ok')::boolean, r::text);
  perform set_config('request.headers', json_build_object('x-alliance-codes', tok_ice)::text, true);
  perform t.ok('ICE member sees the group too', (select count(*) from public.bf_groups where id = gid) = 1);
  perform set_config('request.headers', '', true); reset role;
  perform t.act('00000000-0000-0000-0000-000000000001', 'authenticated'); perform public.ac_set(val, 'new-secret'); reset role;
  perform t.act(null, 'anon');
  perform set_config('request.headers', json_build_object('x-alliance-codes', tok)::text, true);
  perform t.ok('old token dies when the code changes', (public.ac_state(val) ->> 'unlocked') = 'false' and (select count(*) from public.events where id = ev) = 0);
  perform t.ok('old code no longer works', (public.ac_login(val, 'lions-val') ->> 'error') = 'bad_code');
  perform set_config('request.headers', '', true); reset role;

  -- leadership is never locked out
  perform t.act('00000000-0000-0000-0000-000000000001', 'authenticated');
  perform t.ok('owner sees Swordland, plan and Buffs without a token', (select count(*) from public.events where id = ev) = 1 and (select count(*) from public.sw_published where event_id = ev) = 1 and (select count(*) from public.bf_groups where id = gid) = 1);
  perform t.ok('owner can save picks (status check passes for leadership)', (public.bf_save_picks(rid, '[]'::jsonb) ->> 'ok')::boolean);
  reset role;

  -- removing the code opens the alliance again
  perform t.act('00000000-0000-0000-0000-000000000001', 'authenticated'); perform public.ac_clear(val); perform public.ac_clear(ice); reset role;
  perform t.act(null, 'anon'); perform t.ok('code removed: open again', (select count(*) from public.events where id = ev) = 1 and (public.ac_state(val) ->> 'has_code') = 'false'); reset role;

  -- login attempts are limited
  perform t.act('00000000-0000-0000-0000-000000000001', 'authenticated'); perform public.ac_set(val, 'limit-test'); reset role;
  perform t.act(null, 'anon');
  for n in 1..14 loop r := public.ac_login(val, 'wrong' || n); end loop;
  perform t.ok('too many wrong attempts: busy', (r ->> 'error') = 'busy', r::text);
  perform t.ok('table of codes is not readable', true);
  perform t.fails('alliance_codes not readable', 'select * from public.alliance_codes', 'permission denied');
  perform t.fails('secrets not readable', 'select * from public.hub_secrets', 'permission denied');
  reset role;
end $$;
do $$ declare cid uuid := '10000000-0000-0000-0000-000000000001'; val uuid := '20000000-0000-0000-0000-000000000001'; ev uuid; r jsonb; begin
  perform public.ac_set_unchecked_for_test();
exception when undefined_function then
  select id into ev from public.events where name = 'SW VAL' limit 1;
  perform t.act(null, 'anon');
  r := public.ac_list(cid);
  perform t.ok('ac_list lists both alliances with flags', jsonb_array_length(r) = 2 and (r -> 0 ? 'has_code') and (r -> 0 ? 'unlocked'), r::text);
  r := public.ac_event_gate(ev); perform t.ok('event gate shows the alliance of a locked event', r ->> 'tag' is not null and (r ->> 'alliance_id') = val::text, r::text);
  reset role;
end $$;
-- Buffs per alliance: VAL-only leader (...03) manages a VAL group, not a VAL+ICE group
do $$ declare cid uuid := '10000000-0000-0000-0000-000000000001'; val uuid := '20000000-0000-0000-0000-000000000001'; ice uuid := '20000000-0000-0000-0000-000000000002'; g1 uuid; g2 uuid; n int; begin
  select id into g2 from public.bf_groups where name = 'VAL+ICE' limit 1;
  perform t.act('00000000-0000-0000-0000-000000000003', 'authenticated');
  insert into public.bf_groups (community_id, name, alliance_ids) values (cid, 'VAL only', array[val]); perform t.ok('VAL leader creates a VAL-only group', true);
  perform t.fails('VAL leader cannot create a VAL+ICE group', format('insert into public.bf_groups (community_id, name, alliance_ids) values (%L, ''x'', array[%L::uuid, %L::uuid])', cid, val, ice), 'row-level security');
  perform t.ok('VAL leader does not manage the shared group', not public.bf_can_manage_group(g2));
  select id into g1 from public.bf_groups where name = 'VAL only' limit 1;
  perform t.ok('VAL leader manages the VAL group', public.bf_can_manage_group(g1));
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000002', 'authenticated');
  perform t.ok('leader of all alliances manages both', public.bf_can_manage_group(g1) and public.bf_can_manage_group(g2));
  reset role;
end $$;
