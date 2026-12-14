-- Run on a scratch Postgres after supabase_stub.sql and the migrations. Prints ok / FAIL lines.
create schema t;
create table t.results (name text, ok boolean, info text);
create function t.ok(p_name text, p_cond boolean, p_info text default '') returns void language sql as
  $$ insert into t.results values (p_name, coalesce(p_cond, false), p_info) $$;
create function t.act(p_uid uuid, p_role text) returns void language plpgsql as $$
begin perform set_config('request.jwt.claim.sub', coalesce(p_uid::text, ''), true); execute format('set local role %I', p_role); end $$;
-- runs a statement and expects it to fail with a message containing p_pattern
create function t.fails(p_name text, p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  begin execute p_sql; perform t.ok(p_name, false, 'did not fail');
  exception when others then perform t.ok(p_name, position(p_pattern in sqlerrm) > 0, sqlerrm); end;
end $$;
create function t.hidden(p_name text, p_table text) returns void language plpgsql as $$
declare n bigint;
begin
  begin execute format('select count(*) from %s', p_table) into n; perform t.ok(p_name, n = 0, n::text);
  exception when others then perform t.ok(p_name, true, sqlerrm); end;
end $$;
grant all on schema t to public; grant all on all tables in schema t to public; grant all on all functions in schema t to public;

-- ------------------------------------------------ data
insert into auth.users (id, email) values
 ('00000000-0000-0000-0000-000000000001','owner@x'),('00000000-0000-0000-0000-000000000002','leader@x'),
 ('00000000-0000-0000-0000-000000000003','val@x'),('00000000-0000-0000-0000-000000000004','nobody@x');
insert into public.communities (id, slug, name) values ('10000000-0000-0000-0000-000000000001','test-comm','Test community');
insert into public.alliances (id, community_id, tag) values
 ('20000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','VAL'),
 ('20000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','ICE');
insert into public.memberships (user_id, community_id, alliance_id, role) values
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001',null,'owner'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001',null,'leader'),
 ('00000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','leader');
insert into auth.users (id, email) values ('00000000-0000-0000-0000-000000000005','pat@x'),('00000000-0000-0000-0000-000000000006','ivy@x'),('00000000-0000-0000-0000-000000000007','pending@x');
insert into public.players (user_id, community_id, alliance_id, name, name_key, status) values
 ('00000000-0000-0000-0000-000000000005','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Pat Val','patval','approved'),
 ('00000000-0000-0000-0000-000000000006','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000002','Ivy Ice','ivyice','approved'),
 ('00000000-0000-0000-0000-000000000007','10000000-0000-0000-0000-000000000001','20000000-0000-0000-0000-000000000001','Penny Pending','pennypending','pending');
insert into public.events (id, community_id, type, name, status, settings) values
 ('30000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','flamedragon','Joint event','open','{"rally_size":2}'),
 ('30000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','flamedragon','Draft event','draft','{}');

-- ------------------------------------------------ anonymous visitor
do $$ begin
  perform t.act(null, 'anon');
  perform t.ok('anon sees community names', (select count(*) from public.communities) = 1);
  perform t.ok('anon sees alliances', (select count(*) from public.alliances) = 2);
  perform t.hidden('player anon cannot read events', 'public.events');
  perform t.hidden('player anon cannot read registrations', 'public.fd_registrations');
  perform t.fails('anon cannot create events', $q$insert into public.events (community_id,type,name) values ('10000000-0000-0000-0000-000000000001','flamedragon','x y')$q$, 'permission denied');
  perform t.hidden('player anon cannot read memberships', 'public.memberships');
  perform t.hidden('player anon cannot read the audit log', 'public.audit_log');
  perform t.fails('anon cannot publish', $q$select public.fd_publish('30000000-0000-0000-0000-000000000001')$q$, 'permission denied');
  reset role;
end $$;

-- ------------------------------------------------ logged in but not leadership
do $$ begin
  perform t.act('00000000-0000-0000-0000-000000000004', 'authenticated');
  perform t.ok('outsider sees no draft event', (select count(*) from public.events where status = 'draft') = 0);
  perform t.ok('outsider sees no registrations', (select count(*) from public.fd_registrations) = 0);
  perform t.fails('outsider cannot insert registrations', $q$insert into public.fd_registrations (event_id,player_name,name_key,alliance_id,hours,teleport,objective,troops) values ('30000000-0000-0000-0000-000000000001','Evil','evil','20000000-0000-0000-0000-000000000001','{1}',true,'max','{"infantry":{"tg":8,"tier":11},"cavalry":{"tg":8,"tier":11},"archer":{"tg":8,"tier":11}}')$q$, 'permission denied');
  perform t.fails('outsider cannot publish', $q$select public.fd_publish('30000000-0000-0000-0000-000000000001')$q$, 'not_allowed');
  reset role;
end $$;

-- ------------------------------------------------ leader of one alliance only (cannot run a joint event)
do $$ begin
  perform t.act('00000000-0000-0000-0000-000000000003', 'authenticated');
  perform t.ok('VAL-only leader manages the joint event (any leader of the server does)', public.can_manage_event('30000000-0000-0000-0000-000000000001'));
  perform t.ok('VAL-only leader sees no registrations', (select count(*) from public.fd_registrations) = 0);
  reset role;
end $$;

-- ------------------------------------------------ community leader
do $$
declare ev constant uuid := '30000000-0000-0000-0000-000000000001'; val constant uuid := '20000000-0000-0000-0000-000000000001'; ice constant uuid := '20000000-0000-0000-0000-000000000002';
        tr constant text := '{"infantry":{"tg":8,"tier":11},"cavalry":{"tg":8,"tier":11},"archer":{"tg":8,"tier":11}}';
        weak constant text := '{"infantry":{"tg":8,"tier":10},"cavalry":{"tg":8,"tier":11},"archer":{"tg":8,"tier":11}}';
        ins text := 'insert into public.fd_registrations (id,event_id,player_name,name_key,alliance_id,avail_all,hours,teleport,objective,troops) values ';
begin
  -- players are created by fd_register (not by leadership), so the test creates them as the database owner
  execute ins || format('(%L,%L,%L,%L,%L,true,%L,false,%L,%L)', '40000000-0000-0000-0000-000000000001', ev, 'Marco', 'marco', val, '{}', 'max', tr) ;
  execute ins || format('(%L,%L,%L,%L,%L,true,%L,false,%L,%L)', '40000000-0000-0000-0000-000000000002', ev, 'Lena', 'lena', ice, '{}', 'max', tr);
  execute ins || format('(%L,%L,%L,%L,%L,false,%L,true,%L,%L)', '40000000-0000-0000-0000-000000000003', ev, 'Kira', 'kira', ice, '{1,2,3,4,5,6}', 'max', tr);
  execute ins || format('(%L,%L,%L,%L,%L,false,%L,true,%L,%L)', '40000000-0000-0000-0000-000000000004', ev, 'Oren', 'oren', val, '{1,2}', 'max', tr);
  execute ins || format('(%L,%L,%L,%L,%L,false,%L,true,%L,%L)', '40000000-0000-0000-0000-000000000005', ev, 'Tamsin', 'tamsin', val, '{1,2}', 'max', weak);
  execute ins || format('(%L,%L,%L,%L,%L,false,%L,false,%L,%L)', '40000000-0000-0000-0000-000000000006', ev, 'Nia', 'nia', val, '{1}', 'max', tr);
  execute ins || format('(%L,%L,%L,%L,%L,false,%L,true,%L,%L)', '40000000-0000-0000-0000-000000000007', ev, 'Mina', 'mina', val, '{}', 'min', tr);
  execute ins || format('(%L,%L,%L,%L,%L,false,%L,true,%L,%L)', '40000000-0000-0000-0000-000000000008', ev, 'Part', 'part', ice, '{2,3}', 'max', tr);
  perform t.act('00000000-0000-0000-0000-000000000002', 'authenticated');
  perform t.ok('leader sees the 8 registrations', (select count(*) from public.fd_registrations) = 8);

  -- registration constraints
  reset role;   -- the data rules (constraints) are tested as the database owner, because leadership cannot insert registrations at all
  perform t.fails('All the time + teleport refused', ins || format('(gen_random_uuid(),%L,%L,%L,%L,true,%L,true,%L,%L)', ev, 'Bad1', 'bad1', val, '{}', 'max', tr), 'violates check');
  perform t.fails('maximum rewards without hours refused', ins || format('(gen_random_uuid(),%L,%L,%L,%L,false,%L,true,%L,%L)', ev, 'Bad2', 'bad2', val, '{}', 'max', tr), 'violates check');
  perform t.fails('invalid troops refused', ins || format('(gen_random_uuid(),%L,%L,%L,%L,false,%L,true,%L,%L)', ev, 'Bad3', 'bad3', val, '{1}', 'max', '{"infantry":{"tg":9,"tier":11}}'), 'violates check');
  perform t.fails('hour 7 refused', ins || format('(gen_random_uuid(),%L,%L,%L,%L,false,%L,true,%L,%L)', ev, 'Bad4', 'bad4', val, '{7}', 'max', tr), 'violates check');
  perform t.fails('duplicate name refused', ins || format('(gen_random_uuid(),%L,%L,%L,%L,false,%L,true,%L,%L)', ev, 'MARCO', 'marco', val, '{1}', 'max', tr), 'duplicate key');
  perform t.fails('name starting with = refused', ins || format('(gen_random_uuid(),%L,%L,%L,%L,false,%L,true,%L,%L)', ev, '=SUM(A1)', 'sum', val, '{1}', 'max', tr), 'violates check');
  perform t.act('00000000-0000-0000-0000-000000000002', 'authenticated');

  -- rallies
  insert into public.fd_rallies (id, event_id, leader_id, rule, sort) values ('50000000-0000-0000-0000-000000000001', ev, '40000000-0000-0000-0000-000000000001', 'any', 1),
                                                                             ('50000000-0000-0000-0000-000000000002', ev, '40000000-0000-0000-0000-000000000002', 'tg8t11', 2);
  perform t.ok('rallies created', (select count(*) from public.fd_rallies) = 2);
  insert into public.fd_assignments (event_id, registration_id, hour, rally_id) values (ev,'40000000-0000-0000-0000-000000000003',1,'50000000-0000-0000-0000-000000000001');
  insert into public.fd_assignments (event_id, registration_id, hour, rally_id) values (ev,'40000000-0000-0000-0000-000000000004',1,'50000000-0000-0000-0000-000000000001');
  perform t.fails('rally capacity enforced', format('insert into public.fd_assignments values (%L,%L,1,%L)', ev,'40000000-0000-0000-0000-000000000005','50000000-0000-0000-0000-000000000001'), 'fd_rally_full');
  insert into public.fd_assignments values (ev,'40000000-0000-0000-0000-000000000005',1,'50000000-0000-0000-0000-000000000002');
  perform t.ok('weaker player allowed in TG8 T11 rally (leadership choice)', true);
  perform t.fails('no teleport -> refused', format('insert into public.fd_assignments values (%L,%L,1,%L)', ev,'40000000-0000-0000-0000-000000000006','50000000-0000-0000-0000-000000000002'), 'fd_not_allowed:n');
  perform t.fails('only minimum -> refused', format('insert into public.fd_assignments values (%L,%L,1,%L)', ev,'40000000-0000-0000-0000-000000000007','50000000-0000-0000-0000-000000000002'), 'fd_not_allowed:m');
  perform t.fails('hour not available -> refused', format('insert into public.fd_assignments values (%L,%L,1,%L)', ev,'40000000-0000-0000-0000-000000000008','50000000-0000-0000-0000-000000000002'), 'fd_not_allowed:a');
  insert into public.fd_assignments values (ev,'40000000-0000-0000-0000-000000000008',2,'50000000-0000-0000-0000-000000000002');
  perform t.ok('partial player without hour 1 allowed as leadership exception', true);
  perform t.fails('leader cannot be a joiner', format('insert into public.fd_assignments values (%L,%L,1,%L)', ev,'40000000-0000-0000-0000-000000000001','50000000-0000-0000-0000-000000000002'), 'fd_not_allowed:l');
  perform t.fails('one rally per hour', format('insert into public.fd_assignments values (%L,%L,1,%L)', ev,'40000000-0000-0000-0000-000000000003','50000000-0000-0000-0000-000000000002'), 'duplicate key');
  perform t.fails('joiner cannot become a leader', format('insert into public.fd_rallies (event_id, leader_id) values (%L,%L)', ev,'40000000-0000-0000-0000-000000000003'), 'fd_leader_is_joiner');
  update public.fd_rallies set hours = '{1}' where id = '50000000-0000-0000-0000-000000000002';
  perform t.fails('rally not running that hour', format('insert into public.fd_assignments values (%L,%L,2,%L)', ev,'40000000-0000-0000-0000-000000000004','50000000-0000-0000-0000-000000000002'), 'fd_rally_not_running');
  update public.fd_rallies set hours = '{1,2,3,4,5,6}' where id = '50000000-0000-0000-0000-000000000002';

  -- notes
  insert into public.fd_notes (event_id, rally_id, body) values (ev, null, 'Join with full troops.'), (ev, '50000000-0000-0000-0000-000000000001', 'Heroes: Amadeus');
  perform t.fails('second general note refused', format('insert into public.fd_notes (event_id, rally_id, body) values (%L, null, %L)', ev, 'again'), 'duplicate key');
  perform t.fails('note over 400 chars refused', format('insert into public.fd_notes (event_id, rally_id, body) values (%L, %L, %L)', ev, '50000000-0000-0000-0000-000000000002', repeat('x', 401)), 'violates check');

  -- publish
  declare snap jsonb; begin
    snap := public.fd_publish(ev);
    perform t.ok('snapshot has 2 rallies', jsonb_array_length(snap -> 'rallies') = 2);
    perform t.ok('snapshot hour 1 / Marco rally has Kira and Oren', jsonb_array_length(snap -> 'plan' -> '1' -> '50000000-0000-0000-0000-000000000001') = 2);
    perform t.ok('points: Nia (n) and Mina (p)', (select array_agg(x ->> 'n' || ':' || (x ->> 'why') order by x ->> 'n') from jsonb_array_elements(snap -> 'points') x) @> array['Mina:p','Nia:n']);
    perform t.ok('snapshot contains no troops / power', position('troops' in snap::text) = 0 and position('power' in snap::text) = 0);
    perform t.ok('event status is published', (select status from public.events where id = ev) = 'published');
  end;
  reset role;
end $$;

-- ------------------------------------------------ players after publish
do $$ begin
  perform t.act(null, 'anon');
  perform t.hidden('player anon cannot read the published plan', 'public.fd_published');
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000005', 'authenticated');
  perform t.ok('approved player reads the published plan', (select count(*) from public.fd_published) = 1);
  perform t.ok('approved player reads the notes', (select count(*) from public.fd_notes) = 2);
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000007', 'authenticated');
  perform t.ok('pending player reads no plan', (select count(*) from public.fd_published) = 0);
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000005', 'authenticated');
  perform t.hidden('player anon still cannot read registrations', 'public.fd_registrations');
  perform t.hidden('player anon cannot read assignments', 'public.fd_assignments');
  reset role;
end $$;

-- ------------------------------------------------ unpublish, memberships, audit
do $$ begin
  perform t.act('00000000-0000-0000-0000-000000000002', 'authenticated');
  perform public.fd_unpublish('30000000-0000-0000-0000-000000000001');
  perform t.fails('leader cannot add leadership members', $q$insert into public.memberships (user_id, community_id, role) values ('00000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','owner')$q$, 'row-level security');
  perform t.ok('leader cannot read the audit log', (select count(*) from public.audit_log) = 0);
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000005', 'authenticated');
  perform t.ok('after unpublish anon sees no plan', (select count(*) from public.fd_published) = 0);
  perform t.ok('after unpublish anon sees no notes', (select count(*) from public.fd_notes) = 0);
  reset role;
  perform t.act('00000000-0000-0000-0000-000000000001', 'authenticated');
  insert into public.memberships (user_id, community_id, role) values ('00000000-0000-0000-0000-000000000004','10000000-0000-0000-0000-000000000001','leader');
  perform t.ok('owner can add leadership', true);
  perform t.ok('owner reads the audit log (publish + unpublish)', (select count(*) from public.audit_log) = 2);
  reset role;
end $$;

