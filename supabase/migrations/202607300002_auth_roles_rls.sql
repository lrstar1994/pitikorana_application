-- PITIK'ORANA - PATCH SUPABASE 2
-- Authentification, roles cumulatifs, perimetres et RLS globales.
-- Migration locale uniquement. Ne pas appliquer a distance sans confirmation.
-- Tous les objets applicatifs restent dans le schema pitikorana.

create type pitikorana.role_scope_type as enum (
  'global',
  'razambe',
  'taranaka',
  'sampana'
);

create table pitikorana.system_roles (
  code text primary key,
  label_fr text not null,
  label_mg text not null,
  description_fr text,
  description_mg text,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

insert into pitikorana.system_roles (
  code, label_fr, label_mg, description_fr, description_mg
) values
  ('member', 'Membre', 'Mpikambana', 'Acces communautaire valide.', 'Fidirana ho an''ny mpikambana voamarina.'),
  ('census_agent', 'Agent de saisie', 'Agent mpanangona', 'Collecte et brouillons autorises.', 'Fanangonana sy drafitra azo atao.'),
  ('genealogy_validator', 'Responsable de validation genealogique', 'Tompon''andraikitry ny fanamarinana tetiarana', 'Validation genealogique dans le perimetre attribue.', 'Fanamarinana tetiarana ao amin''ny faritra nomena.'),
  ('functional_admin', 'Administration fonctionnelle', 'Mpitantana ny asa', 'Supervision fonctionnelle hors finance.', 'Fanaraha-maso ny asa, tsy tafiditra ny vola.'),
  ('technical_admin', 'Administration technique', 'Mpitantana teknika', 'Maintenance technique sans privilege metier implicite.', 'Fikojakojana teknika tsy manome zo amin''ny asa saro-pady.'),
  ('fundraising_manager', 'Responsable cagnotte', 'Mpitantana ny tahiry iombonana', 'Gestion des projets et suivi financier.', 'Fitantanana tetikasa sy fanaraha-maso ara-bola.'),
  ('finance_validator', 'Validateur financier', 'Mpanamarina ara-bola', 'Verification des paiements et contributions confirmees.', 'Fanamarinana fandoavam-bola sy fandraisana anjara.');

create table pitikorana.community_function_codes (
  code text primary key,
  label_fr text not null,
  label_mg text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into pitikorana.community_function_codes (code, label_fr, label_mg) values
  ('genealogy_referent', 'Referent genealogie', 'Referent tetiarana'),
  ('technical_referent', 'Referent technique', 'Referent teknika'),
  ('historian', 'Historien', 'Mpitahiry tantara'),
  ('ambassador', 'Ambassadeur / Animateur', 'Ambasadaoro / Mpandrindra'),
  ('treasurer', 'Tresorier', 'Mpitahiry vola'),
  ('secretary', 'Secretaire', 'Sekretera'),
  ('validation_lead', 'Responsable de validation', 'Tompon''andraikitry ny fanamarinana'),
  ('other', 'Autre', 'Hafa');

alter table pitikorana.profiles
  add column person_id uuid unique references pitikorana.people(id);

comment on column pitikorana.profiles.role is
  'Champ historique non utilise pour les autorisations. Les droits proviennent exclusivement de user_role_assignments.';

create table pitikorana.user_role_assignments (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references pitikorana.profiles(id),
  role_code text not null references pitikorana.system_roles(code),
  scope_type pitikorana.role_scope_type not null default 'global',
  scope_node_id uuid references pitikorana.family_reference_nodes(id),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  active boolean not null default true,
  created_by uuid references pitikorana.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (
    (scope_type = 'global' and scope_node_id is null)
    or (scope_type <> 'global' and scope_node_id is not null)
  ),
  check (ends_at is null or ends_at > starts_at)
);

create unique index user_role_assignment_active_unique
  on pitikorana.user_role_assignments(
    profile_id,
    role_code,
    scope_type,
    (coalesce(scope_node_id, '00000000-0000-0000-0000-000000000000'::uuid))
  )
  where active;

create index user_role_assignments_profile_idx
  on pitikorana.user_role_assignments(profile_id, active, starts_at, ends_at);
create index user_role_assignments_scope_idx
  on pitikorana.user_role_assignments(role_code, scope_type, scope_node_id)
  where active;

create table pitikorana.community_function_assignments (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references pitikorana.profiles(id),
  function_code text not null references pitikorana.community_function_codes(code),
  scope_type pitikorana.role_scope_type not null,
  scope_node_id uuid not null references pitikorana.family_reference_nodes(id),
  starts_at timestamptz not null default now(),
  ends_at timestamptz,
  active boolean not null default true,
  notes text,
  created_by uuid references pitikorana.profiles(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (scope_type <> 'global'),
  check (ends_at is null or ends_at > starts_at)
);

create unique index community_function_assignment_active_unique
  on pitikorana.community_function_assignments(
    profile_id,
    function_code,
    scope_type,
    scope_node_id
  )
  where active;

create index community_function_assignments_scope_idx
  on pitikorana.community_function_assignments(function_code, scope_node_id)
  where active;

alter table pitikorana.system_roles enable row level security;
alter table pitikorana.community_function_codes enable row level security;
alter table pitikorana.user_role_assignments enable row level security;
alter table pitikorana.community_function_assignments enable row level security;

create trigger system_roles_set_updated_at
before update on pitikorana.system_roles
for each row execute function pitikorana.set_updated_at();

create trigger user_role_assignments_set_updated_at
before update on pitikorana.user_role_assignments
for each row execute function pitikorana.set_updated_at();

create trigger community_function_assignments_set_updated_at
before update on pitikorana.community_function_assignments
for each row execute function pitikorana.set_updated_at();

create or replace function pitikorana.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select p.id
  from pitikorana.profiles p
  where p.id = auth.uid()
    and p.active;
$$;

create or replace function pitikorana.current_person_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select p.person_id
  from pitikorana.profiles p
  where p.id = auth.uid()
    and p.active;
$$;

create or replace function pitikorana.has_role(p_role_code text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from pitikorana.user_role_assignments ura
    join pitikorana.profiles p on p.id = ura.profile_id and p.active
    where ura.profile_id = auth.uid()
      and ura.role_code = p_role_code
      and ura.active
      and ura.starts_at <= now()
      and (ura.ends_at is null or ura.ends_at > now())
  );
$$;

create or replace function pitikorana.has_any_role(p_role_codes text[])
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from unnest(p_role_codes) role_code
    where pitikorana.has_role(role_code)
  );
$$;

create or replace function pitikorana.node_is_within_scope(
  p_node_id uuid,
  p_scope_node_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  with recursive ancestry as (
    select n.id, n.parent_id
    from pitikorana.family_reference_nodes n
    where n.id = p_node_id
    union all
    select parent.id, parent.parent_id
    from pitikorana.family_reference_nodes parent
    join ancestry child on child.parent_id = parent.id
  )
  select exists (
    select 1
    from ancestry
    where id = p_scope_node_id
  );
$$;

create or replace function pitikorana.has_role_in_scope(
  p_role_code text,
  p_node_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from pitikorana.user_role_assignments ura
    join pitikorana.profiles p on p.id = ura.profile_id and p.active
    where ura.profile_id = auth.uid()
      and ura.role_code = p_role_code
      and ura.active
      and ura.starts_at <= now()
      and (ura.ends_at is null or ura.ends_at > now())
      and (
        ura.scope_type = 'global'
        or (
          p_node_id is not null
          and pitikorana.node_is_within_scope(p_node_id, ura.scope_node_id)
        )
      )
  );
$$;

create or replace function pitikorana.person_is_within_node(
  p_person_id uuid,
  p_scope_node_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from pitikorana.people person
    where person.id = p_person_id
      and (
        pitikorana.node_is_within_scope(person.razambe_id, p_scope_node_id)
        or pitikorana.node_is_within_scope(person.taranaka_id, p_scope_node_id)
        or pitikorana.node_is_within_scope(person.sampana_id, p_scope_node_id)
        or exists (
          select 1
          from pitikorana.person_family_nodes pfn
          where pfn.person_id = person.id
            and pitikorana.node_is_within_scope(pfn.node_id, p_scope_node_id)
        )
      )
  );
$$;

create or replace function pitikorana.has_role_for_person(
  p_role_code text,
  p_person_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from pitikorana.user_role_assignments ura
    join pitikorana.profiles profile on profile.id = ura.profile_id and profile.active
    where ura.profile_id = auth.uid()
      and ura.role_code = p_role_code
      and ura.active
      and ura.starts_at <= now()
      and (ura.ends_at is null or ura.ends_at > now())
      and (
        ura.scope_type = 'global'
        or pitikorana.person_is_within_node(p_person_id, ura.scope_node_id)
      )
  );
$$;

create or replace function pitikorana.can_read_person(p_person_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from pitikorana.people person
    where person.id = p_person_id
      and person.deleted_at is null
      and (
        person.id = pitikorana.current_person_id()
        or pitikorana.has_any_role(array['functional_admin', 'census_agent'])
        or pitikorana.has_role_for_person('genealogy_validator', person.id)
        or (
          pitikorana.has_role('member')
          and person.consent_status in ('granted', 'deceased')
        )
      )
  );
$$;

create or replace function pitikorana.can_edit_person(p_person_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from pitikorana.people person
    where person.id = p_person_id
      and person.deleted_at is null
      and (
        person.id = pitikorana.current_person_id()
        or pitikorana.has_role('functional_admin')
        or (
          pitikorana.has_role('census_agent')
          and person.created_by = pitikorana.current_profile_id()
          and person.census_status in ('draft', 'submitted')
        )
      )
  );
$$;

create or replace function pitikorana.shares_taranaka_with_current_person(
  p_person_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from pitikorana.people current_person
    join pitikorana.people target
      on target.id = p_person_id
     and target.taranaka_id is not null
     and target.taranaka_id = current_person.taranaka_id
    where current_person.id = pitikorana.current_person_id()
  );
$$;

create or replace function pitikorana.can_view_contact(
  p_person_id uuid,
  p_visibility pitikorana.visibility_scope
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select
    p_person_id = pitikorana.current_person_id()
    or pitikorana.has_role('functional_admin')
    or (
      p_visibility = 'validated_members'
      and pitikorana.has_role('member')
      and pitikorana.can_read_person(p_person_id)
    )
    or (
      p_visibility = 'taranaka'
      and pitikorana.has_role('member')
      and pitikorana.shares_taranaka_with_current_person(p_person_id)
    )
    or (
      p_visibility = 'verification_team'
      and (
        pitikorana.has_role('census_agent')
        or pitikorana.has_role_for_person('genealogy_validator', p_person_id)
      )
    );
$$;

create or replace function pitikorana.is_functional_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select pitikorana.has_role('functional_admin');
$$;

create or replace function pitikorana.is_finance_manager()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select pitikorana.has_any_role(array['fundraising_manager', 'finance_validator']);
$$;

create or replace function pitikorana.set_profile_active(
  p_profile_id uuid,
  p_active boolean
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
begin
  if not pitikorana.is_functional_admin() then
    raise exception 'not_authorized';
  end if;
  update pitikorana.profiles
  set active = p_active,
      updated_at = now()
  where id = p_profile_id;
  insert into pitikorana.audit_logs(actor_id, entity_type, entity_id, action, new_values)
  values (
    auth.uid(),
    'profile',
    p_profile_id,
    'active_changed',
    jsonb_build_object('active', p_active)
  );
end;
$$;

create or replace function pitikorana.audit_authorization_change()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
begin
  insert into pitikorana.audit_logs(
    actor_id, entity_type, entity_id, action, old_values, new_values
  ) values (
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

create trigger user_role_assignments_audit
after insert or update on pitikorana.user_role_assignments
for each row execute function pitikorana.audit_authorization_change();

create trigger community_function_assignments_audit
after insert or update on pitikorana.community_function_assignments
for each row execute function pitikorana.audit_authorization_change();

create or replace function pitikorana.list_taranaka_referents(p_taranaka_id uuid)
returns table (
  profile_id uuid,
  display_name text,
  function_code text,
  label_fr text,
  label_mg text
)
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select
    profile.id,
    profile.display_name,
    assignment.function_code,
    code.label_fr,
    code.label_mg
  from pitikorana.community_function_assignments assignment
  join pitikorana.profiles profile on profile.id = assignment.profile_id and profile.active
  join pitikorana.community_function_codes code on code.code = assignment.function_code
  where assignment.scope_type = 'taranaka'
    and assignment.scope_node_id = p_taranaka_id
    and assignment.function_code in ('genealogy_referent', 'technical_referent')
    and assignment.active
    and assignment.starts_at <= now()
    and (assignment.ends_at is null or assignment.ends_at > now())
    and (
      pitikorana.is_functional_admin()
      or pitikorana.person_is_within_node(pitikorana.current_person_id(), p_taranaka_id)
    );
$$;

create or replace function pitikorana.fundraising_project_totals()
returns table (
  project_id uuid,
  confirmed_amount numeric,
  contribution_count bigint,
  donor_count bigint
)
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select
    project.id,
    coalesce(sum(contribution.amount) filter (
      where contribution.status in ('confirmed', 'receipt_issued', 'corrected')
    ), 0),
    count(contribution.id) filter (
      where contribution.status in ('confirmed', 'receipt_issued', 'corrected')
    ),
    count(distinct coalesce(
      contribution.person_id::text,
      'name:' || contribution.donor_display_name
    )) filter (
      where contribution.status in ('confirmed', 'receipt_issued', 'corrected')
    )
  from pitikorana.fundraising_projects project
  left join pitikorana.contributions contribution on contribution.project_id = project.id
  where project.status in ('active', 'funded')
    and project.archived_at is null
  group by project.id;
$$;

create or replace function pitikorana.community_project_contributions(p_project_id uuid)
returns table (
  contribution_id uuid,
  donor_display text,
  amount numeric,
  amount_is_visible boolean,
  received_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select
    contribution.id,
    case
      when contribution.donor_name_visible then contribution.donor_display_name
      else null
    end,
    case
      when contribution.amount_visible then contribution.amount
      else null
    end,
    contribution.amount_visible,
    contribution.received_at
  from pitikorana.contributions contribution
  where contribution.project_id = p_project_id
    and contribution.status in ('confirmed', 'receipt_issued', 'corrected')
    and pitikorana.current_profile_id() is not null
  order by contribution.received_at desc;
$$;

create or replace function pitikorana.community_contribution_totals_by_scope(
  p_scope_type pitikorana.role_scope_type
)
returns table (
  node_id uuid,
  confirmed_amount numeric,
  contribution_count bigint
)
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select
    node.id,
    coalesce(sum(contribution.amount), 0),
    count(contribution.id)
  from pitikorana.family_reference_nodes node
  left join pitikorana.contributions contribution
    on (
      (p_scope_type = 'razambe' and contribution.razambe_id_snapshot = node.id)
      or (p_scope_type = 'taranaka' and contribution.taranaka_id_snapshot = node.id)
      or (p_scope_type = 'sampana' and contribution.sampana_id_snapshot = node.id)
    )
    and contribution.status in ('confirmed', 'receipt_issued', 'corrected')
  where p_scope_type in ('razambe', 'taranaka', 'sampana')
    and node.node_type = p_scope_type::text
    and (
      pitikorana.is_finance_manager()
      or pitikorana.is_functional_admin()
      or pitikorana.person_is_within_node(pitikorana.current_person_id(), node.id)
    )
  group by node.id;
$$;

-- Reinitialisation explicite des privileges avant les GRANT minimaux.
revoke all on all tables in schema pitikorana from PUBLIC, anon, authenticated;
revoke all on all sequences in schema pitikorana from PUBLIC, anon, authenticated;
revoke all on all functions in schema pitikorana from PUBLIC, anon, authenticated;
revoke all on schema pitikorana from PUBLIC, anon;
grant usage on schema pitikorana to anon, authenticated, service_role;

-- Lecture publique strictement limitee aux projets publiables et a leur total agrege.
grant select (
  id, code, title_fr, title_mg, description_fr, description_mg,
  target_amount, starts_on, ends_on, status, display_order,
  allow_general_contributions
) on pitikorana.fundraising_projects to anon, authenticated;
grant execute on function pitikorana.fundraising_project_totals() to anon, authenticated;

-- Referentiels non sensibles et profil courant.
grant select on pitikorana.system_roles to authenticated;
grant select on pitikorana.community_function_codes to authenticated;
grant select, update (display_name, preferred_language) on pitikorana.profiles to authenticated;
grant select on pitikorana.user_role_assignments to authenticated;
grant select on pitikorana.community_function_assignments to authenticated;
grant execute on function pitikorana.current_profile_id() to authenticated;
grant execute on function pitikorana.current_person_id() to authenticated;
grant execute on function pitikorana.has_role(text) to authenticated;
grant execute on function pitikorana.has_any_role(text[]) to authenticated;
grant execute on function pitikorana.has_role_in_scope(text, uuid) to authenticated;
grant execute on function pitikorana.node_is_within_scope(uuid, uuid) to authenticated;
grant execute on function pitikorana.person_is_within_node(uuid, uuid) to authenticated;
grant execute on function pitikorana.has_role_for_person(text, uuid) to authenticated;
grant execute on function pitikorana.can_read_person(uuid) to authenticated;
grant execute on function pitikorana.can_edit_person(uuid) to authenticated;
grant execute on function pitikorana.shares_taranaka_with_current_person(uuid) to authenticated;
grant execute on function pitikorana.can_view_contact(uuid, pitikorana.visibility_scope) to authenticated;
grant execute on function pitikorana.is_functional_admin() to authenticated;
grant execute on function pitikorana.is_finance_manager() to authenticated;
grant execute on function pitikorana.list_taranaka_referents(uuid) to authenticated;
grant execute on function pitikorana.community_project_contributions(uuid) to authenticated;
grant execute on function pitikorana.community_contribution_totals_by_scope(pitikorana.role_scope_type) to authenticated;
grant execute on function pitikorana.set_profile_active(uuid, boolean) to authenticated;

-- Privileges de tables; les policies ci-dessous imposent les droits reels.
grant select, insert, update on pitikorana.events to authenticated;
grant select, insert, update on pitikorana.field_agents to authenticated;
grant select, insert, update on pitikorana.people to authenticated;
grant select, insert, update on pitikorana.family_reference_nodes to authenticated;
grant select, insert, update on pitikorana.person_family_nodes to authenticated;
grant select, insert, update on pitikorana.data_sources to authenticated;
grant select, insert, update on pitikorana.person_relationships to authenticated;
grant select, insert, update on pitikorana.person_contacts to authenticated;
grant select, insert, update on pitikorana.person_skills to authenticated;
grant select, insert, update on pitikorana.person_interests to authenticated;
grant select, insert, update on pitikorana.person_needs to authenticated;
grant select, insert, update on pitikorana.consent_records to authenticated;
grant select, insert, update on pitikorana.files to authenticated;
grant select, insert, update on pitikorana.validation_requests to authenticated;
grant select on pitikorana.audit_logs to authenticated;
grant select, insert, update on pitikorana.change_requests to authenticated;
grant select, insert, update on pitikorana.change_request_items to authenticated;
grant select, insert on pitikorana.validation_decisions to authenticated;
grant select, insert on pitikorana.file_attachments to authenticated;
grant select on pitikorana.contribution_payment_methods to authenticated;
grant insert, update on pitikorana.fundraising_projects to authenticated;
grant select, insert, update on pitikorana.contribution_declarations to authenticated;
grant select, insert, update on pitikorana.contributions to authenticated;
grant select, insert, update on pitikorana.user_role_assignments to authenticated;
grant select, insert, update on pitikorana.community_function_assignments to authenticated;
grant usage, select on all sequences in schema pitikorana to authenticated;

-- Profils et autorisations.
create policy profiles_select_self_or_admin
on pitikorana.profiles for select to authenticated
using (
  id = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
);

create policy profiles_update_self
on pitikorana.profiles for update to authenticated
using (id = pitikorana.current_profile_id())
with check (id = pitikorana.current_profile_id());

create policy system_roles_read_authenticated
on pitikorana.system_roles for select to authenticated
using (pitikorana.current_profile_id() is not null);

create policy community_functions_read_authenticated
on pitikorana.community_function_codes for select to authenticated
using (pitikorana.current_profile_id() is not null);

create policy role_assignments_select_self_or_admin
on pitikorana.user_role_assignments for select to authenticated
using (
  profile_id = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
);

create policy role_assignments_insert_admin
on pitikorana.user_role_assignments for insert to authenticated
with check (
  pitikorana.is_functional_admin()
  and created_by = pitikorana.current_profile_id()
);

create policy role_assignments_update_admin
on pitikorana.user_role_assignments for update to authenticated
using (pitikorana.is_functional_admin())
with check (pitikorana.is_functional_admin());

create policy community_assignments_select_self_or_admin
on pitikorana.community_function_assignments for select to authenticated
using (
  profile_id = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
);

create policy community_assignments_insert_admin
on pitikorana.community_function_assignments for insert to authenticated
with check (
  pitikorana.is_functional_admin()
  and created_by = pitikorana.current_profile_id()
);

create policy community_assignments_update_admin
on pitikorana.community_function_assignments for update to authenticated
using (pitikorana.is_functional_admin())
with check (pitikorana.is_functional_admin());

-- Collecte.
create policy events_select_authenticated
on pitikorana.events for select to authenticated
using (pitikorana.current_profile_id() is not null);

create policy events_insert_admin
on pitikorana.events for insert to authenticated
with check (pitikorana.is_functional_admin());

create policy events_update_admin
on pitikorana.events for update to authenticated
using (pitikorana.is_functional_admin())
with check (pitikorana.is_functional_admin());

create policy field_agents_select_own_or_admin
on pitikorana.field_agents for select to authenticated
using (
  profile_id = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
);

create policy field_agents_insert_admin
on pitikorana.field_agents for insert to authenticated
with check (pitikorana.is_functional_admin());

create policy field_agents_update_admin
on pitikorana.field_agents for update to authenticated
using (pitikorana.is_functional_admin())
with check (pitikorana.is_functional_admin());

create policy people_select_authorized
on pitikorana.people for select to authenticated
using (pitikorana.can_read_person(id));

create policy people_insert_agent
on pitikorana.people for insert to authenticated
with check (
  pitikorana.has_any_role(array['census_agent', 'functional_admin'])
  and created_by = pitikorana.current_profile_id()
  and census_status in ('draft', 'submitted')
);

create policy people_update_authorized
on pitikorana.people for update to authenticated
using (pitikorana.can_edit_person(id))
with check (
  pitikorana.can_edit_person(id)
  and (
    census_status <> 'validated'
    or pitikorana.is_functional_admin()
  )
);

-- Genealogie.
create policy family_nodes_select_members
on pitikorana.family_reference_nodes for select to authenticated
using (pitikorana.current_profile_id() is not null);

create policy family_nodes_insert_agent
on pitikorana.family_reference_nodes for insert to authenticated
with check (
  pitikorana.has_any_role(array['census_agent', 'genealogy_validator', 'functional_admin'])
  and proposed_by = pitikorana.current_profile_id()
  and status = 'pending'
);

create policy family_nodes_update_validator
on pitikorana.family_reference_nodes for update to authenticated
using (
  pitikorana.is_functional_admin()
  or pitikorana.has_role_in_scope('genealogy_validator', id)
)
with check (
  pitikorana.is_functional_admin()
  or pitikorana.has_role_in_scope('genealogy_validator', id)
);

create policy person_family_nodes_select_authorized
on pitikorana.person_family_nodes for select to authenticated
using (pitikorana.can_read_person(person_id));

create policy person_family_nodes_insert_agent
on pitikorana.person_family_nodes for insert to authenticated
with check (
  pitikorana.has_any_role(array['census_agent', 'functional_admin'])
  and pitikorana.can_edit_person(person_id)
);

create policy person_family_nodes_update_validator
on pitikorana.person_family_nodes for update to authenticated
using (
  pitikorana.is_functional_admin()
  or pitikorana.has_role_in_scope('genealogy_validator', node_id)
)
with check (
  pitikorana.is_functional_admin()
  or pitikorana.has_role_in_scope('genealogy_validator', node_id)
);

create policy data_sources_select_team
on pitikorana.data_sources for select to authenticated
using (
  captured_by = pitikorana.current_profile_id()
  or pitikorana.has_any_role(array['genealogy_validator', 'functional_admin'])
);

create policy data_sources_insert_agent
on pitikorana.data_sources for insert to authenticated
with check (
  pitikorana.has_any_role(array['census_agent', 'genealogy_validator', 'functional_admin'])
  and captured_by = pitikorana.current_profile_id()
);

create policy data_sources_update_owner_or_admin
on pitikorana.data_sources for update to authenticated
using (
  captured_by = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
)
with check (
  captured_by = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
);

create policy relationships_select_authorized
on pitikorana.person_relationships for select to authenticated
using (
  pitikorana.can_read_person(person_id)
  and pitikorana.can_read_person(related_person_id)
);

create policy relationships_insert_agent
on pitikorana.person_relationships for insert to authenticated
with check (
  pitikorana.has_any_role(array['census_agent', 'functional_admin'])
  and created_by = pitikorana.current_profile_id()
  and validation_status = 'pending'
);

create policy relationships_update_validator
on pitikorana.person_relationships for update to authenticated
using (
  pitikorana.is_functional_admin()
  or pitikorana.has_role_for_person('genealogy_validator', person_id)
)
with check (
  pitikorana.is_functional_admin()
  or pitikorana.has_role_for_person('genealogy_validator', person_id)
);

-- Donnees personnelles.
create policy contacts_select_visibility
on pitikorana.person_contacts for select to authenticated
using (pitikorana.can_view_contact(person_id, visibility));

create policy contacts_insert_editor
on pitikorana.person_contacts for insert to authenticated
with check (pitikorana.can_edit_person(person_id));

create policy contacts_update_editor
on pitikorana.person_contacts for update to authenticated
using (pitikorana.can_edit_person(person_id))
with check (pitikorana.can_edit_person(person_id));

create policy skills_select_community
on pitikorana.person_skills for select to authenticated
using (pitikorana.can_read_person(person_id));

create policy skills_insert_editor
on pitikorana.person_skills for insert to authenticated
with check (pitikorana.can_edit_person(person_id));

create policy skills_update_editor
on pitikorana.person_skills for update to authenticated
using (pitikorana.can_edit_person(person_id))
with check (pitikorana.can_edit_person(person_id));

create policy interests_select_community
on pitikorana.person_interests for select to authenticated
using (pitikorana.can_read_person(person_id));

create policy interests_insert_editor
on pitikorana.person_interests for insert to authenticated
with check (pitikorana.can_edit_person(person_id));

create policy interests_update_editor
on pitikorana.person_interests for update to authenticated
using (pitikorana.can_edit_person(person_id))
with check (pitikorana.can_edit_person(person_id));

create policy needs_select_restricted
on pitikorana.person_needs for select to authenticated
using (
  person_id = pitikorana.current_person_id()
  or pitikorana.is_functional_admin()
  or (
    not sensitive
    and pitikorana.has_role_for_person('genealogy_validator', person_id)
  )
);

create policy needs_insert_editor
on pitikorana.person_needs for insert to authenticated
with check (pitikorana.can_edit_person(person_id));

create policy needs_update_editor
on pitikorana.person_needs for update to authenticated
using (pitikorana.can_edit_person(person_id))
with check (pitikorana.can_edit_person(person_id));

create policy consents_select_restricted
on pitikorana.consent_records for select to authenticated
using (
  person_id = pitikorana.current_person_id()
  or obtained_by = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
);

create policy consents_insert_agent_or_self
on pitikorana.consent_records for insert to authenticated
with check (
  person_id = pitikorana.current_person_id()
  or (
    pitikorana.has_role('census_agent')
    and obtained_by = pitikorana.current_profile_id()
  )
  or pitikorana.is_functional_admin()
);

create policy consents_update_owner_or_admin
on pitikorana.consent_records for update to authenticated
using (
  person_id = pitikorana.current_person_id()
  or obtained_by = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
)
with check (
  person_id = pitikorana.current_person_id()
  or obtained_by = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
);

create policy files_select_visibility
on pitikorana.files for select to authenticated
using (
  person_id is not null
  and pitikorana.can_view_contact(person_id, visibility)
);

create policy files_insert_editor
on pitikorana.files for insert to authenticated
with check (
  uploaded_by = pitikorana.current_profile_id()
  and person_id is not null
  and pitikorana.can_edit_person(person_id)
);

create policy files_update_uploader_or_admin
on pitikorana.files for update to authenticated
using (
  uploaded_by = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
)
with check (
  uploaded_by = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
);

-- Validation et corrections.
create policy validation_requests_select_team
on pitikorana.validation_requests for select to authenticated
using (
  requested_by = pitikorana.current_profile_id()
  or assigned_to = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
  or (
    person_id is not null
    and pitikorana.has_role_for_person('genealogy_validator', person_id)
  )
);

create policy validation_requests_insert_authenticated
on pitikorana.validation_requests for insert to authenticated
with check (
  requested_by = pitikorana.current_profile_id()
  and pitikorana.current_profile_id() is not null
  and (person_id is null or pitikorana.can_read_person(person_id))
);

create policy validation_requests_update_validator
on pitikorana.validation_requests for update to authenticated
using (
  assigned_to = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
  or (
    person_id is not null
    and pitikorana.has_role_for_person('genealogy_validator', person_id)
  )
)
with check (
  assigned_to = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
  or (
    person_id is not null
    and pitikorana.has_role_for_person('genealogy_validator', person_id)
  )
);

create policy change_requests_select_team
on pitikorana.change_requests for select to authenticated
using (
  submitted_by = pitikorana.current_profile_id()
  or assigned_to = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
  or pitikorana.has_role_for_person('genealogy_validator', person_id)
);

create policy change_requests_insert_authenticated
on pitikorana.change_requests for insert to authenticated
with check (
  submitted_by = pitikorana.current_profile_id()
  and status = 'pending'
);

create policy change_requests_update_validator
on pitikorana.change_requests for update to authenticated
using (
  assigned_to = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
  or pitikorana.has_role_for_person('genealogy_validator', person_id)
)
with check (
  (
    status = 'pending'
    or (
      decided_by = pitikorana.current_profile_id()
      and decided_by <> submitted_by
      and decided_at is not null
    )
  )
  and (
    assigned_to = pitikorana.current_profile_id()
    or pitikorana.is_functional_admin()
    or pitikorana.has_role_for_person('genealogy_validator', person_id)
  )
);

create policy change_items_select_via_request
on pitikorana.change_request_items for select to authenticated
using (
  exists (
    select 1
    from pitikorana.change_requests request
    where request.id = change_request_id
  )
);

create policy change_items_insert_submitter
on pitikorana.change_request_items for insert to authenticated
with check (
  exists (
    select 1
    from pitikorana.change_requests request
    where request.id = change_request_id
      and request.submitted_by = pitikorana.current_profile_id()
      and request.status = 'pending'
  )
);

create policy change_items_update_submitter_pending
on pitikorana.change_request_items for update to authenticated
using (
  exists (
    select 1
    from pitikorana.change_requests request
    where request.id = change_request_id
      and request.submitted_by = pitikorana.current_profile_id()
      and request.status = 'pending'
  )
)
with check (
  exists (
    select 1
    from pitikorana.change_requests request
    where request.id = change_request_id
      and request.submitted_by = pitikorana.current_profile_id()
      and request.status = 'pending'
  )
);

create policy validation_decisions_select_team
on pitikorana.validation_decisions for select to authenticated
using (
  decided_by = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
  or exists (
    select 1
    from pitikorana.change_requests request
    where request.id = change_request_id
      and request.submitted_by = pitikorana.current_profile_id()
  )
);

create policy validation_decisions_insert_validator
on pitikorana.validation_decisions for insert to authenticated
with check (
  decided_by = pitikorana.current_profile_id()
  and exists (
    select 1
    from pitikorana.change_requests request
    where request.id = change_request_id
      and request.submitted_by <> pitikorana.current_profile_id()
      and (
        pitikorana.is_functional_admin()
        or pitikorana.has_role_for_person('genealogy_validator', request.person_id)
      )
  )
);

create policy attachments_select_via_request
on pitikorana.file_attachments for select to authenticated
using (
  exists (
    select 1
    from pitikorana.change_requests request
    where request.id = change_request_id
  )
);

create policy attachments_insert_submitter
on pitikorana.file_attachments for insert to authenticated
with check (
  uploaded_by = pitikorana.current_profile_id()
  and exists (
    select 1
    from pitikorana.change_requests request
    where request.id = change_request_id
      and (
        request.submitted_by = pitikorana.current_profile_id()
        or request.assigned_to = pitikorana.current_profile_id()
      )
  )
);

-- Audit immuable depuis les acces applicatifs ordinaires.
create policy audit_logs_select_authorized
on pitikorana.audit_logs for select to authenticated
using (
  pitikorana.is_functional_admin()
  or (
    pitikorana.is_finance_manager()
    and entity_type in (
      'fundraising_projects',
      'contribution_declarations',
      'contributions',
      'receipt'
    )
  )
);

-- Cagnotte.
create policy payment_methods_select_authenticated
on pitikorana.contribution_payment_methods for select to authenticated
using (pitikorana.current_profile_id() is not null);

create policy projects_select_public
on pitikorana.fundraising_projects for select to anon, authenticated
using (
  status in ('active', 'funded')
  and archived_at is null
);

create policy projects_insert_manager
on pitikorana.fundraising_projects for insert to authenticated
with check (
  pitikorana.has_role('fundraising_manager')
  and created_by = pitikorana.current_profile_id()
);

create policy projects_update_manager
on pitikorana.fundraising_projects for update to authenticated
using (pitikorana.has_role('fundraising_manager'))
with check (pitikorana.has_role('fundraising_manager'));

create policy declarations_select_own_or_finance
on pitikorana.contribution_declarations for select to authenticated
using (
  submitted_by = pitikorana.current_profile_id()
  or pitikorana.is_finance_manager()
);

create policy declarations_insert_member
on pitikorana.contribution_declarations for insert to authenticated
with check (
  submitted_by = pitikorana.current_profile_id()
  and pitikorana.current_profile_id() is not null
  and status in ('declared', 'pending_verification')
);

create policy declarations_update_own_pending_or_finance
on pitikorana.contribution_declarations for update to authenticated
using (
  pitikorana.is_finance_manager()
  or (
    submitted_by = pitikorana.current_profile_id()
    and status in ('declared', 'pending_verification', 'clarification_requested')
  )
)
with check (
  pitikorana.is_finance_manager()
  or (
    submitted_by = pitikorana.current_profile_id()
    and status in ('declared', 'pending_verification')
  )
);

create policy contributions_select_finance
on pitikorana.contributions for select to authenticated
using (pitikorana.is_finance_manager());

create policy contributions_insert_validator
on pitikorana.contributions for insert to authenticated
with check (
  pitikorana.has_role('finance_validator')
  and verified_by = pitikorana.current_profile_id()
  and status = 'confirmed'
);

create policy contributions_update_validator
on pitikorana.contributions for update to authenticated
using (pitikorana.has_role('finance_validator'))
with check (
  pitikorana.has_role('finance_validator')
  and status in ('confirmed', 'receipt_issued', 'corrected', 'cancelled')
);

-- Aucun DELETE applicatif n'est accorde.
grant all on all tables in schema pitikorana to service_role;
grant all on all sequences in schema pitikorana to service_role;
grant all on all functions in schema pitikorana to service_role;

alter default privileges in schema pitikorana revoke all on tables from PUBLIC, anon, authenticated;
alter default privileges in schema pitikorana revoke all on sequences from PUBLIC, anon, authenticated;
alter default privileges in schema pitikorana revoke all on functions from PUBLIC, anon, authenticated;
alter default privileges in schema pitikorana grant all on tables to service_role;
alter default privileges in schema pitikorana grant all on sequences to service_role;
alter default privileges in schema pitikorana grant all on functions to service_role;

comment on table pitikorana.user_role_assignments is
  'Roles techniques cumulatifs, globaux ou limites a un Razambe, Taranaka ou Sampana.';
comment on table pitikorana.community_function_assignments is
  'Fonctions communautaires distinctes des droits techniques.';
comment on function pitikorana.community_project_contributions(uuid) is
  'Vue communautaire masquee. Les references de paiement et donnees internes ne sont jamais retournees.';
