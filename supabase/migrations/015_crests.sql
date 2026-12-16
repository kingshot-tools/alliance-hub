-- 015_crests.sql : every alliance (and the server) can have its own crest picture. Safe to run again.
-- The picture is a small image (the browser shrinks it to about 128 pixels before sending) kept as text in the table.
-- Anyone can read it (it is a logo, and the register screen needs it). Only leadership of that alliance (or the owner of the server) can change it.

alter table public.alliances   add column if not exists crest text;
alter table public.communities add column if not exists crest text;
alter table public.alliances   drop constraint if exists alliances_crest_ok;
alter table public.communities drop constraint if exists communities_crest_ok;
alter table public.alliances   add constraint alliances_crest_ok   check (crest is null or (char_length(crest) <= 60000 and crest ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'));
alter table public.communities add constraint communities_crest_ok check (crest is null or (char_length(crest) <= 60000 and crest ~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$'));

-- p_alliance null = the crest of the server (owner or leader of all alliances). p_data null or '' = remove the crest.
create or replace function public.crest_set(p_community uuid, p_alliance uuid, p_data text) returns jsonb
language plpgsql security definer set search_path = '' as $$
begin
  if not public.can_manage(p_community, p_alliance) then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  p_data := nullif(btrim(coalesce(p_data, '')), '');
  if p_data is not null and (char_length(p_data) > 60000 or p_data !~ '^data:image/(png|jpeg|webp);base64,[A-Za-z0-9+/=]+$') then
    return jsonb_build_object('ok', false, 'error', 'bad_image');
  end if;
  if p_alliance is null then
    update public.communities set crest = p_data where id = p_community;
  else
    update public.alliances set crest = p_data where id = p_alliance and community_id = p_community;
    if not found then return jsonb_build_object('ok', false, 'error', 'not_allowed'); end if;
  end if;
  insert into public.audit_log (community_id, action, detail) values (p_community, 'crest_set', jsonb_build_object('alliance', p_alliance, 'removed', p_data is null));
  return jsonb_build_object('ok', true);
end $$;
revoke all on function public.crest_set(uuid, uuid, text) from public, anon;
grant execute on function public.crest_set(uuid, uuid, text) to authenticated;

notify pgrst, 'reload schema';
