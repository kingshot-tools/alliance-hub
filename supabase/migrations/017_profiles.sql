-- Profiles: a picture for every account, the pictures of a server for the player lists, and requests to move to another alliance. Re-runnable.

-- ---------------------------------------------------------------- pictures
alter table public.hub_users add column if not exists avatar text;
alter table public.hub_users add column if not exists thumb text;
alter table public.hub_users drop constraint if exists hub_users_avatar_ok;
alter table public.hub_users add constraint hub_users_avatar_ok check (
  (avatar is null or (char_length(avatar) <= 30000 and avatar ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'))
  and (thumb is null or (char_length(thumb) <= 6000 and thumb ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$')));

-- the caller sets or removes their own picture (empty = remove)
create or replace function public.profile_set(p_avatar text, p_thumb text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); n int;
begin
  if uid is null then raise exception 'not_allowed' using errcode = '42501'; end if;
  if coalesce(p_avatar, '') = '' or coalesce(p_thumb, '') = '' then
    update public.hub_users set avatar = null, thumb = null where user_id = uid; get diagnostics n = row_count;
  else
    if char_length(p_avatar) > 30000 or char_length(p_thumb) > 6000 or p_avatar !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' or p_thumb !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$' then
      return jsonb_build_object('ok', false, 'error', 'bad_image');
    end if;
    update public.hub_users set avatar = p_avatar, thumb = p_thumb where user_id = uid; get diagnostics n = row_count;
  end if;
  if n = 0 then return jsonb_build_object('ok', false, 'error', 'no_profile'); end if;
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.profile_set(text, text) from public, anon; grant execute on function public.profile_set(text, text) to authenticated;

-- my own profile
create or replace function public.profile_me(p_server int) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare uid uuid := (select auth.uid()); h public.hub_users; cid uuid;
begin
  select id into cid from public.communities where server_number = p_server;
  select * into h from public.hub_users where user_id = uid;
  if not found then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true, 'name', h.username, 'avatar', h.avatar, 'since', h.created_at);
end $$;
revoke all on function public.profile_me(int) from public, anon; grant execute on function public.profile_me(int) to authenticated;

-- the small pictures of a server, by name key, for the player lists. Only members of the server get them.
create or replace function public.pl_faces(p_server int) returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare cid uuid; r jsonb;
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null or not public.hub_member_of(cid) then return '{}'::jsonb; end if;
  select coalesce(jsonb_object_agg(h.username_key, h.thumb), '{}'::jsonb) into r from (
    select distinct on (h2.username_key) h2.username_key, h2.thumb from public.hub_users h2
    where h2.thumb is not null and (exists (select 1 from public.players p where p.user_id = h2.user_id and p.community_id = cid and p.status = 'approved')
       or exists (select 1 from public.memberships m where m.user_id = h2.user_id and m.community_id = cid))
    order by h2.username_key, h2.created_at limit 600) h;
  return r;
end $$;
revoke all on function public.pl_faces(int) from public, anon; grant execute on function public.pl_faces(int) to authenticated;

-- ---------------------------------------------------------------- moving to another alliance
create table if not exists public.pl_moves (
  id           uuid primary key default gen_random_uuid(),
  community_id uuid not null references public.communities(id) on delete cascade,
  player_id    uuid not null references public.players(id) on delete cascade,
  from_alliance uuid not null references public.alliances(id) on delete cascade,
  to_alliance  uuid not null references public.alliances(id) on delete cascade,
  kind         text not null check (kind in ('permanent', 'temporary')),
  until_date   date,
  note         text not null default '' check (char_length(note) <= 200),
  status       text not null default 'pending' check (status in ('pending', 'approved', 'rejected', 'cancelled', 'ended')),
  created_at   timestamptz not null default now(),
  decided_at   timestamptz,
  decided_by   uuid,
  check (from_alliance <> to_alliance),
  check ((kind = 'temporary') = (until_date is not null))
);
create index if not exists pl_moves_player_idx on public.pl_moves (player_id, status);
create index if not exists pl_moves_comm_idx on public.pl_moves (community_id, status);
alter table public.pl_moves enable row level security;
revoke all on public.pl_moves from anon, authenticated;

-- temporary moves that have run out send the player back to the first alliance
create or replace function public.pl_apply_returns(p_community uuid) returns void language plpgsql security definer set search_path = '' as $$
declare m record;
begin
  for m in select * from public.pl_moves where community_id = p_community and status = 'approved' and kind = 'temporary' and until_date < current_date loop
    update public.players set alliance_id = m.from_alliance where id = m.player_id and alliance_id = m.to_alliance;
    update public.pl_moves set status = 'ended' where id = m.id;
  end loop;
end $$;
revoke all on function public.pl_apply_returns(uuid) from public, anon, authenticated;

-- pl_me and pl_list now also run the returns (so they are no longer "stable")
create or replace function public.pl_me(p_server int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; p public.players;
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return jsonb_build_object('status', 'none'); end if;
  perform public.pl_apply_returns(cid);
  select * into p from public.players where user_id = (select auth.uid()) and community_id = cid;
  if public.is_leader(cid) then
    return jsonb_build_object('status', 'leader', 'name', coalesce(p.name, (select username from public.hub_users where user_id = (select auth.uid()))));
  end if;
  if not found then return jsonb_build_object('status', 'none'); end if;
  return jsonb_build_object('status', p.status, 'name', p.name, 'alliance_id', p.alliance_id, 'tag', (select tag from public.alliances where id = p.alliance_id));
end $$;
revoke all on function public.pl_me(int) from public, anon; grant execute on function public.pl_me(int) to authenticated;
create or replace function public.pl_list(p_community uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.pl_apply_returns(p_community);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name, 'alliance_id', p.alliance_id, 'tag', a.tag, 'status', p.status, 'created_at', p.created_at)
    order by (p.status = 'pending') desc, a.tag, lower(p.name)), '[]'::jsonb)
  from public.players p join public.alliances a on a.id = p.alliance_id
  where p.community_id = p_community and public.can_manage(p_community, p.alliance_id));
end $$;
revoke all on function public.pl_list(uuid) from public, anon; grant execute on function public.pl_list(uuid) to authenticated;

-- a player asks to move
create or replace function public.pl_move_request(p_server int, p_to uuid, p_kind text, p_until date, p_note text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; p public.players; uid uuid := (select auth.uid());
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return jsonb_build_object('ok', false, 'error', 'no_server'); end if;
  perform public.pl_apply_returns(cid);
  select * into p from public.players where user_id = uid and community_id = cid and status = 'approved';
  if not found then return jsonb_build_object('ok', false, 'error', 'not_member'); end if;
  if p_kind not in ('permanent', 'temporary') then return jsonb_build_object('ok', false, 'error', 'bad_kind'); end if;
  if not exists (select 1 from public.alliances where id = p_to and community_id = cid) or p_to = p.alliance_id then return jsonb_build_object('ok', false, 'error', 'bad_alliance'); end if;
  if p_kind = 'temporary' and (p_until is null or p_until <= current_date or p_until > current_date + 120) then return jsonb_build_object('ok', false, 'error', 'bad_date'); end if;
  if p_kind = 'permanent' then p_until := null; end if;
  if exists (select 1 from public.pl_moves where player_id = p.id and status = 'pending') then return jsonb_build_object('ok', false, 'error', 'already_pending'); end if;
  if (select count(*) from public.pl_moves where player_id = p.id and created_at > now() - interval '1 day') >= 5 then return jsonb_build_object('ok', false, 'error', 'busy'); end if;
  insert into public.pl_moves (community_id, player_id, from_alliance, to_alliance, kind, until_date, note)
    values (cid, p.id, p.alliance_id, p_to, p_kind, p_until, left(btrim(coalesce(p_note, '')), 200));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pl_move_request(int, uuid, text, date, text) from public, anon; grant execute on function public.pl_move_request(int, uuid, text, date, text) to authenticated;

-- my own request (pending) and my active temporary move
create or replace function public.pl_move_mine(p_server int) returns jsonb language plpgsql security definer set search_path = '' as $$
declare cid uuid; p public.players; r jsonb;
begin
  select id into cid from public.communities where server_number = p_server;
  if cid is null then return '[]'::jsonb; end if;
  perform public.pl_apply_returns(cid);
  select * into p from public.players where user_id = (select auth.uid()) and community_id = cid;
  if not found then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'status', m.status, 'kind', m.kind, 'until', m.until_date, 'from_tag', fa.tag, 'to_tag', ta.tag, 'created_at', m.created_at) order by m.created_at desc), '[]'::jsonb) into r
  from public.pl_moves m join public.alliances fa on fa.id = m.from_alliance join public.alliances ta on ta.id = m.to_alliance
  where m.player_id = p.id and (m.status = 'pending' or (m.status = 'approved' and m.kind = 'temporary'));
  return r;
end $$;
revoke all on function public.pl_move_mine(int) from public, anon; grant execute on function public.pl_move_mine(int) to authenticated;

create or replace function public.pl_move_cancel(p_move uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.pl_moves m set status = 'cancelled', decided_at = now() where m.id = p_move and m.status = 'pending'
    and exists (select 1 from public.players p where p.id = m.player_id and p.user_id = (select auth.uid()));
  get diagnostics n = row_count;
  return jsonb_build_object('ok', n = 1);
end $$;
revoke all on function public.pl_move_cancel(uuid) from public, anon; grant execute on function public.pl_move_cancel(uuid) to authenticated;

-- leadership: the pending requests that involve an alliance this leader manages
create or replace function public.pl_move_list(p_community uuid) returns jsonb language plpgsql security definer set search_path = '' as $$
begin
  perform public.pl_apply_returns(p_community);
  return (select coalesce(jsonb_agg(jsonb_build_object('id', m.id, 'name', p.name, 'from_tag', fa.tag, 'to_tag', ta.tag, 'kind', m.kind, 'until', m.until_date, 'note', m.note,
    'can_approve', public.can_manage(p_community, m.to_alliance), 'created_at', m.created_at) order by m.created_at), '[]'::jsonb)
  from public.pl_moves m join public.players p on p.id = m.player_id join public.alliances fa on fa.id = m.from_alliance join public.alliances ta on ta.id = m.to_alliance
  where m.community_id = p_community and m.status = 'pending' and (public.can_manage(p_community, m.from_alliance) or public.can_manage(p_community, m.to_alliance)));
end $$;
revoke all on function public.pl_move_list(uuid) from public, anon; grant execute on function public.pl_move_list(uuid) to authenticated;

-- decide: the leaders of the alliance that receives the player approve; the leaders of either alliance may reject
create or replace function public.pl_move_decide(p_move uuid, p_approve boolean) returns jsonb language plpgsql security definer set search_path = '' as $$
declare m public.pl_moves; p public.players;
begin
  select * into m from public.pl_moves where id = p_move and status = 'pending';
  if not found then return jsonb_build_object('ok', false, 'error', 'not_found'); end if;
  if p_approve then
    if not public.can_manage(m.community_id, m.to_alliance) then raise exception 'not_allowed' using errcode = '42501'; end if;
    select * into p from public.players where id = m.player_id;
    if not found or p.alliance_id <> m.from_alliance or p.status <> 'approved' then
      update public.pl_moves set status = 'cancelled', decided_at = now(), decided_by = (select auth.uid()) where id = p_move;
      return jsonb_build_object('ok', false, 'error', 'stale');
    end if;
    update public.players set alliance_id = m.to_alliance where id = m.player_id;
    update public.pl_moves set status = case when m.kind = 'permanent' then 'ended' else 'approved' end, decided_at = now(), decided_by = (select auth.uid()) where id = p_move;
  else
    if not (public.can_manage(m.community_id, m.to_alliance) or public.can_manage(m.community_id, m.from_alliance)) then raise exception 'not_allowed' using errcode = '42501'; end if;
    update public.pl_moves set status = 'rejected', decided_at = now(), decided_by = (select auth.uid()) where id = p_move;
  end if;
  insert into public.audit_log (community_id, user_id, action, detail) values (m.community_id, (select auth.uid()), case when p_approve then 'move_approve' else 'move_reject' end,
    jsonb_build_object('player', (select name from public.players where id = m.player_id), 'kind', m.kind));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.pl_move_decide(uuid, boolean) from public, anon; grant execute on function public.pl_move_decide(uuid, boolean) to authenticated;

notify pgrst, 'reload schema';
