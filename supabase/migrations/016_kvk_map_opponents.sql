-- KvK: the teleport map (where everybody goes) and the opponent list. Re-runnable.
-- Everything here is read by the confirmed players of the server (ev_member) and by leadership; only leadership (can_manage_event) writes.

create or replace function public.kv_valid_map(zone jsonb, cells jsonb, groups jsonb, stats jsonb) returns boolean
language plpgsql immutable set search_path = '' as $$
declare k text; v jsonb; e jsonb;
begin
  if jsonb_typeof(zone) <> 'array' or jsonb_array_length(zone) > 1300 then return false; end if;
  for e in select * from jsonb_array_elements(zone) loop
    if jsonb_typeof(e) <> 'string' or (e #>> '{}') !~ '^[0-9]{1,2},[0-9]{1,2}$' then return false; end if;
  end loop;
  if jsonb_typeof(cells) <> 'object' then return false; end if;
  for k, v in select * from jsonb_each(cells) loop
    if k !~ '^[0-9]{1,2},[0-9]{1,2}$' or jsonb_typeof(v) <> 'object' or jsonb_typeof(v -> 'g') <> 'number' then return false; end if;
    if jsonb_typeof(v -> 'n') <> 'string' or char_length(v ->> 'n') > 20 then return false; end if;
  end loop;
  if jsonb_typeof(groups) <> 'array' or jsonb_array_length(groups) > 12 then return false; end if;
  for e in select * from jsonb_array_elements(groups) loop
    if jsonb_typeof(e) <> 'object' or jsonb_typeof(e -> 'k') <> 'string' or char_length(e ->> 'k') > 20 or (e ->> 'c') !~ '^#[0-9a-fA-F]{6}$' then return false; end if;
  end loop;
  if jsonb_typeof(stats) <> 'array' or jsonb_array_length(stats) > 20 then return false; end if;
  for e in select * from jsonb_array_elements(stats) loop
    if jsonb_typeof(e) <> 'string' or char_length(e #>> '{}') not between 1 and 40 then return false; end if;
  end loop;
  return true;
end $$;

create table if not exists public.kv_map (
  event_id   uuid primary key references public.events(id) on delete cascade,
  zone       jsonb not null default '[]'::jsonb,                -- tiles of the teleport area: ["r,c", ...]
  cells      jsonb not null default '{}'::jsonb,                -- placed towns: {"r,c": {"g": group index, "n": name on the tile}}
  groups     jsonb not null default '[]'::jsonb,                -- [{"k": "W4R", "c": "#2f7fd1"}, ...]
  stats      jsonb not null default '[]'::jsonb,                -- the stats leadership follows for every opponent
  kingdom    text check (kingdom is null or char_length(kingdom) <= 30),   -- opponent kingdom, free text
  updated_at timestamptz not null default now(),
  constraint kv_map_valid check (public.kv_valid_map(zone, cells, groups, stats) and pg_column_size(cells) < 60000)
);
alter table public.kv_map enable row level security;
drop policy if exists kv_map_read on public.kv_map;
drop policy if exists kv_map_write on public.kv_map;
create policy kv_map_read on public.kv_map for select to authenticated using (public.ev_member(event_id) or public.can_manage_event(event_id));
create policy kv_map_write on public.kv_map for all to authenticated using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

create table if not exists public.kv_opponents (
  id         uuid primary key default gen_random_uuid(),
  event_id   uuid not null references public.events(id) on delete cascade,
  name       text not null check (char_length(name) between 1 and 40),
  alliance   text not null default '' check (char_length(alliance) <= 10),
  threat     text not null default 'm' check (threat in ('h', 'm', 'l')),
  vals       jsonb not null default '{}'::jsonb check (jsonb_typeof(vals) = 'object' and pg_column_size(vals) < 4000),
  note       text not null default '' check (char_length(note) <= 300),
  img        text check (img is null or (char_length(img) <= 220000 and img ~ '^data:image/jpeg;base64,[A-Za-z0-9+/=]+$')),
  created_at timestamptz not null default now()
);
create index if not exists kv_opp_event_idx on public.kv_opponents (event_id, created_at desc);
create or replace function public.kv_opp_limit() returns trigger language plpgsql set search_path = '' as $$
begin
  if (select count(*) from public.kv_opponents where event_id = new.event_id) >= 150 then raise exception 'too_many_opponents' using errcode = '23514'; end if;
  return new;
end $$;
drop trigger if exists kv_opp_limit on public.kv_opponents;
create trigger kv_opp_limit before insert on public.kv_opponents for each row execute function public.kv_opp_limit();
alter table public.kv_opponents enable row level security;
drop policy if exists kv_opp_read on public.kv_opponents;
drop policy if exists kv_opp_write on public.kv_opponents;
create policy kv_opp_read on public.kv_opponents for select to authenticated using (public.ev_member(event_id) or public.can_manage_event(event_id));
create policy kv_opp_write on public.kv_opponents for all to authenticated using (public.can_manage_event(event_id)) with check (public.can_manage_event(event_id));

grant select, insert, update, delete on public.kv_map, public.kv_opponents to authenticated;
notify pgrst, 'reload schema';
