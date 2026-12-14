select case when ok then 'ok   ' else 'FAIL ' end || name || case when ok then '' else '   -> ' || info end as result from t.results order by ok, name;
select count(*) filter (where not ok) as failures, count(*) as total from t.results;
