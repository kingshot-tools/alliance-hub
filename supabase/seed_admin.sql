-- Run ONCE on each Supabase project (dev first) after migration 004 and after creating your user
-- (Authentication > Users > Add user). Replace YOUR_EMAIL_HERE, then Run. This makes you the platform admin.
insert into public.platform_admins (user_id)
  select id from auth.users where email = 'YOUR_EMAIL_HERE' on conflict do nothing;
-- also give the test community a server number so the site can find it at #/999/
update public.communities set server_number = 999 where slug = 'test-community' and server_number is null;
select u.email, 'platform admin' as role from public.platform_admins p join auth.users u on u.id = p.user_id;
