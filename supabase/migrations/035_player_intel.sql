-- 035: player lookup (MightPulse). Leadership looks up a governor ID through an Edge Function (the API key stays secret there)
-- and keeps the fields it finds important. Saved notes are for the leadership of the server only. Re-runnable.

create table if not exists public.player_intel (
  id           uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  governor_id  text not null check (governor_id ~ '^[0-9]{3,12}$'),
  name         text,
  kid          int,
  kept         jsonb not null default '{}'::jsonb,   -- label -> value, only what leadership ticked
  paths        text[] not null default '{}',         -- the ticked fields, so a refresh keeps the same ones
  note         text check (note is null or char_length(note) <= 300),
  fetched_at   timestamptz not null default now(),
  created_by   uuid references auth.users(id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (community_id, governor_id),
  check (pg_column_size(kept) < 30000)
);
alter table public.player_intel enable row level security;
revoke all on public.player_intel from anon, authenticated;

-- called by the Edge Function with the caller's own login: leadership of this server, and a rate limit
create or replace function public.mp_gate(p_server int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; uid uuid := (select auth.uid());
begin
  select id into cid from public.communities where server_number = p_server;
  if uid is null or cid is null or not public.is_leader(cid) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  if not public.fd_hit('mp:' || uid::text, 60, 20) then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.mp_list(p_server int) returns setof public.player_intel language plpgsql stable security definer set search_path = '' as $$
declare cid uuid;
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null or not public.is_leader(cid) then raise exception 'not_allowed' using errcode = '42501'; end if;
  return query select * from public.player_intel where community_id = cid order by lower(coalesce(name, governor_id));
end $$;

create or replace function public.mp_save(p_server int, p_governor text, p_name text, p_kid int, p_kept jsonb, p_paths text[], p_note text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare cid uuid; uid uuid := (select auth.uid());
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null or not public.is_leader(cid) then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_governor !~ '^[0-9]{3,12}$' or jsonb_typeof(p_kept) <> 'object' or cardinality(coalesce(p_paths, '{}')) > 300 then return jsonb_build_object('ok', false, 'error', 'bad_input'); end if;
  if pg_column_size(p_kept) >= 30000 then return jsonb_build_object('ok', false, 'error', 'too_big'); end if;
  if (select count(*) from public.player_intel where community_id = cid) >= 2000 and not exists (select 1 from public.player_intel where community_id = cid and governor_id = p_governor) then
    return jsonb_build_object('ok', false, 'error', 'full');
  end if;
  insert into public.player_intel (community_id, governor_id, name, kid, kept, paths, note, created_by)
  values (cid, p_governor, left(p_name, 60), p_kid, p_kept, coalesce(p_paths, '{}'), left(nullif(btrim(p_note), ''), 300), uid)
  on conflict (community_id, governor_id) do update set name = excluded.name, kid = excluded.kid, kept = excluded.kept, paths = excluded.paths,
    note = coalesce(excluded.note, public.player_intel.note), fetched_at = now();
  return jsonb_build_object('ok', true);
end $$;

create or replace function public.mp_delete(p_id uuid) returns void language plpgsql security definer set search_path = '' as $$
declare cid uuid;
begin
  select community_id into cid from public.player_intel where id = p_id;
  if cid is null then return; end if;
  if not public.is_leader(cid) then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.player_intel where id = p_id;
end $$;

do $$ declare f text; begin
  foreach f in array array['mp_gate(int)', 'mp_list(int)', 'mp_save(int, text, text, int, jsonb, text[], text)', 'mp_delete(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
