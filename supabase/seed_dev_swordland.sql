-- DEV ONLY. Creates an open Swordland event for alliance VAL on the test server (999), so you can try the sign-up page.
-- Run after migration 007. (The leadership screen will create these weekly events for you later.)
insert into events (community_id, alliance_id, type, name, status, opens_at, closes_at, settings)
select c.id, a.id, 'swordland', 'Swordland test week', 'open', now() - interval '1 hour', now() + interval '7 days',
       '{"types":["Summit","Showdown"],"hours":["12:00","20:00"]}'::jsonb
from communities c join alliances a on a.community_id = c.id and a.tag = 'VAL'
where c.server_number = 999
  and not exists (select 1 from events e where e.community_id = c.id and e.type = 'swordland' and e.name = 'Swordland test week');
select id, name, status from events where type = 'swordland';
