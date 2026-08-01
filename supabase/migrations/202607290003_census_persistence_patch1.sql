-- PITIK'ORANA - PATCH SUPABASE 1
-- Persistance minimale d'une fiche de recensement dans pitikorana.
-- Aucun acces anon et aucune migration distante sans confirmation explicite.

alter table pitikorana.people
  add column if not exists current_address text,
  add column if not exists razambe_id uuid references pitikorana.family_reference_nodes(id),
  add column if not exists taranaka_id uuid references pitikorana.family_reference_nodes(id),
  add column if not exists sampana_id uuid references pitikorana.family_reference_nodes(id),
  add column if not exists activity_ids text[] not null default '{}',
  add column if not exists activity_domain_ids text[] not null default '{}',
  add column if not exists skill_ids text[] not null default '{}',
  add column if not exists shareable_skill_ids text[] not null default '{}',
  add column if not exists interest_ids text[] not null default '{}',
  add column if not exists census_status text not null default 'draft'
    check (census_status in ('draft', 'submitted', 'validated'));

alter table pitikorana.people
  add constraint people_birth_date_year_consistent
  check (
    birth_date is null
    or birth_year is null
    or extract(year from birth_date)::smallint = birth_year
  ),
  add constraint people_shareable_skills_declared
  check (shareable_skill_ids <@ skill_ids);

create index people_census_status_updated_idx
  on pitikorana.people(census_status, updated_at desc);
create index people_razambe_idx on pitikorana.people(razambe_id);
create index people_taranaka_idx on pitikorana.people(taranaka_id);
create index people_sampana_idx on pitikorana.people(sampana_id);

create or replace function pitikorana.set_updated_at()
returns trigger
language plpgsql
set search_path = pg_catalog, pitikorana
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

create trigger people_set_updated_at
before update on pitikorana.people
for each row execute function pitikorana.set_updated_at();

-- La table reste verrouillee par RLS et sans politique jusqu'au patch Auth/RLS.
alter table pitikorana.people enable row level security;
revoke all on table pitikorana.people from PUBLIC, anon, authenticated;
grant all on table pitikorana.people to service_role;
grant execute on function pitikorana.set_updated_at() to service_role;
