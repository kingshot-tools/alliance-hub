-- Schedule tests. Community 1000..01 (alliances VAL 2000..01, ICE 2000..02); owner ...01, leader ...02 (all alliances), VAL-only leader ...03, nobody ...04.
do $$ declare cid uuid := '10000000-0000-0000-0000-000000000001'; val uuid := '20000000-0000-0000-0000-000000000001'; ice uuid := '20000000-0000-0000-0000-000000000002'; ty uuid; ty_ice uuid; n int; i int; begin
  perform t.act('00000000-0000-0000-0000-000000000003', 'authenticated');     -- leader of VAL only
  insert into public.sc_types (community_id, alliance_id, name, color) values (cid, val, ' Bear ', 'orange') returning id into ty;
  perform t.ok('VAL leader makes a type (name trimmed)', (select name from public.sc_types where id = ty) = 'Bear');
  insert into public.sc_events (community_id, alliance_id, title, time_utc, type_id, days, repeat_every, start_date) values (cid, val, 'Bear Hunt', '20:00', ty, array[0,3]::smallint[], 1, '2026-12-14');
  insert into public.sc_events (community_id, alliance_id, title, time_utc, start_date, descr) values (cid, val, 'KvK call', '18:30', '2026-12-20', 'Voice');
  perform t.ok('VAL leader makes events (repeating and one-off)', (select count(*) from public.sc_events where alliance_id = val) = 2);
  perform t.fails('VAL leader cannot write ICE events', format($q$insert into public.sc_events (community_id, alliance_id, title, time_utc, start_date) values (%L, %L, 'x', '10:00', '2026-12-20')$q$, cid, ice), 'row-level security');
  perform t.fails('VAL leader cannot write ICE types', format($q$insert into public.sc_types (community_id, alliance_id, name) values (%L, %L, 'x')$q$, cid, ice), 'row-level security');
  perform t.fails('bad time refused', format($q$insert into public.sc_events (community_id, alliance_id, title, time_utc, start_date) values (%L, %L, 'x', '25:00', '2026-12-20')$q$, cid, val), 'violates check');
  perform t.fails('bad colour refused', format($q$insert into public.sc_types (community_id, alliance_id, name, color) values (%L, %L, 'x', 'neon')$q$, cid, val), 'violates check');
  perform t.fails('bad day refused', format($q$insert into public.sc_events (community_id, alliance_id, title, time_utc, days, repeat_every, start_date) values (%L, %L, 'x', '10:00', array[7]::smallint[], 1, '2026-12-14')$q$, cid, val), 'violates check');
  perform t.fails('repeat without days refused', format($q$insert into public.sc_events (community_id, alliance_id, title, time_utc, repeat_every, start_date) values (%L, %L, 'x', '10:00', 1, '2026-12-14')$q$, cid, val), 'violates check');
  perform t.fails('one-off with days refused', format($q$insert into public.sc_events (community_id, alliance_id, title, time_utc, days, start_date) values (%L, %L, 'x', '10:00', array[1]::smallint[], '2026-12-14')$q$, cid, val), 'violates check');
  perform t.fails('repeat every 5 weeks refused', format($q$insert into public.sc_events (community_id, alliance_id, title, time_utc, days, repeat_every, start_date) values (%L, %L, 'x', '10:00', array[1]::smallint[], 5, '2026-12-14')$q$, cid, val), 'violates check');
  perform t.fails('until before start refused', format($q$insert into public.sc_events (community_id, alliance_id, title, time_utc, start_date, until_date) values (%L, %L, 'x', '10:00', '2026-12-14', '2026-12-01')$q$, cid, val), 'violates check');
  perform t.fails('event of another community refused', format($q$insert into public.sc_events (community_id, alliance_id, title, time_utc, start_date) values (%L, %L, 'x', '10:00', '2026-12-20')$q$, gen_random_uuid(), val), 'sc_bad_alliance');
  update public.sc_events set skip_dates = array['2026-12-17']::date[] where title = 'Bear Hunt'; perform t.ok('single dates can be skipped', (select skip_dates[1] from public.sc_events where title = 'Bear Hunt') = date '2026-12-17');
  reset role;

  perform t.act('00000000-0000-0000-0000-000000000002', 'authenticated');     -- leader of all alliances
  insert into public.sc_types (community_id, alliance_id, name) values (cid, ice, 'Swordland') returning id into ty_ice;
  perform t.fails('an event cannot use a type of another alliance', format($q$insert into public.sc_events (community_id, alliance_id, title, time_utc, start_date, type_id) values (%L, %L, 'x', '10:00', '2026-12-20', %L)$q$, cid, val, ty_ice), 'sc_bad_type');
  insert into public.sc_events (community_id, alliance_id, title, time_utc, start_date, type_id) values (cid, ice, 'Swordland', '12:00', '2026-12-20', ty_ice);
  perform t.ok('all-alliance leader writes ICE', (select count(*) from public.sc_events where alliance_id = ice) = 1);
  reset role;

  perform t.act(null, 'anon');
  perform t.fails('anon cannot read the schedule', 'select * from public.sc_events', 'permission denied');
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000005', 'authenticated');
  perform t.ok('approved player of the server reads the schedule', (select count(*) from public.sc_events) = 3 and (select count(*) from public.sc_types) = 2);
  perform t.fails('player cannot write', format($q$insert into public.sc_events (community_id, alliance_id, title, time_utc, start_date) values (%L, %L, 'x', '10:00', '2026-12-20')$q$, cid, val), 'row-level security');
  reset role;
  perform t.act('00000000-0000-0000-0000-0000000000ee', 'authenticated');
  perform t.fails('a logged-in nobody cannot write', format($q$insert into public.sc_events (community_id, alliance_id, title, time_utc, start_date) values (%L, %L, 'x', '10:00', '2026-12-20')$q$, cid, val), 'row-level security');
  update public.sc_events set title = 'Hacked'; get diagnostics n = row_count; perform t.ok('nobody cannot change events', n = 0);
  reset role;
end $$;
