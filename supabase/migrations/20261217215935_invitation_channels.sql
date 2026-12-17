-- Invitations go by SMS and, when the account has an email, by email too (owner's request, 18 Dec 2026).
-- Each channel's outcome is audited on its own. Expand only: the two-argument function stays for the deployed app.
create function public.admin_record_invitation(p_user uuid, p_outcome text, p_channel text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  v_site uuid;
  v_action text := case when p_outcome = 'sent' then 'invitation_sent' else 'invitation_failed' end;
begin
  if not public._is_platform_admin() then return 'not_authorised'; end if;
  if p_channel not in ('sms', 'email') then return 'invalid_channel'; end if;
  for v_site in select site_id from public.site_members where user_id = p_user loop
    perform public._audit((select auth.uid()), 'web', v_site, 'profile', p_user, v_action,
      jsonb_build_object('channel', p_channel, 'outcome', left(coalesce(p_outcome, ''), 80)));
  end loop;
  return 'ok';
end;
$$;
revoke all on function public.admin_record_invitation(uuid, text, text) from public, anon;
grant execute on function public.admin_record_invitation(uuid, text, text) to authenticated;
