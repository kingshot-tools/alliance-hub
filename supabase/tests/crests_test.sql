-- Crest tests. Runs after kvk_test.sql.
do $$ declare cid uuid; val uuid; ice uuid; r jsonb; img text := 'data:image/png;base64,iVBORw0KGgo='; begin
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  r := public.create_server(6262, 'Server 6262', array['VAL','ICE'], null); cid := (r ->> 'community_id')::uuid;
  select id into val from public.alliances where community_id = cid and tag = 'VAL';
  select id into ice from public.alliances where community_id = cid and tag = 'ICE';
  reset role;
  insert into auth.users (id, email) values ('00000000-0000-0000-0000-0000000000e1', 'crest-val@x'), ('00000000-0000-0000-0000-0000000000e2', 'crest-player@x');
  insert into public.memberships (user_id, community_id, alliance_id, role) values ('00000000-0000-0000-0000-0000000000e1', cid, val, 'leader');
  insert into public.players (user_id, community_id, alliance_id, name, name_key, status) values ('00000000-0000-0000-0000-0000000000e2', cid, ice, 'Crest Pl', 'crestpl', 'approved');

  perform t.act('00000000-0000-0000-0000-0000000000e1', 'authenticated');
  perform t.ok('VAL leader sets the VAL crest', (public.crest_set(cid, val, img) ->> 'ok')::boolean);
  perform t.ok('crest is stored', (select crest from public.alliances where id = val) = img);
  perform t.ok('VAL leader cannot set the ICE crest', (public.crest_set(cid, ice, img) ->> 'error') = 'not_allowed');
  perform t.ok('VAL leader cannot set the server crest', (public.crest_set(cid, null, img) ->> 'error') = 'not_allowed');
  perform t.ok('not an image refused', (public.crest_set(cid, val, 'data:text/html;base64,PHNjcmlwdD4=') ->> 'error') = 'bad_image');
  perform t.ok('script-like text refused', (public.crest_set(cid, val, 'javascript:alert(1)') ->> 'error') = 'bad_image');
  perform t.ok('too big refused', (public.crest_set(cid, val, 'data:image/png;base64,' || repeat('A', 61000)) ->> 'error') = 'bad_image');
  update public.alliances set crest = img where id = ice;
  perform t.ok('direct update of another alliance crest changes nothing', (select crest from public.alliances where id = ice) is null);
  perform t.ok('an alliance of another server is refused', (public.crest_set(cid, '20000000-0000-0000-0000-000000000001', img) ->> 'error') = 'not_allowed');
  r := public.crest_set(cid, val, '');
  perform t.ok('leader removes the crest', (r ->> 'ok')::boolean and (select crest from public.alliances where id = val) is null);
  reset role;
  perform t.act('00000000-0000-0000-0000-0000000000e2', 'authenticated');
  perform t.ok('a player cannot set a crest', (public.crest_set(cid, ice, img) ->> 'error') = 'not_allowed');
  reset role;
  perform t.act('00000000-0000-0000-0000-0000000000aa', 'authenticated');
  perform t.ok('admin sets the server crest', (public.crest_set(cid, null, img) ->> 'ok')::boolean);
  perform t.ok('admin sets the ICE crest', (public.crest_set(cid, ice, img) ->> 'ok')::boolean);
  reset role;
  perform t.act(null, 'anon');
  perform t.ok('anyone reads the crests (register screen)', (select crest from public.alliances where id = ice) = img and (select crest from public.communities where id = cid) = img);
  reset role;
end $$;
