-- PITIK'ORANA - CAGNOTTE V1 / ETAPE 1
-- Projets, declarations et registre des contributions confirmees.
-- Migration locale uniquement. Ne pas appliquer a distance sans validation.

create type pitikorana.fundraising_project_status as enum (
  'draft',
  'active',
  'funded',
  'closed',
  'archived'
);

create type pitikorana.contribution_declaration_status as enum (
  'declared',
  'pending_verification',
  'clarification_requested',
  'confirmed',
  'not_found',
  'cancelled'
);

create type pitikorana.confirmed_contribution_status as enum (
  'confirmed',
  'receipt_issued',
  'corrected',
  'cancelled'
);

create type pitikorana.contribution_allocation_type as enum (
  'project',
  'general_fund'
);

create table pitikorana.contribution_payment_methods (
  code text primary key,
  label_fr text not null,
  label_mg text not null,
  active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into pitikorana.contribution_payment_methods (
  code, label_fr, label_mg, display_order
) values
  ('mobile_money', 'Mobile money', 'Mobile money', 10),
  ('bank_transfer', 'Virement bancaire', 'Famindram-bola amin''ny banky', 20),
  ('cash', 'Especes', 'Vola mivantana', 30),
  ('other', 'Autre', 'Hafa', 40);

create table pitikorana.fundraising_projects (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  title_fr text not null,
  title_mg text not null,
  description_fr text,
  description_mg text,
  target_amount numeric(18,0) check (target_amount is null or target_amount > 0),
  starts_on date,
  ends_on date,
  status pitikorana.fundraising_project_status not null default 'draft',
  display_order integer not null default 0,
  allow_general_contributions boolean not null default false,
  is_demo boolean not null default false,
  created_by uuid references pitikorana.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  archived_at timestamptz,
  check (ends_on is null or starts_on is null or ends_on >= starts_on),
  check (status <> 'archived' or archived_at is not null)
);

create table pitikorana.contribution_declarations (
  id uuid primary key default gen_random_uuid(),
  allocation_type pitikorana.contribution_allocation_type not null default 'project',
  project_id uuid references pitikorana.fundraising_projects(id),
  person_id uuid references pitikorana.people(id),
  declared_donor_name text,
  amount numeric(18,0) not null check (amount > 0),
  payment_method text not null references pitikorana.contribution_payment_methods(code),
  payment_operator text,
  payment_reference text,
  declared_sent_at timestamptz,
  sender_phone text,
  sender_name text,
  comment text,
  status pitikorana.contribution_declaration_status not null default 'declared',
  donor_name_visible boolean not null default false,
  amount_visible boolean not null default false,
  razambe_id_snapshot uuid references pitikorana.family_reference_nodes(id),
  taranaka_id_snapshot uuid references pitikorana.family_reference_nodes(id),
  sampana_id_snapshot uuid references pitikorana.family_reference_nodes(id),
  submitted_by uuid references pitikorana.profiles(id),
  submitted_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  is_demo boolean not null default false,
  check (
    (allocation_type = 'project' and project_id is not null)
    or (allocation_type = 'general_fund' and project_id is null)
  ),
  check (person_id is not null or nullif(trim(declared_donor_name), '') is not null)
);

create table pitikorana.contributions (
  id uuid primary key default gen_random_uuid(),
  declaration_id uuid unique references pitikorana.contribution_declarations(id),
  allocation_type pitikorana.contribution_allocation_type not null default 'project',
  project_id uuid references pitikorana.fundraising_projects(id),
  person_id uuid references pitikorana.people(id),
  donor_display_name text not null,
  amount numeric(18,0) not null check (amount > 0),
  payment_method text not null references pitikorana.contribution_payment_methods(code),
  payment_operator text,
  payment_reference text,
  received_at timestamptz not null,
  verified_by uuid references pitikorana.profiles(id),
  verified_at timestamptz,
  status pitikorana.confirmed_contribution_status not null default 'confirmed',
  internal_reference text unique,
  receipt_number text unique,
  donor_name_visible boolean not null default false,
  amount_visible boolean not null default false,
  razambe_id_snapshot uuid references pitikorana.family_reference_nodes(id),
  taranaka_id_snapshot uuid references pitikorana.family_reference_nodes(id),
  sampana_id_snapshot uuid references pitikorana.family_reference_nodes(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  cancelled_at timestamptz,
  cancellation_reason text,
  is_demo boolean not null default false,
  check (
    (allocation_type = 'project' and project_id is not null)
    or (allocation_type = 'general_fund' and project_id is null)
  ),
  check (
    status <> 'cancelled'
    or (
      cancelled_at is not null
      and nullif(trim(cancellation_reason), '') is not null
    )
  )
);

create index fundraising_projects_status_order_idx
  on pitikorana.fundraising_projects(status, display_order, starts_on);
create index contribution_declarations_project_status_idx
  on pitikorana.contribution_declarations(project_id, status, submitted_at desc);
create index contribution_declarations_person_idx
  on pitikorana.contribution_declarations(person_id, submitted_at desc);
create index contribution_declarations_payment_lookup_idx
  on pitikorana.contribution_declarations(
    payment_method,
    payment_reference,
    amount,
    declared_sent_at
  );
create index contribution_declarations_family_snapshot_idx
  on pitikorana.contribution_declarations(
    razambe_id_snapshot,
    taranaka_id_snapshot,
    sampana_id_snapshot
  );
create index contributions_project_received_idx
  on pitikorana.contributions(project_id, received_at desc);
create index contributions_person_received_idx
  on pitikorana.contributions(person_id, received_at desc);
create index contributions_status_received_idx
  on pitikorana.contributions(status, received_at desc);
create index contributions_family_snapshot_idx
  on pitikorana.contributions(
    razambe_id_snapshot,
    taranaka_id_snapshot,
    sampana_id_snapshot
  );

create trigger contribution_payment_methods_set_updated_at
before update on pitikorana.contribution_payment_methods
for each row execute function pitikorana.set_updated_at();

create trigger fundraising_projects_set_updated_at
before update on pitikorana.fundraising_projects
for each row execute function pitikorana.set_updated_at();

create trigger contribution_declarations_set_updated_at
before update on pitikorana.contribution_declarations
for each row execute function pitikorana.set_updated_at();

create trigger contributions_set_updated_at
before update on pitikorana.contributions
for each row execute function pitikorana.set_updated_at();

create or replace function pitikorana.audit_fundraising_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
begin
  insert into pitikorana.audit_logs(
    actor_id,
    entity_type,
    entity_id,
    action,
    old_values,
    new_values
  )
  values (
    auth.uid(),
    tg_table_name,
    coalesce(new.id, old.id),
    tg_op,
    case when tg_op = 'INSERT' then null else to_jsonb(old) end,
    case when tg_op = 'DELETE' then null else to_jsonb(new) end
  );
  return coalesce(new, old);
end;
$$;

create trigger fundraising_projects_audit
after insert or update on pitikorana.fundraising_projects
for each row execute function pitikorana.audit_fundraising_change();

create trigger contribution_declarations_audit
after insert or update on pitikorana.contribution_declarations
for each row execute function pitikorana.audit_fundraising_change();

create trigger contributions_audit
after insert or update on pitikorana.contributions
for each row execute function pitikorana.audit_fundraising_change();

create or replace function pitikorana.prevent_confirmed_contribution_delete()
returns trigger
language plpgsql
set search_path = pg_catalog, pitikorana
as $$
begin
  raise exception 'Confirmed contributions cannot be deleted; cancel or correct the record instead.';
end;
$$;

create trigger contributions_prevent_delete
before delete on pitikorana.contributions
for each row execute function pitikorana.prevent_confirmed_contribution_delete();

alter table pitikorana.contribution_payment_methods enable row level security;
alter table pitikorana.fundraising_projects enable row level security;
alter table pitikorana.contribution_declarations enable row level security;
alter table pitikorana.contributions enable row level security;

revoke all on table pitikorana.contribution_payment_methods from PUBLIC, anon, authenticated;
revoke all on table pitikorana.fundraising_projects from PUBLIC, anon, authenticated;
revoke all on table pitikorana.contribution_declarations from PUBLIC, anon, authenticated;
revoke all on table pitikorana.contributions from PUBLIC, anon, authenticated;
revoke all on function pitikorana.audit_fundraising_change() from PUBLIC, anon, authenticated;
revoke all on function pitikorana.prevent_confirmed_contribution_delete() from PUBLIC, anon, authenticated;

grant all on table pitikorana.contribution_payment_methods to service_role;
grant all on table pitikorana.fundraising_projects to service_role;
grant all on table pitikorana.contribution_declarations to service_role;
grant all on table pitikorana.contributions to service_role;
grant execute on function pitikorana.audit_fundraising_change() to service_role;
grant execute on function pitikorana.prevent_confirmed_contribution_delete() to service_role;

comment on table pitikorana.contribution_declarations is
  'Signalements de transferts effectues. Une declaration ne constitue pas une recette confirmee.';
comment on table pitikorana.contributions is
  'Registre des contributions reellement recues et verifiees. Les lignes sont annulees ou corrigees, jamais supprimees.';
