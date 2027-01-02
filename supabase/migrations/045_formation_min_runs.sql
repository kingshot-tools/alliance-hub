-- 045: a Formation test may have 3 to 10 runs (it was 5 to 10). The screen warns when there are fewer than 5. Re-runnable.
create or replace function public.fm_valid_runs(r jsonb) returns boolean language plpgsql immutable set search_path = '' as $$
declare x jsonb;
begin
  if r is null or jsonb_typeof(r) <> 'array' or jsonb_array_length(r) not between 3 and 10 then return false; end if;
  for x in select * from jsonb_array_elements(r) loop
    if jsonb_typeof(x) <> 'array' or jsonb_array_length(x) <> 2 or jsonb_typeof(x -> 0) <> 'number' or jsonb_typeof(x -> 1) <> 'number' then return false; end if;
    if (x ->> 0)::numeric not between 0 and 100000000 or (x ->> 1)::numeric not between 0 and 100000000 or (x ->> 0)::numeric <> floor((x ->> 0)::numeric) or (x ->> 1)::numeric <> floor((x ->> 1)::numeric) then return false; end if;
  end loop;
  return true;
end $$;
notify pgrst, 'reload schema';
