# Database (Supabase)
SQL files for the database go in `migrations/`, numbered in the order they must run
(`001_...sql`, `002_...sql`). They are first run on the DEV project, tested, and only then on PROD.
Nothing secret is stored here.
