-- plan saving + the "All the time" fix. Runs after servers_test.sql.
do $$ declare cid uuid; ev uuid; al uuid; L uuid; P1 uuid; P2 uuid; P3 uuid; PM uuid; PN uuid; PX uuid; r jsonb; snap jsonb; begin
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  r := public.create_server(777, 'Server 777', array['AAA'], null); cid := (r ->> 'community_id')::uuid;
  select id into ev from public.events where community_id = cid and type = 'flamedragon';
  select id into al from public.alliances where community_id = cid;
  update public.events set status = 'open', settings = '{"rally_size":2}' where id = ev;
  reset role;
  insert into public.fd_registrations (event_id, player_name, name_key, alliance_id, avail_all, hours, teleport, objective, troops) values
   (ev,'Lead','lead',al,true,'{}',false,'max','{"infantry":{"tg":8,"tier":11},"cavalry":{"tg":8,"tier":11},"archer":{"tg":8,"tier":11}}'),
   (ev,'Pone','pone',al,true,'{}',false,'max','{"infantry":{"tg":8,"tier":11},"cavalry":{"tg":8,"tier":11},"archer":{"tg":8,"tier":11}}'),
   (ev,'Ptwo','ptwo',al,false,'{1,2}',true,'max','{"infantry":{"tg":7,"tier":10},"cavalry":{"tg":7,"tier":10},"archer":{"tg":7,"tier":10}}'),
   (ev,'Pthree','pthree',al,false,'{1}',true,'max','{"infantry":{"tg":7,"tier":10},"cavalry":{"tg":7,"tier":10},"archer":{"tg":7,"tier":10}}'),
   (ev,'Pmin','pmin',al,true,'{}',false,'min','{"infantry":{"tg":1,"tier":1},"cavalry":{"tg":1,"tier":1},"archer":{"tg":1,"tier":1}}'),
   (ev,'Pnotele','pnotele',al,false,'{1,2,3}',false,'max','{"infantry":{"tg":1,"tier":1},"cavalry":{"tg":1,"tier":1},"archer":{"tg":1,"tier":1}}');
  select id into L from public.fd_registrations where name_key='lead'; select id into P1 from public.fd_registrations where name_key='pone';
  select id into P2 from public.fd_registrations where name_key='ptwo'; select id into P3 from public.fd_registrations where name_key='pthree';
  select id into PM from public.fd_registrations where name_key='pmin'; select id into PN from public.fd_registrations where name_key='pnotele';
  perform t.ok('FIX: all-the-time player can join a rally', public.fd_ineligible(P1, 3) = '');
  perform t.ok('teleport player in own hour can join', public.fd_ineligible(P2, 2) = '' and public.fd_ineligible(P2, 3) = 'a');
  perform t.ok('only-minimum cannot', public.fd_ineligible(PM, 1) = 'm');
  perform t.ok('no teleport time cannot', public.fd_ineligible(PN, 1) = 'n');

  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  perform public.fd_save_plan(ev, jsonb_build_array(jsonb_build_object('leader', L, 'rule', 'tg8t11', 'hours', jsonb_build_array(1,2,3))),
     jsonb_build_array(jsonb_build_object('reg', P1, 'hour', 1, 'rally', L), jsonb_build_object('reg', P2, 'hour', 1, 'rally', L), jsonb_build_object('reg', P1, 'hour', 2, 'rally', L)),
     jsonb_build_object('general', 'Bring heroes', 'rallies', jsonb_build_object(L::text, 'Use Amadeus')));
  perform t.ok('plan saved', (select count(*) from public.fd_assignments where event_id = ev) = 3 and (select count(*) from public.fd_rallies where event_id = ev) = 1);
  perform t.ok('notes saved', (select count(*) from public.fd_notes where event_id = ev) = 2);
  perform t.fails('rally full (size 2)', format($q$select public.fd_save_plan(%L, %L::jsonb, %L::jsonb)$q$, ev,
     jsonb_build_array(jsonb_build_object('leader', L, 'hours', jsonb_build_array(1))),
     jsonb_build_array(jsonb_build_object('reg', P1, 'hour', 1, 'rally', L), jsonb_build_object('reg', P2, 'hour', 1, 'rally', L), jsonb_build_object('reg', P3, 'hour', 1, 'rally', L))), 'fd_rally_full');
  perform t.ok('failed save changed nothing', (select count(*) from public.fd_assignments where event_id = ev) = 3);
  perform t.fails('only-minimum player refused', format($q$select public.fd_save_plan(%L, %L::jsonb, %L::jsonb)$q$, ev,
     jsonb_build_array(jsonb_build_object('leader', L)), jsonb_build_array(jsonb_build_object('reg', PM, 'hour', 1, 'rally', L))), 'fd_not_allowed:m');
  perform t.fails('player without teleport refused', format($q$select public.fd_save_plan(%L, %L::jsonb, %L::jsonb)$q$, ev,
     jsonb_build_array(jsonb_build_object('leader', L)), jsonb_build_array(jsonb_build_object('reg', PN, 'hour', 1, 'rally', L))), 'fd_not_allowed:n');
  perform t.fails('unavailable hour refused', format($q$select public.fd_save_plan(%L, %L::jsonb, %L::jsonb)$q$, ev,
     jsonb_build_array(jsonb_build_object('leader', L)), jsonb_build_array(jsonb_build_object('reg', P2, 'hour', 5, 'rally', L))), 'fd_not_allowed:a');
  perform t.fails('rally not running that hour', format($q$select public.fd_save_plan(%L, %L::jsonb, %L::jsonb)$q$, ev,
     jsonb_build_array(jsonb_build_object('leader', L, 'hours', jsonb_build_array(1))), jsonb_build_array(jsonb_build_object('reg', P1, 'hour', 2, 'rally', L))), 'fd_rally_not_running');
  perform t.fails('leader cannot join own rally', format($q$select public.fd_save_plan(%L, %L::jsonb, %L::jsonb)$q$, ev,
     jsonb_build_array(jsonb_build_object('leader', L)), jsonb_build_array(jsonb_build_object('reg', L, 'hour', 1, 'rally', L))), 'fd_not_allowed:l');
  snap := public.fd_publish(ev);
  perform t.ok('publish: all-the-time player in plan, not in points list', snap::text like '%Pone%' and not (snap -> 'points')::text like '%Pone%');
  perform t.ok('publish: min and no-teleport players in points list', (snap -> 'points')::text like '%Pmin%' and (snap -> 'points')::text like '%Pnotele%');
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000004', 'authenticated');
  perform t.fails('normal user cannot save a plan', format($q$select public.fd_save_plan(%L, '[]'::jsonb, '[]'::jsonb)$q$, ev), 'not_allowed');
  reset role;
end $$;

-- table privileges (006): what the public site and leadership can reach at all
do $$ begin
  perform t.act(null, 'anon');
  perform t.ok('anon can read servers, alliances, events', (select count(*) from public.communities) > 0 and (select count(*) from public.alliances) > 0 and (select count(*) >= 0 from public.events));
  perform t.fails('anon cannot read registrations', 'select id from public.fd_registrations', 'permission denied');
  perform t.fails('anon cannot read memberships', 'select id from public.memberships', 'permission denied');
  reset role;
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  perform t.ok('leadership can read registrations (listed columns)', (select count(*) from (select id, player_name, troops from public.fd_registrations) x) >= 0);
  perform t.fails('leadership can NOT read the edit-key hash', 'select edit_token_hash from public.fd_registrations', 'permission denied');
  perform t.fails('leadership can NOT select * from registrations', 'select * from public.fd_registrations', 'permission denied');
  perform t.fails('leadership cannot insert registrations directly', $q$insert into public.fd_registrations (event_id,player_name,name_key,alliance_id,objective,troops) values (gen_random_uuid(),'Xx','xx',gen_random_uuid(),'max','{}')$q$, 'permission denied');
  reset role;
end $$;
