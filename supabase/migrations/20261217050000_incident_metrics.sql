-- Intelligent incident management (owner decision, 17 Dec 2026), step 1 of 2: new reading kinds and the leak rule.
-- Water reaching the storage (outlet flow) and line pressure are read by the monitoring unit next to the pump's flow,
-- so a suspected leak is the water pumped in that does not arrive. Enum values are added in their own migration,
-- because a new value cannot be used in the transaction that adds it. Expand-only.
alter type public.metric add value if not exists 'outlet_flow';
alter type public.metric add value if not exists 'pressure';
alter type public.rule_condition add value if not exists 'flow_imbalance';
