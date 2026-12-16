-- Player registration: validation, spam protection and edit tokens. Runs after rules_test.sql (uses its t schema).
insert into public.events (id, community_id, type, name, status, settings, opens_at, closes_at) values
 ('31000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','flamedragon','Reg event','open','{}', now() - interval '1 day', now() + interval '1 day'),
 ('31000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000001','flamedragon','Not yet','open','{}', now() + interval '1 day', null),
 ('31000000-0000-0000-0000-000000000003','10000000-0000-0000-0000-000000000001','flamedragon','Shut','closed','{}', null, null);

do $$
declare ev constant uuid := '31000000-0000-0000-0000-000000000001'; tr constant jsonb := '{"infantry":{"tg":8,"tier":11},"cavalry":{"tg":7,"tier":10},"archer":{"tg":0,"tier":9}}';
        r jsonb; tok text; i int; ok_count int := 0;
begin
  perform t.act('00000000-0000-0000-0000-000000000005', 'authenticated');
  perform set_config('request.headers', '{"x-forwarded-for":"9.9.9.9, 10.0.0.1"}', true);
  r := public.fd_register(ev, 'Ravenmoor', 'val', '{"all":false,"hours":[1,3,3]}', true, 'max', tr, null, '', 3000);
  perform t.ok('registration works for anon', (r ->> 'ok')::boolean and length(r ->> 'token') >= 32, r::text);
  tok := r ->> 'token';
  reset role;
  perform t.ok('saved: hours deduplicated, alliance matched case-insensitively', (select hours = '{1,3}' and teleport and objective = 'max' from public.fd_registrations where name_key = 'ravenmoor'));
  perform t.ok('token stored only as a hash', (select edit_token_hash <> tok and length(edit_token_hash) = 64 from public.fd_registrations where name_key = 'ravenmoor'));
  perform t.act('00000000-0000-0000-0000-000000000005', 'authenticated');
  perform t.ok('same name without token refused', (public.fd_register(ev, 'RAVENMOOR', 'VAL', '{"all":true}', false, 'max', tr, null, '', 3000) ->> 'error') = 'name_taken');
  perform t.ok('same name with wrong token refused', (public.fd_register(ev, 'Ravenmoor', 'VAL', '{"all":true}', false, 'max', tr, 'nope', '', 3000) ->> 'error') = 'name_taken');
  r := public.fd_register(ev, 'Ravenmoor', 'ICE', '{"all":true}', true, 'max', tr, tok, '', 3000);
  perform t.ok('same name with the right token updates', (r ->> 'ok')::boolean and (r ->> 'updated')::boolean, r::text);
  reset role;
  perform t.ok('update applied; All the time clears teleport and hours', (select avail_all and not teleport and hours = '{}' and alliance_id = '20000000-0000-0000-0000-000000000002' from public.fd_registrations where name_key = 'ravenmoor'));
  perform t.act('00000000-0000-0000-0000-000000000005', 'authenticated');
  perform t.ok('my registration readable with token', (public.fd_my_registration(ev, 'ravenmoor', tok) ->> 'alliance') = 'ICE');
  perform t.ok('my registration not readable without token', (public.fd_my_registration(ev, 'ravenmoor', 'bad') ->> 'error') = 'not_found');
  perform t.fails('token hash column is not readable through the API', 'select edit_token_hash from public.fd_registrations', 'permission denied');
  perform t.fails('registrations table still closed to anon', 'select * from public.fd_registrations', 'permission denied');

  -- validation
  perform t.ok('too fast refused', (public.fd_register(ev, 'Quick', 'VAL', '{"hours":[1]}', true, 'max', tr, null, '', 200) ->> 'error') = 'too_fast');
  perform t.ok('honeypot: looks fine, writes nothing', (public.fd_register(ev, 'Robot', 'VAL', '{"hours":[1]}', true, 'max', tr, null, 'http://spam', 3000) ->> 'ok')::boolean);
  perform t.ok('bad names refused', (select bool_and((public.fd_register(ev, n, 'VAL', '{"hours":[1]}', true, 'max', tr, null, '', 3000) ->> 'error') = 'bad_name')
       from unnest(array['=SUM(A1)', '+cmd', 'a', 'www.spam.com', 'bad<name', repeat('x', 31), '  ', '---']) n));
  perform t.ok('unknown alliance refused', (public.fd_register(ev, 'Zoe', 'XYZ', '{"hours":[1]}', true, 'max', tr, null, '', 3000) ->> 'error') = 'bad_alliance');
  perform t.ok('objective required', (public.fd_register(ev, 'Zoe', 'VAL', '{"hours":[1]}', true, null, tr, null, '', 3000) ->> 'error') = 'no_objective');
  perform t.ok('maximum without hours refused', (public.fd_register(ev, 'Zoe', 'VAL', '{"hours":[]}', true, 'max', tr, null, '', 3000) ->> 'error') = 'no_avail');
  perform t.ok('hour 9 refused', (public.fd_register(ev, 'Zoe', 'VAL', '{"hours":[9]}', true, 'max', tr, null, '', 3000) ->> 'error') = 'no_avail');
  perform t.ok('bad troops refused', (public.fd_register(ev, 'Zoe', 'VAL', '{"hours":[1]}', true, 'max', '{"infantry":{"tg":9,"tier":11}}', null, '', 3000) ->> 'error') = 'bad_troops');
  perform t.ok('minimum without hours accepted', (public.fd_register(ev, 'Mini', 'VAL', '{"hours":[]}', false, 'min', tr, null, '', 3000) ->> 'ok')::boolean);
  perform t.ok('event not open yet refused', (public.fd_register('31000000-0000-0000-0000-000000000002', 'Zoe', 'VAL', '{"hours":[1]}', true, 'max', tr, null, '', 3000) ->> 'error') = 'closed');
  perform t.ok('closed event refused', (public.fd_register('31000000-0000-0000-0000-000000000003', 'Zoe', 'VAL', '{"hours":[1]}', true, 'max', tr, null, '', 3000) ->> 'error') = 'closed');
  reset role;
  perform t.ok('robot and bad attempts wrote nothing', (select count(*) from public.fd_registrations where event_id = ev) = 2, (select count(*)::text from public.fd_registrations where event_id = ev));

  -- spam limits: the same visitor (same IP) hits the per-visitor limit; a different IP is not affected
  perform t.act('00000000-0000-0000-0000-000000000005', 'authenticated');
  for i in 1..40 loop
    r := public.fd_register(ev, 'Spam' || i, 'VAL', '{"hours":[1]}', true, 'max', tr, null, '', 3000);
    if (r ->> 'ok')::boolean then ok_count := ok_count + 1; end if;
  end loop;
  perform t.ok('one visitor is stopped long before 40 attempts (limit 30 per 10 minutes, earlier calls count too)', ok_count between 1 and 29, ok_count::text);
  perform t.ok('that visitor is told "busy"', (public.fd_register(ev, 'SpamAfter', 'VAL', '{"hours":[1]}', true, 'max', tr, null, '', 3000) ->> 'error') = 'busy');
  perform set_config('request.headers', '{"x-forwarded-for":"8.8.8.8"}', true);
  perform t.ok('another visitor still works', (public.fd_register(ev, 'Other', 'VAL', '{"hours":[1]}', true, 'max', tr, null, '', 3000) ->> 'ok')::boolean);
  for i in 1..8 loop r := public.fd_register(ev, 'Hammer', 'VAL', '{"hours":[1]}', true, 'max', tr, null, '', 3000); end loop;
  perform t.ok('hammering one name is limited', (r ->> 'error') = 'busy');
  reset role;
  perform t.ok('rate table is closed to anon', has_table_privilege('anon', 'public.fd_rate', 'select') = false);
end $$;
