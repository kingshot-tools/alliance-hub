# Working with branches (GitHub Desktop)

**main** = the live site (PROD database). **dev** = where new things are tried (DEV database).
Players only ever see what is on main.

## Everyday flow
1. In GitHub Desktop choose **Current branch → dev** (or create a feature branch from dev: **New branch**, based on dev).
2. Put the new files in the folder (or let Claude's zip overwrite them), then look at **Changes**.
3. Write a short summary, click **Commit to dev**, then **Push origin**.
4. Wait about a minute and test at `https://kingshot-tools.github.io/alliance-hub/dev/`.
5. When it works: on github.com open **Pull requests → New pull request**, base = main, compare = dev, **Create**, then **Merge**.
6. About a minute later the live site shows the change.

## Rules
- Never put a secret / service_role key in any file. The publishable key in `config.*.js` is public by design.
- Do not edit main directly (after the first commit, main is protected and needs a pull request).
- Database changes: SQL files in `supabase/migrations`, run first on the DEV project.
