-- PITIK'ORANA - noyau de donnees du pilote.
-- Migration locale uniquement. Ne pas executer a distance sans confirmation.
-- Tous les objets applicatifs sont isoles dans le schema pitikorana.
-- Cette migration ne cree ni extension ni objet dans un schema gere par Supabase.

create schema if not exists pitikorana;
comment on schema pitikorana is
  'Donnees applicatives PITIK''ORANA. A exposer explicitement a la Data API uniquement apres validation Auth/RLS.';

revoke all on schema pitikorana from PUBLIC;
revoke all on schema pitikorana from anon;
grant usage on schema pitikorana to authenticated, service_role;

create type pitikorana.app_role as enum ('agent', 'validator', 'admin');
create type pitikorana.record_status as enum ('verified', 'pending', 'rejected', 'incomplete');
create type pitikorana.completion_status as enum ('first_census_complete', 'incomplete');
create type pitikorana.consent_status as enum ('granted', 'pending_absent_person', 'refused', 'deceased');
create type pitikorana.genealogy_status as enum ('verified', 'pending', 'conflict', 'insufficient_information');
create type pitikorana.duplicate_status as enum ('none', 'possible', 'confirmed_merge_required');
create type pitikorana.relationship_type as enum ('parent', 'spouse', 'sibling', 'child', 'other_relative');
create type pitikorana.visibility_scope as enum ('taranaka', 'validated_members', 'on_approved_request', 'verification_team', 'public_specific_consent');

create table pitikorana.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text not null,
  preferred_language text not null default 'mg' check (preferred_language in ('mg','fr')),
  role pitikorana.app_role not null default 'agent',
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table pitikorana.events (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  location text,
  starts_at timestamptz,
  ends_at timestamptz,
  demo boolean not null default false,
  created_at timestamptz not null default now()
);

create table pitikorana.field_agents (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references pitikorana.profiles(id),
  event_id uuid references pitikorana.events(id),
  assigned_area text,
  active boolean not null default true,
  unique (profile_id, event_id)
);

create table pitikorana.people (
  id uuid primary key default gen_random_uuid(),
  given_names text,
  family_name text not null,
  usage_name text,
  calling_name text,
  alternate_names text[] not null default '{}',
  sex text check (sex in ('male','female')),
  life_status text not null default 'unknown' check (life_status in ('living','deceased','unknown')),
  birth_date date,
  birth_year smallint,
  birth_place text,
  death_date date,
  city text,
  region text,
  country text,
  falimanjaka_connection text,
  represented_situation text,
  completion_status pitikorana.completion_status not null default 'incomplete',
  consent_status pitikorana.consent_status not null default 'pending_absent_person',
  genealogy_status pitikorana.genealogy_status not null default 'pending',
  duplicate_status pitikorana.duplicate_status not null default 'none',
  is_demo boolean not null default false,
  created_by uuid references pitikorana.profiles(id),
  updated_by uuid references pitikorana.profiles(id),
  event_id uuid references pitikorana.events(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  deleted_at timestamptz
);

-- Index de base sans dependance a une extension partagee du projet Supabase.
create index people_name_search_idx
  on pitikorana.people (lower(coalesce(family_name,'') || ' ' || coalesce(given_names,'') || ' ' || coalesce(usage_name,'')));
create index people_status_idx
  on pitikorana.people (completion_status, consent_status, genealogy_status, duplicate_status);

create table pitikorana.family_reference_nodes (
  id uuid primary key default gen_random_uuid(),
  parent_id uuid references pitikorana.family_reference_nodes(id),
  node_type text not null check (node_type in ('razambe','taranaka','sampana')),
  canonical_name text not null,
  alternate_names text[] not null default '{}',
  status pitikorana.record_status not null default 'pending',
  proposed_by uuid references pitikorana.profiles(id),
  validated_by uuid references pitikorana.profiles(id),
  validated_at timestamptz,
  is_demo boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create unique index family_node_unique_name
  on pitikorana.family_reference_nodes(node_type, lower(canonical_name));

create table pitikorana.person_family_nodes (
  person_id uuid not null references pitikorana.people(id) on delete cascade,
  node_id uuid not null references pitikorana.family_reference_nodes(id),
  status pitikorana.record_status not null default 'pending',
  source_id uuid,
  primary key (person_id, node_id)
);

create table pitikorana.data_sources (
  id uuid primary key default gen_random_uuid(),
  source_type text not null,
  description text,
  informant_person_id uuid references pitikorana.people(id),
  captured_by uuid references pitikorana.profiles(id),
  captured_at timestamptz not null default now()
);
alter table pitikorana.person_family_nodes
  add constraint person_family_nodes_source_fk
  foreign key (source_id) references pitikorana.data_sources(id);

create table pitikorana.person_relationships (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references pitikorana.people(id),
  related_person_id uuid not null references pitikorana.people(id),
  relationship_type pitikorana.relationship_type not null,
  certainty smallint not null default 50 check (certainty between 0 and 100),
  source_id uuid references pitikorana.data_sources(id),
  validation_status pitikorana.genealogy_status not null default 'pending',
  validated_by uuid references pitikorana.profiles(id),
  validated_at timestamptz,
  created_by uuid references pitikorana.profiles(id),
  created_at timestamptz not null default now(),
  check (person_id <> related_person_id),
  unique(person_id, related_person_id, relationship_type)
);
create index relationships_person_idx
  on pitikorana.person_relationships(person_id, relationship_type);
create index relationships_related_idx
  on pitikorana.person_relationships(related_person_id, relationship_type);

create table pitikorana.person_contacts (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references pitikorana.people(id) on delete cascade,
  contact_type text not null check (contact_type in ('phone','whatsapp','email','other')),
  value text not null,
  preferred boolean not null default false,
  visibility pitikorana.visibility_scope not null default 'on_approved_request',
  created_at timestamptz not null default now()
);

create table pitikorana.person_skills (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references pitikorana.people(id) on delete cascade,
  category text,
  label text not null,
  shareable boolean not null default false,
  created_at timestamptz not null default now()
);

create table pitikorana.person_interests (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references pitikorana.people(id) on delete cascade,
  category text,
  label text not null,
  created_at timestamptz not null default now()
);

create table pitikorana.person_needs (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references pitikorana.people(id) on delete cascade,
  domain text,
  nature text not null,
  assistance_type text,
  visibility pitikorana.visibility_scope not null default 'verification_team',
  duration text,
  contact_permission boolean not null default false,
  sensitive boolean not null default false,
  created_at timestamptz not null default now()
);

create table pitikorana.consent_records (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references pitikorana.people(id),
  consent_type text not null,
  granted boolean,
  status pitikorana.consent_status not null,
  visibility pitikorana.visibility_scope,
  obtained_by uuid references pitikorana.profiles(id),
  source_id uuid references pitikorana.data_sources(id),
  obtained_at timestamptz not null default now(),
  revoked_at timestamptz
);

create table pitikorana.files (
  id uuid primary key default gen_random_uuid(),
  person_id uuid references pitikorana.people(id),
  bucket text not null default 'person-photos',
  object_path text not null unique,
  media_type text,
  size_bytes bigint,
  visibility pitikorana.visibility_scope not null default 'verification_team',
  public_specific_consent_id uuid references pitikorana.consent_records(id),
  uploaded_by uuid references pitikorana.profiles(id),
  uploaded_at timestamptz not null default now()
);

create table pitikorana.validation_requests (
  id uuid primary key default gen_random_uuid(),
  person_id uuid references pitikorana.people(id),
  relationship_id uuid references pitikorana.person_relationships(id),
  request_type text not null,
  status text not null default 'open' check (status in ('open','clarification_requested','resolved','conflict')),
  requested_by uuid references pitikorana.profiles(id),
  assigned_to uuid references pitikorana.profiles(id),
  decision_note text,
  resolved_at timestamptz,
  created_at timestamptz not null default now()
);

create table pitikorana.audit_logs (
  id bigint generated always as identity primary key,
  actor_id uuid references pitikorana.profiles(id),
  event_id uuid references pitikorana.events(id),
  entity_type text not null,
  entity_id uuid,
  action text not null,
  old_values jsonb,
  new_values jsonb,
  created_at timestamptz not null default now()
);
create index audit_logs_entity_idx
  on pitikorana.audit_logs(entity_type, entity_id, created_at desc);

create or replace function pitikorana.current_app_role()
returns pitikorana.app_role
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select role
  from pitikorana.profiles
  where id = auth.uid() and active;
$$;

create or replace function pitikorana.audit_people_changes()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
begin
  insert into pitikorana.audit_logs(
    actor_id, event_id, entity_type, entity_id, action, old_values, new_values
  )
  values (
    auth.uid(),
    coalesce(new.event_id, old.event_id),
    'people',
    coalesce(new.id, old.id),
    tg_op,
    to_jsonb(old),
    to_jsonb(new)
  );
  return coalesce(new, old);
end;
$$;

create trigger people_audit
after insert or update or delete on pitikorana.people
for each row execute function pitikorana.audit_people_changes();

alter table pitikorana.profiles enable row level security;
alter table pitikorana.events enable row level security;
alter table pitikorana.field_agents enable row level security;
alter table pitikorana.people enable row level security;
alter table pitikorana.family_reference_nodes enable row level security;
alter table pitikorana.person_family_nodes enable row level security;
alter table pitikorana.data_sources enable row level security;
alter table pitikorana.person_relationships enable row level security;
alter table pitikorana.person_contacts enable row level security;
alter table pitikorana.person_skills enable row level security;
alter table pitikorana.person_interests enable row level security;
alter table pitikorana.person_needs enable row level security;
alter table pitikorana.consent_records enable row level security;
alter table pitikorana.files enable row level security;
alter table pitikorana.validation_requests enable row level security;
alter table pitikorana.audit_logs enable row level security;

-- Verrouillage intentionnel avant le patch Auth + roles + RLS final.
-- Le schema peut etre expose a la Data API, mais aucune table n'est accordee
-- a anon ou authenticated et aucune politique permissive n'est creee ici.
revoke all on all tables in schema pitikorana from PUBLIC, anon, authenticated;
revoke all on all sequences in schema pitikorana from PUBLIC, anon, authenticated;
revoke all on all functions in schema pitikorana from PUBLIC, anon, authenticated;
grant execute on function pitikorana.current_app_role() to authenticated;

grant all on all tables in schema pitikorana to service_role;
grant all on all sequences in schema pitikorana to service_role;
grant all on all functions in schema pitikorana to service_role;

alter default privileges in schema pitikorana revoke all on tables from PUBLIC, anon, authenticated;
alter default privileges in schema pitikorana revoke all on sequences from PUBLIC, anon, authenticated;
alter default privileges in schema pitikorana revoke all on functions from PUBLIC, anon, authenticated;
alter default privileges in schema pitikorana grant all on tables to service_role;
alter default privileges in schema pitikorana grant all on sequences to service_role;
alter default privileges in schema pitikorana grant all on functions to service_role;

-- Le bucket Storage sera cree dans un patch Storage distinct et autorise.
