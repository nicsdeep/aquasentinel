begin;
select plan(6);

select has_column('public', 'assets', 'route', 'assets have a route');
select has_column('public', 'assets', 'is_surveyed', 'assets say whether they are surveyed');
select ok((select count(*) = 0 from public.assets where is_surveyed), 'nothing is presented as surveyed');
select ok((select bool_and(a.route is not null) from public.assets a join public.sites s on s.id = a.site_id
           where s.is_simulated and a.kind = 'pipeline'), 'the demonstration pipeline has an illustrative route');
select throws_ok($$ insert into public.assets (site_id, kind, name, latitude) select id, 'storage_tank', 'Half point', -1.7 from public.sites limit 1 $$,
  '23514', null, 'a point needs both coordinates');
select ok(exists (select 1 from pg_publication_tables where pubname = 'supabase_realtime' and tablename = 'assets'), 'assets are live (Realtime)');

select * from finish();
rollback;
