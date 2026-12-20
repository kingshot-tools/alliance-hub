-- 027_bear_joiners.sql : room for a damage figure for every joiner of a rally (rallies jsonb: [{"r": result, "j": "names", "p": [{"n": name, "d": damage}]}]). Re-runnable.
alter table public.bear_hunts drop constraint if exists bear_hunts_rallies_check;
alter table public.bear_hunts add constraint bear_hunts_rallies_check check (jsonb_typeof(rallies) = 'array' and jsonb_array_length(rallies) <= 12 and pg_column_size(rallies) <= 14000);
notify pgrst, 'reload schema';
