-- 043: battle reports (rally reports) for the platform owner only. Nobody else can read or write them.
-- Each report is one JSON document (both sides, heroes, skills, stat bonuses). Re-runnable.
create table if not exists public.battle_reports (
  id         uuid primary key default gen_random_uuid(),
  battle_at  timestamptz,
  data       jsonb not null,
  created_at timestamptz not null default now(),
  created_by uuid
);
alter table public.battle_reports enable row level security;
revoke all on public.battle_reports from anon, authenticated;

create or replace function public.br_list() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'at', battle_at, 'data', data) order by coalesce(battle_at, created_at) desc)
                   from (select * from public.battle_reports order by coalesce(battle_at, created_at) desc limit 1000) x), '[]'::jsonb);
end $$;

create or replace function public.br_save(p_id uuid, p_data jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
declare v_id uuid; v_at timestamptz;
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'object' or pg_column_size(p_data) > 60000 then return jsonb_build_object('ok', false, 'error', 'bad_data'); end if;
  begin v_at := nullif(p_data->>'when', '')::timestamptz; exception when others then v_at := null; end;
  if p_id is null then
    insert into public.battle_reports (battle_at, data, created_by) values (v_at, p_data, (select auth.uid())) returning id into v_id;
  else
    update public.battle_reports set battle_at = v_at, data = p_data where id = p_id returning id into v_id;
    if v_id is null then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  end if;
  return jsonb_build_object('ok', true, 'id', v_id);
end $$;

create or replace function public.br_delete(p_id uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  delete from public.battle_reports where id = p_id;
  return jsonb_build_object('ok', true);
end $$;

do $$ declare f text; begin
  foreach f in array array['br_list()', 'br_save(uuid, jsonb)', 'br_delete(uuid)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
