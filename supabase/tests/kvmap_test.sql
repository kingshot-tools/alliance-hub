-- KvK teleport map + opponents. Runs after kvk_test.sql (server 5151, players d1 (VAL approved), d2 (ICE approved), d5 (pending), leader d4 of ICE).
do $$ declare cid uuid; ev uuid; n int; ok1 boolean; opp uuid; begin
  select id into cid from public.communities where server_number = 5151;
  select id into ev from public.events where community_id = cid and type = 'kvk';
  -- the owner / platform admin writes
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  insert into public.kv_map (event_id, zone, cells, groups, stats, kingdom) values (ev, '["3,4","3,5","4,4"]', '{"3,4":{"g":0,"n":"Rex"}}', '[{"k":"W4R","c":"#2f7fd1"}]', '["Power","Kills"]', '#412');
  perform t.ok('leadership saves the map', (select count(*) from public.kv_map where event_id = ev) = 1);
  perform t.fails('bad tile refused', format($q$update public.kv_map set zone = '["x,y"]' where event_id = %L$q$, ev), 'kv_map_valid');
  perform t.fails('bad colour refused', format($q$update public.kv_map set groups = '[{"k":"A","c":"red"}]' where event_id = %L$q$, ev), 'kv_map_valid');
  perform t.fails('too many stats refused', format($q$update public.kv_map set stats = (select jsonb_agg('s' || i) from generate_series(1, 25) i) where event_id = %L$q$, ev), 'kv_map_valid');
  insert into public.kv_opponents (event_id, name, alliance, threat, vals, note) values (ev, 'Frostbane', 'XYZ', 'h', '{"Power":"1.31B"}', 'night rallies') returning id into opp;
  perform t.ok('leadership adds an opponent', opp is not null);
  perform t.fails('threat must be h m l', format($q$update public.kv_opponents set threat = 'x' where id = %L$q$, opp), 'violates check');
  perform t.fails('image must be a jpeg data url', format($q$update public.kv_opponents set img = 'http://evil/x.png' where id = %L$q$, opp), 'violates check');
  update public.kv_opponents set img = 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' where id = opp;
  perform t.ok('jpeg screenshot accepted', (select img from public.kv_opponents where id = opp) is not null);
  reset role;
  -- confirmed players read, never write
  perform t.act('00000000-0000-0000-0000-0000000000d1', 'authenticated');
  perform t.ok('approved player reads the map', (select count(*) from public.kv_map where event_id = ev) = 1);
  perform t.ok('approved player reads the opponents', (select count(*) from public.kv_opponents where event_id = ev) = 1);
  perform t.fails('player cannot add an opponent', format($q$insert into public.kv_opponents (event_id, name) values (%L, 'x')$q$, ev), 'row-level security');
  update public.kv_opponents set name = 'Hacked' where id = opp; get diagnostics n = row_count;
  perform t.ok('player cannot change an opponent', n = 0);
  update public.kv_map set kingdom = 'hack' where event_id = ev; get diagnostics n = row_count;
  perform t.ok('player cannot change the map', n = 0);
  delete from public.kv_opponents where id = opp; get diagnostics n = row_count;
  perform t.ok('player cannot delete an opponent', n = 0);
  reset role;
  perform t.act('00000000-0000-0000-0000-0000000000d2', 'authenticated');
  perform t.ok('player of the other alliance on the same server also reads (shared event)', (select count(*) from public.kv_opponents where event_id = ev) = 1);
  reset role;
  -- pending player and strangers see nothing
  perform t.act('00000000-0000-0000-0000-0000000000d5', 'authenticated');
  perform t.ok('pending player sees no map', (select count(*) from public.kv_map) = 0);
  perform t.ok('pending player sees no opponents', (select count(*) from public.kv_opponents) = 0);
  reset role;
  perform t.act('00000000-0000-0000-0000-0000000000e1', 'authenticated');
  perform t.ok('a player of another server sees nothing', (select count(*) from public.kv_map) = 0 and (select count(*) from public.kv_opponents) = 0);
  reset role;
  set role anon;
  perform t.hidden('anonymous cannot read the map', 'public.kv_map');
  perform t.hidden('anonymous cannot read the opponents', 'public.kv_opponents');
  reset role;
  -- a leader of one alliance on the server edits the shared event (ICE leader d4)
  perform t.act('00000000-0000-0000-0000-0000000000d4', 'authenticated');
  update public.kv_map set kingdom = '#413' where event_id = ev; get diagnostics n = row_count;
  perform t.ok('any leader of the server edits the shared map', n = 1);
  reset role;
  -- limit of opponents
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  insert into public.kv_opponents (event_id, name) select ev, 'o' || i from generate_series(1, 149) i;
  perform t.fails('150 opponents is the limit', format($q$insert into public.kv_opponents (event_id, name) values (%L, 'one too many')$q$, ev), 'too_many_opponents');
  reset role;
end $$;
