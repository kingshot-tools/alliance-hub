-- 026_bear_flags.sql : (1) the private Bear Hunt log of a player, (2) small per-account flags (tour seen, "what's new" seen). Re-runnable.

-- Bear Hunt log: only the player who wrote a hunt can read or change it. Leadership, owners and platform admins have no policy here, so they see nothing.
create table if not exists public.bear_hunts (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users(id) on delete cascade default auth.uid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  hunt_on      date not null check (hunt_on between date '2024-01-01' and current_date + 1),
  total        bigint not null check (total between 0 and 9000000000000),
  heroes       text[] not null default '{}' check (cardinality(heroes) <= 5),
  note         text check (char_length(note) <= 200),
  rallies      jsonb not null default '[]'::jsonb check (jsonb_typeof(rallies) = 'array' and jsonb_array_length(rallies) <= 12 and pg_column_size(rallies) <= 4000),
  created_at   timestamptz not null default now()
);
create index if not exists bear_hunts_user_idx on public.bear_hunts (user_id, community_id, hunt_on);
alter table public.bear_hunts enable row level security;
drop policy if exists bear_own on public.bear_hunts;
create policy bear_own on public.bear_hunts for all to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()) and public.hub_member_of(community_id));
revoke all on public.bear_hunts from anon, public;
grant select, insert, update, delete on public.bear_hunts to authenticated;
-- at most 500 hunts per account
create or replace function public.bear_cap() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.bear_hunts where user_id = new.user_id) >= 500 then raise exception 'too many hunts' using errcode = '54000'; end if;
  return new;
end $$;
drop trigger if exists bear_cap_t on public.bear_hunts;
create trigger bear_cap_t before insert on public.bear_hunts for each row execute function public.bear_cap();

-- small flags per account ("tour:569", "wn:1.1")
create table if not exists public.hub_flags (
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  key     text not null check (key ~ '^[a-z]{1,8}:[A-Za-z0-9._-]{1,24}$'),
  set_at  timestamptz not null default now(),
  primary key (user_id, key)
);
alter table public.hub_flags enable row level security;
drop policy if exists flags_own on public.hub_flags;
create policy flags_own on public.hub_flags for all to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.hub_flags from anon, public;
grant select, insert, delete on public.hub_flags to authenticated;
notify pgrst, 'reload schema';
