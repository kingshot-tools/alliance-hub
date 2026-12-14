-- servers + platform admin tests (run after rules_test.sql in run_tests.sh)
insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000aa','admin@x'),('00000000-0000-0000-0000-0000000000bb','lead657@x');
insert into public.platform_admins values ('00000000-0000-0000-0000-0000000000aa');
do $$ declare r jsonb; c657 uuid; c569 uuid; begin
  perform t.act('00000000-0000-0000-0000-000000000004', 'authenticated');
  perform t.ok('normal user cannot create a server', (public.create_server(1, 'Server 1', array['AA'], null) ->> 'error') = 'not_admin');
  perform t.act(null, 'anon');
  perform t.fails('anon cannot call create_server', $q$select public.create_server(2,'Server 2',array['AA'],null)$q$, 'permission denied');
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  r := public.create_server(569, 'Server 569', array['val','ICE'], 'admin@x');
  perform t.ok('admin creates server 569', (r ->> 'ok')::boolean, r::text);
  c569 := (r ->> 'community_id')::uuid;
  r := public.create_server(657, 'Server 657', array['AAA','BBB'], 'lead657@x');
  perform t.ok('admin creates server 657', (r ->> 'ok')::boolean, r::text);
  c657 := (r ->> 'community_id')::uuid;
  perform t.ok('duplicate number refused', (public.create_server(657, 'Again', array['AAA'], null) ->> 'error') = 'server_exists');
  perform t.ok('bad number refused', (public.create_server(0, 'Zero', array['AAA'], null) ->> 'error') = 'bad_number');
  perform t.ok('no alliances refused', (public.create_server(700, 'Seven', array[]::text[], null) ->> 'error') = 'bad_alliances');
  perform t.ok('duplicate alliance tags refused', (public.create_server(701, 'Seven', array['AA','aa'], null) ->> 'error') = 'bad_alliances');
  perform t.ok('unknown owner email refused', (public.create_server(702, 'Seven', array['AA'], 'ghost@x') ->> 'error') = 'no_user');
  perform t.ok('alliance tags stored upper case', exists (select 1 from public.alliances where community_id = c569 and tag = 'VAL'));
  perform t.ok('new server has a draft event of every type', (select count(*) from public.events where community_id = c657 and status = 'draft') = (select count(*) from public.event_types where auto_create));
  perform t.ok('admin can manage any server', public.can_manage(c657, null) and public.is_owner(c569));
  reset role;
  -- the owner of 657 only sees / manages 657
  perform t.act('00000000-0000-0000-0000-0000000000bb', 'authenticated');
  perform t.ok('server 657 owner manages 657', public.can_manage(c657, null));
  perform t.ok('server 657 owner cannot manage 569', not public.can_manage(c569, null) and not public.is_owner(c569));
  perform t.ok('server 657 owner sees draft events of 657 only', (select count(*) from public.events where status = 'draft' and community_id = c657) = 1
        and (select count(*) from public.events where status = 'draft' and community_id = c569) = 0);
  perform t.ok('server 657 owner sees no memberships of 569', (select count(*) from public.memberships where community_id = c569) = 0);
  perform t.fails('server 657 owner cannot add an event to 569', format($q$insert into public.events (community_id,type,name) values (%L,'flamedragon','Sneaky')$q$, c569), 'row-level security');
  perform t.fails('server 657 owner cannot make themselves admin', $q$insert into public.platform_admins values ('00000000-0000-0000-0000-0000000000bb')$q$, 'permission denied');
  reset role;
  perform t.act(null, 'anon');
  perform t.ok('anon finds a server by number', (select count(*) from public.communities where server_number = 657) = 1);
  perform t.ok('anon sees no draft events of new servers', (select count(*) from public.events where community_id in (c569, c657)) = 0);
  perform t.fails('anon cannot read platform_admins', 'select * from public.platform_admins', 'permission denied');
  reset role;
end $$;
