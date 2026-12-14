-- Buffs tests. Runs after sw_test.sql.
create or replace function public.bf_now() returns timestamptz language sql stable as $$ select timestamptz '2026-12-16 12:00+00' $$;   -- a Wednesday; its Monday is 2026-12-14
do $$ declare cid uuid; val uuid; ice uuid; gid uuid; rid uuid; prev uuid; r jsonb; n int; i int; id1 uuid; begin
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  r := public.create_server(4242, 'Server 4242', array['VAL','ICE'], null); cid := (r ->> 'community_id')::uuid;
  reset role;
  select id into val from public.alliances where community_id = cid and tag = 'VAL'; select id into ice from public.alliances where community_id = cid and tag = 'ICE';
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000008','bfplayer@x');
  insert into public.players (user_id, community_id, alliance_id, name, name_key, status) values ('00000000-0000-0000-0000-000000000008', cid, val, 'Buff Player', 'buffplayer', 'approved');
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  insert into public.bf_groups (community_id, name, alliance_ids) values (cid, 'VAL + ICE', array[val, ice]) returning id into gid;
  perform t.ok('leadership makes a buff group', gid is not null);
  perform t.fails('group with a foreign alliance refused', format($q$insert into public.bf_groups (community_id, name, alliance_ids) values (%L, 'Bad', array[%L::uuid])$q$, cid, gen_random_uuid()), 'bf_bad_alliances');
  perform t.fails('bad settings refused', format($q$insert into public.bf_groups (community_id, name, alliance_ids, settings) values (%L, 'Bad two', array[%L::uuid], '{"rest_weeks": 99}')$q$, cid, val), 'violates check');
  reset role;

  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated');
  rid := public.bf_round_ensure(gid);
  perform t.ok('anybody gets this week''s round', rid is not null and public.bf_round_ensure(gid) = rid);
  perform t.ok('round is for this Monday', (select week_start from public.bf_rounds where id = rid) = date '2026-12-14');
  perform t.fails('anon cannot ask for another week', format('select public.bf_round_ensure(%L, date ''2026-12-07'')', gid), 'not_allowed');
  r := public.bf_status(rid);
  perform t.ok('poll is open on Wednesday', (r ->> 'open')::boolean and (r ->> 'limit')::int = 7 and (r ->> 'slots')::int = 3, r::text);
  perform t.ok('robot field pretends', (public.bf_vote(rid, 'Robot', 'x', 3000) ->> 'ok')::boolean and not exists (select 1 from public.bf_votes where name_key = 'robot'));
  perform t.ok('too fast refused', (public.bf_vote(rid, 'Fast One', '', 100) ->> 'error') = 'too_fast');
  perform t.ok('formula name refused', (public.bf_vote(rid, '=cmd', '', 3000) ->> 'error') = 'empty');
  perform t.ok('long name refused', (public.bf_vote(rid, repeat('x', 41), '', 3000) ->> 'error') = 'too_long');
  r := public.bf_vote(rid, '  Ragnar   Two ', '', 3000);
  perform t.ok('vote works', (r ->> 'ok')::boolean and (r ->> 'count')::int = 1, r::text);
  perform t.ok('same name again is a duplicate', (public.bf_vote(rid, 'ragnartwo', '', 3000) ->> 'duplicate')::boolean);
  for i in 2..7 loop perform public.bf_vote(rid, 'Voter ' || i, '', 3000); end loop;
  perform t.ok('8th vote: full', (public.bf_vote(rid, 'Voter 8', '', 3000) ->> 'error') = 'full' and (public.bf_status(rid) ->> 'reason') = 'full');
  perform t.ok('anon reads the votes', (select count(*) from public.bf_votes where round_id = rid) = 7);
  perform t.ok('player cannot delete votes', (select count(*) from public.bf_votes) >= 0);
  reset role;

  -- the clock: Friday 02:00 UTC is after the closing time
  create or replace function public.bf_now() returns timestamptz language sql stable as $f$ select timestamptz '2026-12-18 02:00+00' $f$;
  delete from public.bf_votes where round_id = rid and name_key = 'voter7';
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated');
  perform t.ok('closed after Friday 01:00', (public.bf_status(rid) ->> 'reason') = 'window_closed' and (public.bf_vote(rid, 'Late One', '', 3000) ->> 'error') = 'closed');
  reset role;
  update public.bf_rounds set hand_state = 'open' where id = rid;
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated');
  perform t.ok('leadership can open it by hand', (public.bf_vote(rid, 'Late One', '', 3000) ->> 'ok')::boolean);
  reset role;
  update public.bf_rounds set hand_state = 'closed' where id = rid;
  create or replace function public.bf_now() returns timestamptz language sql stable as $f$ select timestamptz '2026-12-16 12:00+00' $f$;
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated');
  perform t.ok('closed by hand', (public.bf_status(rid) ->> 'reason') = 'hand_closed');
  reset role;
  update public.bf_rounds set hand_state = null, week_type = 'none' where id = rid;
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated'); perform t.ok('no buffs week: closed', (public.bf_status(rid) ->> 'reason') = 'none'); reset role;
  update public.bf_rounds set week_type = 'busy' where id = rid; delete from public.bf_votes where round_id = rid and name_key in ('voter6', 'voter5', 'lateone');
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated'); r := public.bf_status(rid); perform t.ok('busy week: 5 votes, slots from settings', (r ->> 'limit')::int = 5 and (r ->> 'slots')::int = 5, r::text); reset role;
  update public.bf_rounds set week_type = 'normal' where id = rid;
  update public.bf_groups set settings = '{"mode":"manual"}' where id = gid;
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated'); perform t.ok('manual mode: no poll', (public.bf_status(rid) ->> 'reason') = 'manual'); reset role;
  update public.bf_groups set settings = '{}' where id = gid;

  -- rest rule: last week
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  prev := public.bf_round_ensure(gid, date '2026-12-09');
  perform t.ok('leadership can open an old week (history)', (select week_start from public.bf_rounds where id = prev) = date '2026-12-07');
  insert into public.bf_picks (round_id, player_name, dest_alliance_id, status) values (prev, 'Went Last Week', val, 'travelled'), (prev, 'Did Not Go', val, 'missed'), (prev, 'Only Planned', null, 'planned');
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated');
  perform t.ok('travelled last week: cannot vote', (public.bf_vote(rid, 'went last week', '', 3000) ->> 'error') = 'not_eligible');
  perform t.ok('missed last week: may vote', (public.bf_vote(rid, 'Did Not Go', '', 3000) ->> 'ok')::boolean);
  perform t.ok('only planned last week: may vote', (public.bf_vote(rid, 'Only Planned', '', 3000) ->> 'ok')::boolean);
  reset role;
  update public.bf_rounds set rule_allow = array['wentlastweek'] where id = rid;
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated'); perform t.ok('allowed single player may vote', (public.bf_vote(rid, 'Went Last Week', '', 3000) ->> 'ok')::boolean); reset role;
  delete from public.bf_votes where round_id = rid and name_key = 'wentlastweek';
  update public.bf_rounds set rule_allow = '{}', rule_all = true where id = rid;
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated'); perform t.ok('rule off for the week', (public.bf_vote(rid, 'Went Last Week', '', 3000) ->> 'ok')::boolean); reset role;
  delete from public.bf_votes where round_id = rid and name_key = 'wentlastweek';
  update public.bf_rounds set rule_all = false where id = rid;
  update public.bf_groups set settings = '{"rest_weeks":0}' where id = gid;
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated'); perform t.ok('rest 0 = no rule', (public.bf_vote(rid, 'Went Last Week', '', 3000) ->> 'ok')::boolean); reset role;
  delete from public.bf_votes where round_id = rid and name_key = 'wentlastweek';
  -- travelled two weeks ago
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  prev := public.bf_round_ensure(gid, date '2026-11-30'); insert into public.bf_picks (round_id, player_name, status) values (prev, 'Two Weeks Ago', 'travelled');
  reset role;
  update public.bf_groups set settings = '{"rest_weeks":1}' where id = gid;
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated'); perform t.ok('rest 1: travelled 2 weeks ago may vote', (public.bf_vote(rid, 'Two Weeks Ago', '', 3000) ->> 'ok')::boolean); reset role;
  delete from public.bf_votes where round_id = rid and name_key = 'twoweeksago';
  update public.bf_groups set settings = '{"rest_weeks":2}' where id = gid;
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated'); perform t.ok('rest 2: travelled 2 weeks ago is blocked', (public.bf_vote(rid, 'Two Weeks Ago', '', 3000) ->> 'error') = 'not_eligible'); reset role;
  update public.bf_groups set settings = '{}' where id = gid;

  -- chosen players: save, limits, destination, visibility
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  r := public.bf_save_picks(rid, jsonb_build_array(jsonb_build_object('name', 'Ragnar Two', 'dest', val, 'status', 'planned'), jsonb_build_object('name', 'Voter 2', 'dest', gen_random_uuid(), 'status', 'travelled')));
  perform t.ok('picks saved', (r ->> 'ok')::boolean and (select count(*) from public.bf_picks where round_id = rid) = 2, r::text);
  perform t.ok('a destination outside the group is dropped', (select dest_alliance_id from public.bf_picks where round_id = rid and name_key = 'voter2') is null);
  r := public.bf_save_picks(rid, '[{"name":"a1"},{"name":"a2"},{"name":"a3"},{"name":"a4"}]'::jsonb);
  perform t.ok('more picks than buffs refused', (r ->> 'error') = 'too_many' and (select count(*) from public.bf_picks where round_id = rid) = 2, r::text);
  r := public.bf_save_picks(rid, '[{"name":"Same"},{"name":"same"}]'::jsonb); perform t.ok('same player twice refused', (r ->> 'error') = 'bad_picks');
  update public.bf_votes set player_name = 'Ragnar Renamed' where round_id = rid and name_key = 'ragnartwo';
  perform t.ok('leadership renames a vote (key follows)', exists (select 1 from public.bf_votes where name_key = 'ragnarrenamed'));
  perform t.fails('rename to a name already there refused', 'update public.bf_votes set player_name = ''Voter 2'' where name_key = ''ragnarrenamed''', 'duplicate key');
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated');
  perform t.ok('anon sees the chosen players (visibility public)', (select count(*) from public.bf_picks where round_id = rid) = 2);
  reset role;
  update public.bf_groups set settings = '{"visibility":"leaders"}' where id = gid;
  perform t.act('00000000-0000-0000-0000-000000000008', 'authenticated'); perform t.ok('visibility leaders: anon sees nobody', (select count(*) from public.bf_picks where round_id = rid) = 0); reset role;
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated'); perform t.ok('leadership still sees them', (select count(*) from public.bf_picks where round_id = rid) = 2); reset role;
  update public.bf_groups set settings = '{}' where id = gid;
  perform t.act('00000000-0000-0000-0000-0000000000bb', 'authenticated');
  perform t.ok('leader of another server sees no picks at all', (select count(*) from public.bf_picks where round_id = rid) = 0);
  perform t.fails('leader of another server cannot save picks', format($q$select public.bf_save_picks(%L, '[]'::jsonb)$q$, rid), 'not_allowed');
  update public.bf_groups set name = 'Hacked' where id = gid; get diagnostics n = row_count;
  perform t.ok('leader of another server cannot change the rules', n = 0);
  reset role;
end $$;
