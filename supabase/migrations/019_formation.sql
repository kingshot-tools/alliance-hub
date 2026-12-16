-- Formation test: private tests of a player (troop ratio, 3 heroes, 5 to 10 runs). Nobody but the player can read them.
-- Leadership can only see HOW MANY tests a player has done (fm_counts), never what is in them. Re-runnable.
create or replace function public.fm_valid_runs(r jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
declare x jsonb;
begin
  if r is null or jsonb_typeof(r) <> 'array' or jsonb_array_length(r) not between 5 and 10 then return false; end if;
  for x in select * from jsonb_array_elements(r) loop
    if jsonb_typeof(x) <> 'array' or jsonb_array_length(x) <> 2 or jsonb_typeof(x -> 0) <> 'number' or jsonb_typeof(x -> 1) <> 'number' then return false; end if;
    if (x ->> 0)::numeric not between 0 and 100000000 or (x ->> 1)::numeric not between 0 and 100000000 or (x ->> 0)::numeric <> floor((x ->> 0)::numeric) or (x ->> 1)::numeric <> floor((x ->> 1)::numeric) then return false; end if;
  end loop;
  return true;
end $$;

create table if not exists public.fm_tests (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null default auth.uid() references auth.users(id) on delete cascade,
  community_id uuid not null references public.communities(id) on delete cascade,
  inf          smallint not null check (inf between 0 and 100),
  cav          smallint not null check (cav between 0 and 100),
  arc          smallint not null check (arc between 0 and 100),
  heroes       text[] not null check (cardinality(heroes) = 3 and char_length(heroes[1]) between 1 and 24 and char_length(heroes[2]) between 1 and 24 and char_length(heroes[3]) between 1 and 24),
  opponent     text not null default '' check (char_length(opponent) <= 40),
  note         text not null default '' check (char_length(note) <= 80),
  runs         jsonb not null check (public.fm_valid_runs(runs)),
  created_at   timestamptz not null default now(),
  check (inf + cav + arc = 100)
);
create index if not exists fm_tests_user_idx on public.fm_tests (user_id, community_id, created_at desc);
create or replace function public.fm_limit() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.fm_tests where user_id = new.user_id and community_id = new.community_id) >= 100 then raise exception 'too_many_tests' using errcode = '23514'; end if;
  return new;
end $$;
drop trigger if exists fm_limit on public.fm_tests;
create trigger fm_limit before insert on public.fm_tests for each row execute function public.fm_limit();

alter table public.fm_tests enable row level security;
drop policy if exists fm_own_read on public.fm_tests; drop policy if exists fm_own_insert on public.fm_tests; drop policy if exists fm_own_delete on public.fm_tests; drop policy if exists fm_own_update on public.fm_tests;
create policy fm_own_read on public.fm_tests for select to authenticated using (user_id = (select auth.uid()));
create policy fm_own_insert on public.fm_tests for insert to authenticated with check (user_id = (select auth.uid()) and public.hub_member_of(community_id));
create policy fm_own_delete on public.fm_tests for delete to authenticated using (user_id = (select auth.uid()));
-- a player can correct his own test (only the content, never the owner or the server)
create policy fm_own_update on public.fm_tests for update to authenticated using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
revoke all on public.fm_tests from anon, authenticated;
grant select, insert, delete on public.fm_tests to authenticated;
grant update (inf, cav, arc, heroes, opponent, note, runs) on public.fm_tests to authenticated;

-- leadership: how many tests each player of the alliances it manages has done (a number only)
create or replace function public.fm_counts(p_community uuid) returns table (player_id uuid, tests bigint)
language sql stable security definer set search_path = '' as $$
  select p.id, (select count(*) from public.fm_tests f where f.user_id = p.user_id and f.community_id = p.community_id)
  from public.players p where p.community_id = p_community and p.status = 'approved' and public.can_manage(p_community, p.alliance_id)
$$;
revoke all on function public.fm_counts(uuid) from public, anon; grant execute on function public.fm_counts(uuid) to authenticated;
notify pgrst, 'reload schema';
