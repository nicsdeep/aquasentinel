-- Asset geography (owner's request 17 Dec 2026, "Show as it is where there is pipeline leakage"). Expand-only.
--
-- 1. Assets gain a point (latitude, longitude), a route for pipelines ([[lat, lng], ...]) and `is_surveyed`. Nothing
--    is ever presented as surveyed unless `is_surveyed` is true; the map labels everything else "Illustrative layout".
-- 2. Sensors and map labels live in `assets.details` (no new table): details.sensors = [{code, name, measures, lat,
--    lng}], details.map_label ("Pump P-01"), details.intake = {name, lat, lng} for the intake point of a pump.
-- 3. Demonstration only (simulated sites): the owner chose to anchor the layout on the one verified OpenStreetMap place
--    named Ngomano in Makueni County (node "Ngomano Pre-School", -1.7673525, 37.8292778, Kalawa/Kako ward). The
--    intake, pump, pipeline, sensors and tank around it are an ILLUSTRATIVE layout (is_surveyed = false), never a
--    survey. details.leak_segment marks the pipeline stretch the simulated leak scenario affects (route indices), so
--    the demonstration can show where between two pressure sensors the water is lost.
-- 4. Assets join the Realtime publication so maps update live.

alter table public.assets
  add column if not exists latitude double precision check (latitude between -90 and 90),
  add column if not exists longitude double precision check (longitude between -180 and 180),
  add column if not exists route jsonb check (route is null or jsonb_typeof(route) = 'array'),
  add column if not exists is_surveyed boolean not null default false;
alter table public.assets drop constraint if exists assets_coordinates_paired;
alter table public.assets add constraint assets_coordinates_paired check ((latitude is null) = (longitude is null));

comment on column public.assets.route is 'Pipeline route as [[lat, lng], ...]; illustrative unless is_surveyed.';
comment on column public.assets.is_surveyed is 'True only when the coordinates come from a field survey or GPS reading at the asset.';

-- Demonstration layout (simulated sites only; never touches real sites).
do $$
declare
  s record;
begin
  for s in select id from public.sites where is_simulated loop
    update public.sites
      set latitude = -1.7673525, longitude = 37.8292778,
          location_source = 'OpenStreetMap: Ngomano (Kalawa/Kako ward, Makueni County); infrastructure layout illustrative, not surveyed'
      where id = s.id and latitude is null;

    update public.assets set latitude = -1.77050, longitude = 37.81700, is_surveyed = false,
      details = details || jsonb_build_object('map_label', 'Pump P-01',
        'intake', jsonb_build_object('name', 'Intake', 'lat', -1.77120, 'lng', 37.81050))
      where site_id = s.id and kind = 'intake_pump' and latitude is null;

    update public.assets set latitude = -1.76550, longitude = 37.83720, is_surveyed = false,
      details = details || jsonb_build_object('map_label', 'Tank T-01')
      where site_id = s.id and kind = 'storage_tank' and latitude is null;

    update public.assets set latitude = -1.76900, longitude = 37.82100, is_surveyed = false,
      details = details || jsonb_build_object('map_label', 'Solar array')
      where site_id = s.id and kind = 'solar_power' and latitude is null;

    update public.assets set is_surveyed = false,
      route = '[[-1.77120,37.81050],[-1.77050,37.81700],[-1.76980,37.82050],[-1.76900,37.82400],[-1.76840,37.82680],
                [-1.76780,37.82900],[-1.76690,37.83180],[-1.76610,37.83450],[-1.76550,37.83720]]'::jsonb,
      details = details || jsonb_build_object('map_label', 'Main line',
        'leak_segment', jsonb_build_array(3, 6),
        'sensors', jsonb_build_array(
          jsonb_build_object('code', 'S-01', 'name', 'Inlet flow sensor', 'measures', 'flow_rate', 'lat', -1.77030, 'lng', 37.81800),
          jsonb_build_object('code', 'S-02', 'name', 'Pressure sensor', 'measures', 'pressure', 'lat', -1.76900, 'lng', 37.82400),
          jsonb_build_object('code', 'S-03', 'name', 'Pressure sensor', 'measures', 'pressure', 'lat', -1.76690, 'lng', 37.83180),
          jsonb_build_object('code', 'S-04', 'name', 'Outlet flow sensor', 'measures', 'outlet_flow', 'lat', -1.76570, 'lng', 37.83640)))
      where site_id = s.id and kind = 'pipeline' and route is null;
  end loop;
end $$;

-- Live maps: asset changes reach every open screen.
do $$
begin
  if not exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'assets') then
    alter publication supabase_realtime add table public.assets;
  end if;
end $$;
