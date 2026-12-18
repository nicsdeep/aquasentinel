-- Owner's request (18 Dec 2026): "change Stella to Farmer for me".
-- Gives one existing account the Farmer role on the water systems where it is a non-administrator member.
-- The account is matched by the SHA-256 hash of its email (same pattern as the platform owner), so no personal
-- address is written in this public repository. Data-only, idempotent; nothing is deleted. No match: no change.
-- Each change is audited as a system action with the previous role.
do $$
declare
  v_hash constant text := '86fbeb09f23bd23fb6c0ad694fbfd2a36f7ff2aae53b86a9467eeaa436a2fb36';
  r record;
begin
  for r in
    select m.site_id, m.user_id, m.role as before
      from public.site_members m
      join auth.users u on u.id = m.user_id
     where encode(extensions.digest(lower(trim(u.email)), 'sha256'), 'hex') = v_hash
       and m.role not in ('admin', 'farmer')
  loop
    update public.site_members set role = 'farmer' where site_id = r.site_id and user_id = r.user_id;
    perform public._audit(null, 'system', r.site_id, 'profile', r.user_id, 'member_role_changed',
      jsonb_build_object('from', r.before, 'to', 'farmer', 'reason', 'Owner''s request (18 Dec 2026)'));
  end loop;
end $$;
