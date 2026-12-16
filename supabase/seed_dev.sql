-- Run ONCE on the DEV project after 001 and 002, and after creating your user (Authentication -> Users -> Add user).
-- 1) Replace YOUR_EMAIL_HERE below with the email of that user.  2) Run.
-- This creates a test community with two alliances and makes you its owner.
insert into public.communities (slug, name) values ('test-community', 'Test community') on conflict (slug) do nothing;
insert into public.alliances (community_id, tag, name)
  select c.id, a.tag, a.name from public.communities c, (values ('VAL', 'Valhalla'), ('ICE', 'Ice')) as a(tag, name)
  where c.slug = 'test-community' on conflict (community_id, tag) do nothing;
insert into public.memberships (user_id, community_id, role)
  select u.id, c.id, 'owner' from auth.users u, public.communities c
  where u.email = 'YOUR_EMAIL_HERE' and c.slug = 'test-community' on conflict do nothing;
select u.email, m.role, c.slug from public.memberships m join auth.users u on u.id = m.user_id join public.communities c on c.id = m.community_id;
