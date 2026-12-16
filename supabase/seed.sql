-- Local development seed data only. Never runs against hosted projects
-- (the release workflow pushes migrations without --include-seed).
-- Any demonstration data added here must be clearly marked SIMULATED (PROJECT_RULES §8).

-- Local only: never let a local database ask the production app to send SMS.
select cron.unschedule('aquasentinel-sms-dispatch');
