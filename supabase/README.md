# Database (Supabase)
- `migrations/` : SQL files, numbered in the order they must run. Run on DEV first, test, then PROD.
- `tests/` : a test of the rules and security on a scratch Postgres (`run_tests.sh`). Never run it on Supabase.
- `seed_dev.sql` : creates a test community and makes you its owner (DEV only).
- Details and step-by-step: `../docs/DATABASE.md`.
Nothing secret is stored here.
