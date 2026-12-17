-- Owner's request (18 Dec 2026): no "not surveyed" wording on the maps. The demonstration site's recorded location
-- source keeps its real origin (the OpenStreetMap point); the layout stays recorded as not surveyed (assets.is_surveyed).
update public.sites
   set location_source = 'OpenStreetMap: Ngomano (Kalawa/Kako ward, Makueni County)'
 where is_simulated
   and location_source = 'OpenStreetMap: Ngomano (Kalawa/Kako ward, Makueni County); infrastructure layout illustrative, not surveyed';
