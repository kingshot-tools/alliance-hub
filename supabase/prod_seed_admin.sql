-- PROD, run ONCE after prod_all_migrations.sql and after creating your user (Authentication > Users > Add user, tick "Auto Confirm User").
-- Replace YOUR_EMAIL_HERE with that user's email, then Run. This makes the account platform admin (the only one that can create servers).
insert into public.platform_admins (user_id)
  select id from auth.users where email = 'YOUR_EMAIL_HERE' on conflict do nothing;
select u.email, 'platform admin' as role from public.platform_admins p join auth.users u on u.id = p.user_id;
-- Check that the slate is clean: every count below must be 0 except platform_admins = 1
select (select count(*) from public.communities) as servers, (select count(*) from public.alliances) as alliances, (select count(*) from public.players) as players,
       (select count(*) from public.events) as events, (select count(*) from public.memberships) as leaders, (select count(*) from public.platform_admins) as platform_admins;
