-- River (intake) level reading, in % of the safe working depth (owner's request, 18 Dec 2026: "make solar failure and
-- low river also raise incidents"). Kept in its own migration: a new enum value cannot be used in the transaction
-- that adds it. Expand-only.
alter type public.metric add value if not exists 'source_level';
