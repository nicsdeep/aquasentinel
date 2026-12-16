-- Add people from the People console (owner decision, 16 Dec 2026). Expand-only: two functions, no table or data change.
-- The sign-in account itself is created by the server route /api/admin/people with the secret key (Supabase Auth);
-- these functions decide who may do it and add the membership, audited, as the administrator who asked.

-- Checked before an account is created, so a refused request never leaves an account behind.
create function public.admin_can_add_people() returns text
language sql stable security definer set search_path = '' as $$
  select case
    when not public._is_platform_admin() then 'not_authorised'
    when not public._recent_otp_sign_in() then 'reauth_required'
    else 'ok' end;
$$;

create function public.admin_add_member(p_site uuid, p_user uuid, p_role public.member_role) returns text
language plpgsql security definer set search_path = '' as $$
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if not public._recent_otp_sign_in() then return 'reauth_required'; end if;
  if not exists (select 1 from public.sites where id = p_site) then return 'not_found'; end if;
  if not exists (select 1 from public.profiles where id = p_user) then return 'not_found'; end if;
  if exists (select 1 from public.site_members where site_id = p_site and user_id = p_user) then return 'already_member'; end if;
  insert into public.site_members (site_id, user_id, role) values (p_site, p_user, p_role);
  perform public._audit((select auth.uid()), 'web', p_site, 'profile', p_user, 'member_added',
    jsonb_build_object('role', p_role));
  return 'ok';
end;
$$;

revoke all on function public.admin_can_add_people() from public, anon;
revoke all on function public.admin_add_member(uuid, uuid, public.member_role) from public, anon;
grant execute on function public.admin_can_add_people() to authenticated;
grant execute on function public.admin_add_member(uuid, uuid, public.member_role) to authenticated;
