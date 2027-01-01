-- 044: the owner's hero list for battle reports (names, class, skill names). One JSON document, owner only. Re-runnable.
create table if not exists public.br_catalog (
  id         int primary key check (id = 1),
  data       jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
alter table public.br_catalog enable row level security;
revoke all on public.br_catalog from anon, authenticated;

create or replace function public.br_cat_get() returns jsonb language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  return coalesce((select jsonb_build_object('found', true, 'data', data) from public.br_catalog where id = 1), jsonb_build_object('found', false));
end $$;

create or replace function public.br_cat_save(p_data jsonb) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  if not public.is_platform_admin() then raise exception 'not_allowed' using errcode = '42501'; end if;
  if p_data is null or jsonb_typeof(p_data) <> 'array' or jsonb_array_length(p_data) > 300 or pg_column_size(p_data) > 60000 then return jsonb_build_object('ok', false, 'error', 'bad_data'); end if;
  insert into public.br_catalog (id, data) values (1, p_data) on conflict (id) do update set data = excluded.data, updated_at = now();
  return jsonb_build_object('ok', true);
end $$;

do $$ declare f text; begin
  foreach f in array array['br_cat_get()', 'br_cat_save(jsonb)'] loop
    execute format('revoke all on function public.%s from public, anon', f);
    execute format('grant execute on function public.%s to authenticated', f);
  end loop;
end $$;
notify pgrst, 'reload schema';
