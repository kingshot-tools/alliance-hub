# Database: how it is organised

**community** = a group of cooperating alliances (for example VAL + ICE). Another server = another community.
**alliances** belong to a community. **memberships** = leadership (role `owner` or `leader`; with an alliance = only that alliance).
**events** = one row per event (type `flamedragon` for now). Joint events have no alliance; leaders of the whole community run them.

Flamedragon tables: `fd_registrations`, `fd_rallies`, `fd_assignments`, `fd_notes`, `fd_published`.

## Rules that the database enforces by itself
- a player is in one rally at a time; a rally never has more players than `rally_size` (event setting, default 8)
- players not available at teleport time, "Only for Minimum" players, leaders and players not available that hour can never be placed
- a weaker player in a "TG8 T11 only" rally IS allowed (leadership choice); so is a partial player without hour 1
- "All the time" and "Teleport time" cannot be combined; "Maximum Rewards" needs at least one hour
- notes are at most 400 characters; names cannot start with = + @ -

## Who can see what
- everybody: community and alliance names, events that are not drafts, the PUBLISHED plan and its notes
- leadership of that community: registrations, rallies, assignments, notes, drafts
- owners: leadership members and the audit log
- players never write to the tables directly: they call `fd_register()` (migration 003), which checks the form and limits spam: hidden trap field, minimum fill time (1.2 s), at most 6 tries per name and 30 per visitor in 10 minutes, 120 per minute for the whole event, 40 new names per 10 minutes, 600 players maximum
- changing a registration needs the secret edit token the browser received at the first registration; a name that is taken without the token is refused (leadership can still edit in the leadership screens)

## Putting it on the DEV project (Supabase dashboard)
1. Open the DEV project, then **SQL Editor** (left menu) > **New query**.
2. Paste the whole of `migrations/001_core.sql`, click **Run**. It should say "Success. No rows returned".
3. New query, paste `migrations/002_flamedragon.sql`, **Run**.
3b. New query, paste `migrations/003_flamedragon_register.sql`, **Run**.
4. **Authentication > Users > Add user > Create new user**: your email and a password (tick "Auto confirm user").
5. New query, paste `seed_dev.sql`, replace `YOUR_EMAIL_HERE` with that email, **Run**. The last line shows you as `owner`.
6. **Table Editor** should now list the tables, each marked with RLS enabled.
Do NOT do this on PROD yet.

## 004 servers
`communities.server_number`, `platform_admins`, `event_types`, `create_server(number, name, alliances[], owner_email)` (admin only). Platform admins pass `is_owner` / `can_manage` for every community. Tests: `supabase/tests/servers_test.sql`.

## 006 grants
Supabase projects do not give tables to the public roles automatically. 006 states exactly what `anon` (public site) and `authenticated` (leadership) may touch; row level security still decides which rows.
Leadership can read registrations only through an explicit column list that leaves out `edit_token_hash`. The test setup (`supabase_stub.sql`) no longer hands out default privileges, so a missing grant fails the tests.
Order to run on a new project: 001, 002, 003, 004, 005, 006 (then `seed_admin.sql`, and on dev `seed_dev_event.sql`).
