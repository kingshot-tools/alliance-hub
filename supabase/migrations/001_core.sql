-- 001_core.sql : communities, alliances, leadership memberships, events, audit log.
-- A "community" is a group of cooperating alliances (for example VAL + ICE on your server).
-- Another server or group of alliances is simply another community: nothing in the code is hardcoded to VAL / ICE.

create table public.communities (
  id          uuid primary key default gen_random_uuid(),
  slug        text not null unique check (slug ~ '^[a-z0-9-]{2,40}$'),
  name        text not null check (char_length(name) between 2 and 60),
  settings    jsonb not null default '{}'::jsonb,        -- languages, modules switched on, colours ...
  created_at  timestamptz not null default now()
);

create table public.alliances (
  id            uuid primary key default gen_random_uuid(),
  community_id  uuid not null references public.communities(id) on delete cascade,
  tag           text not null check (char_length(tag) between 2 and 8),     -- e.g. VAL
  name          text,
  created_at    timestamptz not null default now(),
  unique (community_id, tag)
);

-- Leadership. role 'owner' = manages everything in the community (including who is leadership).
-- role 'leader' = runs events. alliance_id null = all alliances of the community, otherwise only that alliance.
create table public.memberships (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users(id) on delete cascade,
  community_id  uuid not null references public.communities(id) on delete cascade,
  alliance_id   uuid references public.alliances(id) on delete cascade,
  role          text not null check (role in ('owner', 'leader')),
  created_at    timestamptz not null default now(),
  unique nulls not distinct (user_id, community_id, alliance_id)
);

-- One row per event. type tells which module owns the details (flamedragon now; swordland, kvk ... later).
-- alliance_id null = joint event of the whole community (like Flamedragon).
create table public.events (
  id            uuid primary key default gen_random_uuid(),
  community_id  uuid not null references public.communities(id) on delete cascade,
  alliance_id   uuid references public.alliances(id) on delete set null,
  type          text not null check (type in ('flamedragon')),
  name          text not null check (char_length(name) between 2 and 80),
  status        text not null default 'draft' check (status in ('draft', 'open', 'closed', 'published')),
  opens_at      timestamptz,
  closes_at     timestamptz,
  settings      jsonb not null default '{}'::jsonb,
  created_by    uuid default auth.uid(),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  check (closes_at is null or opens_at is null or closes_at > opens_at)
);
create index events_community_idx on public.events (community_id, type, status);

create table public.audit_log (
  id            bigint generated always as identity primary key,
  community_id  uuid not null references public.communities(id) on delete cascade,
  user_id       uuid default auth.uid(),
  action        text not null,
  detail        jsonb not null default '{}'::jsonb,
  at            timestamptz not null default now()
);
create index audit_log_idx on public.audit_log (community_id, at desc);

create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at = now(); return new; end $$;
create trigger events_touch before update on public.events for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------- who may do what (used by every policy)
create or replace function public.is_owner(p_community uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m
                 where m.user_id = (select auth.uid()) and m.community_id = p_community and m.role = 'owner');
$$;

-- p_alliance null = a joint event: needs an owner or a leader of the whole community.
create or replace function public.can_manage(p_community uuid, p_alliance uuid default null) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.memberships m
                 where m.user_id = (select auth.uid()) and m.community_id = p_community
                   and (m.role = 'owner' or m.alliance_id is null or (p_alliance is not null and m.alliance_id = p_alliance)));
$$;

create or replace function public.can_manage_event(p_event uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.events e where e.id = p_event and public.can_manage(e.community_id, e.alliance_id));
$$;

-- ---------------------------------------------------------------- row level security
alter table public.communities enable row level security;
alter table public.alliances   enable row level security;
alter table public.memberships enable row level security;
alter table public.events      enable row level security;
alter table public.audit_log   enable row level security;

-- names of communities and alliances are public (the site needs them before anybody logs in)
create policy communities_read on public.communities for select to anon, authenticated using (true);
create policy communities_write on public.communities for update to authenticated using (public.is_owner(id)) with check (public.is_owner(id));
create policy alliances_read on public.alliances for select to anon, authenticated using (true);
create policy alliances_write on public.alliances for all to authenticated using (public.is_owner(community_id)) with check (public.is_owner(community_id));

create policy memberships_read on public.memberships for select to authenticated
  using (user_id = (select auth.uid()) or public.is_owner(community_id));
create policy memberships_write on public.memberships for all to authenticated
  using (public.is_owner(community_id)) with check (public.is_owner(community_id));

-- players see events that are not drafts; leadership sees and manages everything of its community
create policy events_read on public.events for select to anon, authenticated
  using (status <> 'draft' or public.can_manage(community_id, alliance_id));
create policy events_write on public.events for all to authenticated
  using (public.can_manage(community_id, alliance_id)) with check (public.can_manage(community_id, alliance_id));

create policy audit_read on public.audit_log for select to authenticated using (public.is_owner(community_id));
create policy audit_insert on public.audit_log for insert to authenticated
  with check (user_id = (select auth.uid()) and public.can_manage(community_id, null));

-- defense in depth: the anonymous role never needs to write anything directly
revoke insert, update, delete on all tables in schema public from anon;
