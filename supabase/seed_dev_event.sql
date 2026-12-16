-- DEV ONLY. Creates one open Flamedragon event in the test community so you can try the registration page.
-- Run in Supabase (dev project) > SQL Editor, after migrations 001-003 and seed_dev.sql.
insert into events (community_id, type, name, status, opens_at, closes_at)
select id, 'flamedragon', 'Flamedragon test', 'open', now() - interval '1 hour', now() + interval '7 days'
from communities where slug = 'test-community'
and not exists (select 1 from events e where e.community_id = communities.id and e.name = 'Flamedragon test');
select id, name, status, closes_at from events where name = 'Flamedragon test';
