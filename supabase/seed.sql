-- Donnees explicitement fictives pour la presentation.
-- Seed local uniquement. Il n'ouvre aucun acces anon.

insert into pitikorana.family_reference_nodes (
  id, parent_id, node_type, canonical_name, alternate_names, status, is_demo
) values
('20000000-0000-0000-0000-000000000001', null, 'razambe', 'RAZAFINIMANANA sy RAZAISOA', array['Razafini-manana sy Razaisoa'], 'verified', true),
('20000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000001', 'taranaka', 'RAZANATSOA sy Francois', array['Razanatsoa an-dry Dada'], 'verified', true),
('20000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000002', 'sampana', 'HONORE sy Fara', array['Honore sy Fara'], 'verified', true),
('20000000-0000-0000-0000-000000000004', '20000000-0000-0000-0000-000000000002', 'sampana', 'RAKOTO sy Lalao', array[]::text[], 'pending', true),
('20000000-0000-0000-0000-000000000005', null, 'razambe', 'RAKOTOMALALA sy RASOA', array[]::text[], 'pending', true)
on conflict (id) do update set
  parent_id = excluded.parent_id,
  canonical_name = excluded.canonical_name,
  alternate_names = excluded.alternate_names,
  status = excluded.status,
  is_demo = true;

insert into pitikorana.events (id, name, location, starts_at, ends_at, demo)
values (
  '00000000-0000-0000-0000-000000000026',
  'Fetin''ny Taranaka - DONNEES DE DEMONSTRATION',
  'Falimanjaka',
  '2026-08-01 06:00:00+03',
  '2026-08-02 18:00:00+03',
  true
);

insert into pitikorana.people (
  id, family_name, given_names, sex, life_status, birth_year, city,
  completion_status, consent_status, genealogy_status, duplicate_status,
  event_id, is_demo
) values
('10000000-0000-0000-0000-000000000001', 'RAKOTOMALALA', 'Jany', 'female', 'living', 1985, 'Antananarivo', 'first_census_complete', 'granted', 'verified', 'none', '00000000-0000-0000-0000-000000000026', true),
('10000000-0000-0000-0000-000000000003', 'RASOA', 'Fara', 'female', 'living', 1990, 'Antananarivo', 'incomplete', 'pending_absent_person', 'pending', 'possible', '00000000-0000-0000-0000-000000000026', true);
