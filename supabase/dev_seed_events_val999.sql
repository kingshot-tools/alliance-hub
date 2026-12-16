-- DEV ONLY. Registers the 60 test players (VALtest01..VALtest60, made by dev_seed_players_val999.sql) in the events of server 999:
--   Flamedragon (shared event), Swordland (the VAL one) and KvK (shared event).
-- It uses the newest event of each type that is not a draft; a type with no event is skipped (create it first, then run this again).
-- Troops, availability and so on are random. Safe to run again: players already registered are skipped.
-- To remove them from the events later, run the block at the bottom.
do $$
declare cid uuid; aid uuid; fd uuid; sw uuid; kv uuid; p record; r float; t jsonb; up jsonb; hrs smallint[]; av boolean; n_fd int := 0; n_sw int := 0; n_kv int := 0; c int; lg int;
begin
  select id into cid from public.communities where server_number = 999;
  select id into aid from public.alliances where community_id = cid and upper(tag) = 'VAL';
  if cid is null or aid is null then raise exception 'Server 999 / alliance VAL not found'; end if;
  select id into fd from public.events where community_id = cid and type = 'flamedragon' and status <> 'draft' order by created_at desc limit 1;
  select id into sw from public.events where community_id = cid and alliance_id = aid and type = 'swordland' and status <> 'draft' order by created_at desc limit 1;
  select id into kv from public.events where community_id = cid and type = 'kvk' and status <> 'draft' order by created_at desc limit 1;
  if fd is null then raise notice 'No Flamedragon event: skipped'; end if;
  if sw is null then raise notice 'No Swordland event for VAL: skipped'; end if;
  if kv is null then raise notice 'No KvK event: skipped'; end if;

  for p in select user_id, name, name_key from public.players where community_id = cid and alliance_id = aid and name like 'VALtest%' order by name loop
    r := random();
    -- troops: archer and cavalry are the strongest types, infantry the weakest (so "upgrade infantry" makes sense)
    if r < .2 then t := '{"archer":{"tg":8,"tier":11},"cavalry":{"tg":8,"tier":11},"infantry":{"tg":8,"tier":11}}';
    elsif r < .4 then t := '{"archer":{"tg":8,"tier":11},"cavalry":{"tg":8,"tier":11},"infantry":{"tg":8,"tier":10}}';
    elsif r < .6 then t := '{"archer":{"tg":8,"tier":11},"cavalry":{"tg":8,"tier":10},"infantry":{"tg":8,"tier":10}}';
    elsif r < .8 then t := '{"archer":{"tg":8,"tier":10},"cavalry":{"tg":8,"tier":10},"infantry":{"tg":8,"tier":10}}';
    else t := '{"archer":{"tg":6,"tier":10},"cavalry":{"tg":5,"tier":9},"infantry":{"tg":5,"tier":9}}'; end if;

    if fd is not null and not exists (select 1 from public.fd_registrations where event_id = fd and name_key = p.name_key) then
      av := random() < .3;
      hrs := case when av then '{}'::smallint[] else (select coalesce(array_agg(h::smallint), '{}') from generate_series(1, 6) h where random() < .6) end;
      insert into public.fd_registrations (event_id, player_name, name_key, alliance_id, avail_all, hours, teleport, objective, troops)
      values (fd, p.name, p.name_key, aid, av, case when not av and cardinality(hrs) = 0 then '{1,2}'::smallint[] else hrs end, (not av and random() < .75), case when random() < .85 then 'max' else 'min' end, t);
      n_fd := n_fd + 1;
    end if;

    if sw is not null then
      lg := case when random() < .1 then 0 when random() < .5 then 1 else 2 end;
      insert into public.sw_answers (event_id, player_name, name_key, legion, tele, squad)
      values (sw, p.name, p.name_key, lg, case when lg = 0 then null else 1 + floor(random() * 5)::int end, (20 + floor(random() * 80))::bigint * 1000000)
      on conflict (event_id, name_key) do nothing;
      get diagnostics c = row_count; n_sw := n_sw + c;
    end if;

    if kv is not null then
      up := case when r >= .2 and random() < .45 then '{"infantry":{"tg":8,"tier":11}}'::jsonb else '{}'::jsonb end;
      insert into public.kv_regs (event_id, user_id, player_name, name_key, alliance_id, troops, upgrade, avail)
      values (kv, p.user_id, p.name, p.name_key, aid, t, up, case when random() < .55 then 0 else 1 + floor(random() * 5)::int end)
      on conflict do nothing;
      get diagnostics c = row_count; n_kv := n_kv + c;
    end if;
  end loop;
  raise notice 'Registered: Flamedragon %, Swordland %, KvK %', n_fd, n_sw, n_kv;
end $$;

-- ===== REMOVE THE TEST REGISTRATIONS (run only when you want them gone) =====
-- delete from public.fd_registrations where player_name like 'VALtest%';
-- delete from public.sw_answers where player_name like 'VALtest%';
-- delete from public.kv_regs where player_name like 'VALtest%';
