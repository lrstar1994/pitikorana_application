-- Migration locale uniquement.
-- Ne pas executer sur Supabase distant sans confirmation explicite.
-- Tous les objets applicatifs sont explicitement places dans pitikorana.

create type pitikorana.change_request_status as enum (
  'pending',
  'validated',
  'rejected',
  'clarification_required',
  'conflict'
);

create table pitikorana.change_requests (
  id uuid primary key default gen_random_uuid(),
  person_id uuid not null references pitikorana.people(id),
  field_or_relation_type text not null,
  current_value jsonb not null,
  proposed_value jsonb not null,
  reason text not null,
  source text,
  submitted_by uuid not null references pitikorana.profiles(id),
  assigned_to uuid references pitikorana.profiles(id),
  status pitikorana.change_request_status not null default 'pending',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  decided_by uuid references pitikorana.profiles(id),
  decided_at timestamptz,
  decision_note text,
  confirming_person_id uuid references pitikorana.people(id),
  additional_note text,
  check (
    status = 'pending'
    or status = 'validated'
    or nullif(trim(decision_note), '') is not null
  )
);

create table pitikorana.change_request_items (
  id uuid primary key default gen_random_uuid(),
  change_request_id uuid not null references pitikorana.change_requests(id) on delete cascade,
  item_type text not null check (item_type in ('field', 'relationship', 'family_reference', 'duplicate')),
  field_name text,
  relationship_id uuid references pitikorana.person_relationships(id),
  current_person_id uuid references pitikorana.people(id),
  proposed_person_id uuid references pitikorana.people(id),
  current_reference_node_id uuid references pitikorana.family_reference_nodes(id),
  proposed_reference_node_id uuid references pitikorana.family_reference_nodes(id),
  current_value jsonb,
  proposed_value jsonb,
  created_at timestamptz not null default now(),
  check (
    field_name is not null
    or relationship_id is not null
    or current_person_id is not null
    or proposed_person_id is not null
    or current_reference_node_id is not null
    or proposed_reference_node_id is not null
  )
);

create table pitikorana.validation_decisions (
  id uuid primary key default gen_random_uuid(),
  change_request_id uuid not null references pitikorana.change_requests(id),
  decision pitikorana.change_request_status not null,
  note text,
  decided_by uuid not null references pitikorana.profiles(id),
  decided_at timestamptz not null default now(),
  old_values jsonb not null,
  new_values jsonb not null,
  source text,
  check (decision = 'validated' or nullif(trim(note), '') is not null)
);

create table pitikorana.file_attachments (
  id uuid primary key default gen_random_uuid(),
  change_request_id uuid not null references pitikorana.change_requests(id) on delete cascade,
  file_id uuid references pitikorana.files(id),
  object_path text,
  original_name text not null,
  media_type text,
  uploaded_by uuid references pitikorana.profiles(id),
  uploaded_at timestamptz not null default now(),
  check (file_id is not null or object_path is not null)
);

create index change_requests_person_status_idx
  on pitikorana.change_requests(person_id, status, created_at desc);
create index change_requests_assigned_idx
  on pitikorana.change_requests(assigned_to, status, created_at);
create index change_request_items_request_idx
  on pitikorana.change_request_items(change_request_id);
create index validation_decisions_request_idx
  on pitikorana.validation_decisions(change_request_id, decided_at desc);

alter table pitikorana.change_requests enable row level security;
alter table pitikorana.change_request_items enable row level security;
alter table pitikorana.validation_decisions enable row level security;
alter table pitikorana.file_attachments enable row level security;

-- Politiques volontairement absentes jusqu'au patch Auth + roles + RLS final.
-- Les GRANT par defaut poses dans la migration initiale verrouillent ces tables.

create or replace function pitikorana.audit_change_request_decision()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
begin
  if old.status is distinct from new.status then
    insert into pitikorana.audit_logs (
      actor_id, entity_type, entity_id, action, old_values, new_values
    ) values (
      auth.uid(),
      'change_request',
      new.id,
      'status_changed',
      jsonb_build_object('status', old.status, 'current_value', old.current_value),
      jsonb_build_object(
        'status', new.status,
        'proposed_value', new.proposed_value,
        'decision_note', new.decision_note,
        'decided_by', new.decided_by,
        'decided_at', new.decided_at,
        'reason', new.reason,
        'source', new.source
      )
    );
  end if;
  return new;
end;
$$;

create trigger change_request_decision_audit
after update on pitikorana.change_requests
for each row execute function pitikorana.audit_change_request_decision();

comment on table pitikorana.change_requests is
  'Demandes de correction sensibles. La valeur courante reste inchangee jusqu''a validation.';
comment on table pitikorana.change_request_items is
  'Cibles structurees des corrections, avec identifiants de personnes, relations et referentiels.';
comment on table pitikorana.validation_decisions is
  'Decisions immuables des responsables avec anciennes et nouvelles valeurs.';
comment on table pitikorana.file_attachments is
  'Pieces justificatives associees aux demandes de correction.';
