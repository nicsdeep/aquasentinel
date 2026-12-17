-- Database tests (pgTAP): user management (account states, access blocking, safeguards, safe deletion).
begin;
create extension if not exists pgtap with schema extensions;
set search_path = public, extensions;

select plan(35);

\set site '5a1e0000-0000-4000-8000-000000000001'
\set operator '5a1e0000-0000-4000-8000-0000000000a1'
\set tech '5a1e0000-0000-4000-8000-0000000000a2'
\set boss '00000000-0000-4000-8000-0000000000fd'
\set deputy '00000000-0000-4000-8000-0000000000fb'

create function pg_temp.act_as(p_user uuid, p_signed_in_seconds_ago integer) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', p_user, 'role', 'authenticated',
    'amr', json_build_array(json_build_object('method', 'otp',
      'timestamp', extract(epoch from now())::bigint - p_signed_in_seconds_ago)))::text, true);
  set local role authenticated;
$$;

insert into auth.users (instance_id, id, aud, role, email, encrypted_password, raw_user_meta_data, created_at, updated_at)
values
  ('00000000-0000-0000-0000-000000000000', :'boss', 'authenticated', 'authenticated', 'boss@example.com', '',
   '{"full_name": "Platform Admin"}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', :'deputy', 'authenticated', 'authenticated', 'deputy@example.com', '',
   '{"full_name": "Deputy Admin"}', now(), now());
select public._grant_platform_owner(:'boss');
select public._grant_platform_owner(:'deputy');
update public.profiles set phone_e164 = '+254700000333' where id = :'operator';

select is((select account_status::text from public.profiles where id = :'tech'), 'active', 'Accounts start active');

-- 1. Not an administrator
select pg_temp.act_as(:'tech', 60);
select is(public.admin_set_account_status(:'operator', 'suspended'), 'not_authorised', 'A non-admin may not suspend');
select is(public.admin_delete_user(:'operator'), 'not_authorised', 'A non-admin may not delete');
select is((select count(*) from public.admin_list_users(:'site'))::int, 0, 'A non-admin sees no user list');
select is((select count(*) from public.admin_get_user(:'operator'))::int, 0, 'A non-admin cannot read full contact details');
select is(public.admin_user_footprint(:'operator'), null, 'A non-admin cannot read a footprint');
reset role;

-- 2. Administrator without a recent code
select pg_temp.act_as(:'boss', 3600);
select is(public.admin_set_account_status(:'tech', 'suspended'), 'reauth_required', 'Suspending needs a fresh code');
select is(public.admin_delete_user(:'tech'), 'reauth_required', 'Deleting needs a fresh code');
reset role;

-- 3. Own account
select pg_temp.act_as(:'boss', 60);
select is(public.admin_set_account_status(:'boss', 'inactive'), 'cannot_change_self', 'An administrator cannot deactivate themself');
select is(public.admin_delete_user(:'boss'), 'cannot_change_self', 'An administrator cannot delete themself');
select is(public.admin_set_account_status(:'tech', 'deleted'), 'invalid_status', 'Deletion only goes through admin_delete_user');

-- 4. Suspension blocks access at once, including the session that is already open
select is(public.admin_set_account_status(:'tech', 'suspended'), 'ok', 'The administrator suspends a technician');
select is((select account_status::text from public.admin_list_users(:'site') where user_id = :'tech'), 'suspended',
  'The list shows the real status');
reset role;
select pg_temp.act_as(:'tech', 60);
select is(public.is_site_member(:'site'), false, 'A suspended person is no longer treated as a member');
select is((select count(*) from public.sites)::int, 0, 'A suspended person cannot read site data with an open session');
select is((select account_status::text from public.profiles where id = :'tech'), 'suspended',
  'A suspended person can still read their own status (so the app can explain)');
reset role;

select pg_temp.act_as(:'boss', 60);
select is(public.admin_set_account_status(:'tech', 'active'), 'ok', 'The administrator reactivates the technician');
reset role;
select pg_temp.act_as(:'tech', 60);
select is((select count(*) from public.sites)::int, 1, 'A reactivated person sees site data again');
reset role;

-- 5. The last administrator
select pg_temp.act_as(:'boss', 60);
select is(public.admin_set_account_status(:'deputy', 'suspended'), 'ok', 'Another administrator can be suspended');
select is(public.admin_set_member_role(:'site', :'boss', 'operator'), 'last_admin',
  'The last active administrator of a site cannot lose the administrator role');
reset role;
select ok(public._is_last_admin(:'boss'), 'The remaining administrator is recognised as the last one');

-- 6. Invitations
select pg_temp.act_as(:'tech', 60);
select is(public.admin_invitation_check(:'operator'), 'not_authorised', 'A non-admin cannot send invitations');
reset role;
select pg_temp.act_as(:'boss', 60);
select is(public.admin_invitation_check(:'operator'), 'ok', 'An active person who never signed in can be invited');
select is(public.admin_record_invitation(:'operator', 'sent'), 'ok', 'A sent invitation is recorded');
select is(public.admin_invitation_check(:'operator'), 'too_soon', 'At most one invitation a minute');
select is(public.admin_invitation_check(:'deputy'), 'not_active', 'A suspended person is not invited');
select is(public.admin_record_invitation(:'operator', 'failed', 'email'), 'ok', 'An email invitation outcome is recorded on its own');
select is((select details->>'channel' from public.audit_log where entity_id = :'operator' and action = 'invitation_failed' order by occurred_at desc limit 1),
  'email', 'The audit names the channel');
select is(public.admin_record_invitation(:'operator', 'sent', 'fax'), 'invalid_channel', 'Only SMS and email are channels');
reset role;

-- 7. Safe deletion keeps history
select pg_temp.act_as(:'boss', 60);
select ok(public.admin_user_footprint(:'operator') ? 'incidents', 'The footprint lists linked records before deletion');
select is(public.admin_delete_user(:'operator'), 'ok', 'The administrator deletes the operator');
select is(public.admin_set_account_status(:'operator', 'active'), 'deleted', 'A deleted account cannot be reactivated');
reset role;
select is((select full_name || '|' || coalesce(phone_e164, '-') || '|' || account_status from public.profiles
  where id = :'operator'), 'Deleted user|-|deleted', 'Deletion anonymises the profile and frees the number');
select ok(exists (select 1 from public.site_members where user_id = :'operator'),
  'The membership row is kept, so history still points to it');
select ok(exists (select 1 from public.audit_log where entity_id = :'operator' and action = 'user_deleted'
  and actor_id = :'boss') and exists (select 1 from public.audit_log where entity_id = :'tech'
  and action = 'account_status_changed' and actor_id = :'boss'), 'Status changes and deletion are audited');

select * from finish();
rollback;
