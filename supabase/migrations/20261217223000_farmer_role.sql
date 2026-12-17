-- A Farmer role on a water system (owner's request, 18 Dec 2026): farmers appear in Users like everyone else.
-- Added on its own because a new enum value can be used only after this transaction commits
-- (20261217223100_farmer_role_access.sql gives it its access).
alter type public.member_role add value if not exists 'farmer';
