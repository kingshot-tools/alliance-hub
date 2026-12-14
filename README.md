# Alliance Hub
One site for alliances: sign-ups, event plans and leadership tools (phones and desktop).

- Live: https://kingshot-tools.github.io/alliance-hub/
- Test: https://kingshot-tools.github.io/alliance-hub/dev/
- Working with branches: [docs/WORKFLOW.md](docs/WORKFLOW.md)

Status: starting structure. The page only checks the setup (environment and database connection).

## Registration page (Flamedragon)
Open `#/` for the events list and `#/e/<event id>` to register. Works on phone and PC, 7 languages (Arabic is right-to-left), light/dark.
All spam checks and rules run in the database (`fd_register`); the page only sends the form.
To try it on dev: run `supabase/migrations/003_flamedragon_register.sql`, then `supabase/seed_dev_event.sql`.

## Servers (migration 004)
Each game server is one community with a `server_number`. Players open `#/<number>/` (for example `#/657/`) and only see that server.
You (platform admin) create servers at `#/admin`; every new server gets one draft event of each type in `event_types`.
Setup per Supabase project: run `004_servers.sql`, then `seed_admin.sql` (after replacing YOUR_EMAIL_HERE).
To add a new module later (Swordland, KvK...), add a row to `event_types` so every new server gets it.

## Leadership screens (migration 005)
`#/<server>/lead` : log in, list events. `#/<server>/lead/<event>` : Registration (dates, open/close now, player link), Players (search, delete), Plan (rally leaders, generate, move players by tapping or dragging, checks, notes, save, publish).
Players see the published plan at `#/<server>/p/<event>`. The leadership screens are English only; the player pages have 7 languages.
Run `005_flamedragon_plan.sql` after 004 (it also fixes "All the time" players being treated as not available at teleport time).

### Plan screen on a PC
From 1100 px wide the plan tab shows a table (rows = hours 1-6, columns = rally leaders) with the reserve, "not placed" list and checks in a side panel. Click a player then "Move here" in a cell, or drag. Click an hour row to see that hour's reserve. Below 1100 px (phones) it shows the card view of one hour.

## Swordland (migration 007) - part 1: sign-up
Each week is one event (type `swordland`, for one alliance). Players answer at `#/<server>/e/<event>`: legion 1/2 (or not present), teleports, optional squad power; power is kept private. `supabase/seed_dev_swordland.sql` creates a test week on server 999.
Coming next: leadership screens (power, teams, buildings, plan, publish) and the player plan page.
