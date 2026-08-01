-- PITIK'ORANA - Patch Supabase 7
-- Fonctions communautaires et referents, distincts des roles systeme.
-- Migration locale uniquement. Ne pas appliquer a distance sans validation.

alter table pitikorana.community_function_assignments
  add column person_id uuid references pitikorana.people(id),
  add column updated_by uuid references pitikorana.profiles(id);

update pitikorana.community_function_assignments assignment
set person_id = profile.person_id
from pitikorana.profiles profile
where assignment.person_id is null
  and assignment.profile_id = profile.id
  and profile.person_id is not null;

alter table pitikorana.community_function_assignments
  alter column profile_id drop not null,
  alter column scope_node_id drop not null;

do $$
declare
  constraint_row record;
begin
  for constraint_row in
    select con.conname
    from pg_catalog.pg_constraint con
    join pg_catalog.pg_class rel on rel.oid = con.conrelid
    join pg_catalog.pg_namespace ns on ns.oid = rel.relnamespace
    where ns.nspname = 'pitikorana'
      and rel.relname = 'community_function_assignments'
      and con.contype = 'c'
      and (
        pg_catalog.pg_get_constraintdef(con.oid) ilike '%scope_type <>%global%'
        or pg_catalog.pg_get_constraintdef(con.oid) ilike '%ends_at%starts_at%'
      )
  loop
    execute format(
      'alter table pitikorana.community_function_assignments drop constraint %I',
      constraint_row.conname
    );
  end loop;
end;
$$;

alter table pitikorana.community_function_assignments
  add constraint community_function_assignments_identity_check
    check (person_id is not null or profile_id is not null),
  add constraint community_function_assignments_scope_check
    check (
      (scope_type = 'global' and scope_node_id is null)
      or (scope_type <> 'global' and scope_node_id is not null)
    ),
  add constraint community_function_assignments_dates_check
    check (ends_at is null or ends_at > starts_at);

drop index if exists pitikorana.community_function_assignment_active_unique;

create unique index community_function_assignment_active_unique
  on pitikorana.community_function_assignments(
    (coalesce(person_id, profile_id)),
    function_code,
    scope_type,
    (coalesce(scope_node_id, '00000000-0000-0000-0000-000000000000'::uuid))
  )
  where active;

create index community_function_assignments_person_history_idx
  on pitikorana.community_function_assignments(person_id, created_at desc);

create index community_function_assignments_active_scope_idx
  on pitikorana.community_function_assignments(scope_type, scope_node_id, function_code)
  where active;

insert into pitikorana.community_function_codes(code, label_fr, label_mg)
values
  ('genealogy_referent', 'Referent genealogie', 'Referent tetiarana'),
  ('technical_referent', 'Referent technique', 'Referent teknika'),
  ('historian', 'Historien', 'Mpitahiry tantara'),
  ('ambassador', 'Ambassadeur / Animateur', 'Ambasadaoro / Mpandrindra'),
  ('treasurer', 'Tresorier', 'Mpitahiry vola'),
  ('secretary', 'Secretaire', 'Sekretera'),
  ('validation_lead', 'Responsable de validation', 'Tompon''andraikitry ny fanamarinana'),
  ('other', 'Autre', 'Hafa')
on conflict (code) do nothing;

create or replace function pitikorana.assign_community_function(
  p_person_id uuid,
  p_function_code text,
  p_scope_type pitikorana.role_scope_type,
  p_scope_node_id uuid default null,
  p_starts_at timestamptz default now(),
  p_ends_at timestamptz default null,
  p_notes text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  current_profile uuid := pitikorana.current_profile_id();
  linked_profile uuid;
  assignment_id uuid;
  expected_node_type text;
begin
  if current_profile is null then
    raise exception 'authentication_required';
  end if;
  if not pitikorana.is_functional_admin() then
    raise exception 'not_authorized';
  end if;
  if not exists (
    select 1 from pitikorana.people person
    where person.id = p_person_id and person.deleted_at is null
  ) then
    raise exception 'person_not_found';
  end if;
  if not exists (
    select 1 from pitikorana.community_function_codes code
    where code.code = p_function_code and code.active
  ) then
    raise exception 'unknown_community_function';
  end if;
  if p_ends_at is not null and p_ends_at <= p_starts_at then
    raise exception 'invalid_assignment_period';
  end if;

  expected_node_type := case p_scope_type
    when 'razambe' then 'razambe'
    when 'taranaka' then 'taranaka'
    when 'sampana' then 'sampana'
    else null
  end;

  if p_scope_type = 'global' and p_scope_node_id is not null then
    raise exception 'global_scope_must_not_have_node';
  end if;
  if p_scope_type <> 'global' and (
    p_scope_node_id is null
    or not exists (
      select 1
      from pitikorana.family_reference_nodes node
      where node.id = p_scope_node_id
        and node.node_type = expected_node_type
    )
  ) then
    raise exception 'invalid_scope_node';
  end if;

  if exists (
    select 1
    from pitikorana.community_function_assignments existing
    where existing.person_id = p_person_id
      and existing.function_code = p_function_code
      and existing.scope_type = p_scope_type
      and existing.scope_node_id is not distinct from p_scope_node_id
      and existing.active
      and tstzrange(
        existing.starts_at,
        coalesce(existing.ends_at, 'infinity'::timestamptz),
        '[)'
      ) && tstzrange(
        p_starts_at,
        coalesce(p_ends_at, 'infinity'::timestamptz),
        '[)'
      )
  ) then
    raise exception 'duplicate_active_assignment';
  end if;

  select profile.id into linked_profile
  from pitikorana.profiles profile
  where profile.person_id = p_person_id
  order by profile.created_at
  limit 1;

  insert into pitikorana.community_function_assignments(
    profile_id,
    person_id,
    function_code,
    scope_type,
    scope_node_id,
    starts_at,
    ends_at,
    active,
    notes,
    created_by,
    updated_by
  )
  values (
    linked_profile,
    p_person_id,
    p_function_code,
    p_scope_type,
    p_scope_node_id,
    p_starts_at,
    p_ends_at,
    true,
    nullif(pg_catalog.btrim(p_notes), ''),
    current_profile,
    current_profile
  )
  returning id into assignment_id;

  return assignment_id;
end;
$$;

create or replace function pitikorana.update_community_function_assignment(
  p_assignment_id uuid,
  p_scope_type pitikorana.role_scope_type,
  p_scope_node_id uuid default null,
  p_starts_at timestamptz default null,
  p_ends_at timestamptz default null,
  p_notes text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  current_profile uuid := pitikorana.current_profile_id();
  current_assignment pitikorana.community_function_assignments%rowtype;
  next_starts_at timestamptz;
  expected_node_type text;
begin
  if current_profile is null then
    raise exception 'authentication_required';
  end if;
  if not pitikorana.is_functional_admin() then
    raise exception 'not_authorized';
  end if;

  select * into current_assignment
  from pitikorana.community_function_assignments assignment
  where assignment.id = p_assignment_id
  for update;

  if not found then
    raise exception 'assignment_not_found';
  end if;
  if not current_assignment.active then
    raise exception 'assignment_inactive';
  end if;

  next_starts_at := coalesce(p_starts_at, current_assignment.starts_at);
  if p_ends_at is not null and p_ends_at <= next_starts_at then
    raise exception 'invalid_assignment_period';
  end if;

  expected_node_type := case p_scope_type
    when 'razambe' then 'razambe'
    when 'taranaka' then 'taranaka'
    when 'sampana' then 'sampana'
    else null
  end;
  if p_scope_type = 'global' and p_scope_node_id is not null then
    raise exception 'global_scope_must_not_have_node';
  end if;
  if p_scope_type <> 'global' and (
    p_scope_node_id is null
    or not exists (
      select 1
      from pitikorana.family_reference_nodes node
      where node.id = p_scope_node_id
        and node.node_type = expected_node_type
    )
  ) then
    raise exception 'invalid_scope_node';
  end if;

  if exists (
    select 1
    from pitikorana.community_function_assignments existing
    where existing.id <> p_assignment_id
      and existing.person_id = current_assignment.person_id
      and existing.function_code = current_assignment.function_code
      and existing.scope_type = p_scope_type
      and existing.scope_node_id is not distinct from p_scope_node_id
      and existing.active
      and tstzrange(
        existing.starts_at,
        coalesce(existing.ends_at, 'infinity'::timestamptz),
        '[)'
      ) && tstzrange(
        next_starts_at,
        coalesce(p_ends_at, 'infinity'::timestamptz),
        '[)'
      )
  ) then
    raise exception 'duplicate_active_assignment';
  end if;

  update pitikorana.community_function_assignments
  set scope_type = p_scope_type,
      scope_node_id = p_scope_node_id,
      starts_at = next_starts_at,
      ends_at = p_ends_at,
      notes = nullif(pg_catalog.btrim(p_notes), ''),
      updated_by = current_profile,
      updated_at = now()
  where id = p_assignment_id;
end;
$$;

create or replace function pitikorana.end_community_function_assignment(
  p_assignment_id uuid,
  p_ends_at timestamptz default now()
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  current_profile uuid := pitikorana.current_profile_id();
  current_assignment pitikorana.community_function_assignments%rowtype;
begin
  if current_profile is null then
    raise exception 'authentication_required';
  end if;
  if not pitikorana.is_functional_admin() then
    raise exception 'not_authorized';
  end if;

  select * into current_assignment
  from pitikorana.community_function_assignments assignment
  where assignment.id = p_assignment_id
  for update;

  if not found then
    raise exception 'assignment_not_found';
  end if;
  if not current_assignment.active then
    raise exception 'assignment_already_ended';
  end if;
  if p_ends_at <= current_assignment.starts_at then
    raise exception 'invalid_assignment_period';
  end if;

  update pitikorana.community_function_assignments
  set active = false,
      ends_at = p_ends_at,
      updated_by = current_profile,
      updated_at = now()
  where id = p_assignment_id;
end;
$$;

drop function if exists pitikorana.list_taranaka_referents(uuid);

create function pitikorana.list_taranaka_referents(p_taranaka_id uuid)
returns table (
  assignment_id uuid,
  person_id uuid,
  profile_id uuid,
  display_name text,
  function_code text,
  label_fr text,
  label_mg text,
  starts_at timestamptz,
  ends_at timestamptz,
  contact_type text,
  contact_value text
)
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select
    assignment.id,
    person.id,
    profile.id,
    pg_catalog.btrim(
      concat_ws(
        ' ',
        nullif(person.family_name, ''),
        nullif(person.given_names, '')
      )
    ),
    assignment.function_code,
    code.label_fr,
    code.label_mg,
    assignment.starts_at,
    assignment.ends_at,
    visible_contact.contact_type,
    visible_contact.value
  from pitikorana.community_function_assignments assignment
  join pitikorana.community_function_codes code
    on code.code = assignment.function_code and code.active
  left join pitikorana.profiles profile
    on profile.id = assignment.profile_id and profile.active
  join pitikorana.people person
    on person.id = coalesce(assignment.person_id, profile.person_id)
   and person.deleted_at is null
  left join lateral (
    select contact.contact_type, contact.value
    from pitikorana.person_contacts contact
    where contact.person_id = person.id
      and contact.archived_at is null
      and pitikorana.can_view_contact(contact.person_id, contact.visibility)
    order by contact.preferred desc, contact.created_at
    limit 1
  ) visible_contact on true
  where assignment.scope_type = 'taranaka'
    and assignment.scope_node_id = p_taranaka_id
    and assignment.function_code in ('genealogy_referent', 'technical_referent')
    and assignment.active
    and assignment.starts_at <= now()
    and (assignment.ends_at is null or assignment.ends_at > now())
    and (
      pitikorana.is_functional_admin()
      or pitikorana.has_role('census_agent')
      or pitikorana.has_role_in_scope('genealogy_validator', p_taranaka_id)
      or (
        pitikorana.has_role('member')
        and pitikorana.person_is_within_node(
          pitikorana.current_person_id(),
          p_taranaka_id
        )
      )
    )
  order by assignment.function_code, person.family_name, person.given_names;
$$;

drop policy if exists community_assignments_select_self_or_admin
  on pitikorana.community_function_assignments;
drop policy if exists community_assignments_insert_admin
  on pitikorana.community_function_assignments;
drop policy if exists community_assignments_update_admin
  on pitikorana.community_function_assignments;
drop policy if exists community_assignments_select_authorized
  on pitikorana.community_function_assignments;

create policy community_assignments_select_authorized
on pitikorana.community_function_assignments
for select to authenticated
using (
  pitikorana.is_functional_admin()
  or profile_id = pitikorana.current_profile_id()
  or person_id = pitikorana.current_person_id()
);

alter table pitikorana.community_function_assignments enable row level security;

revoke all on pitikorana.community_function_codes from public, anon;
revoke all on pitikorana.community_function_assignments from public, anon;
revoke insert, update, delete on pitikorana.community_function_codes from authenticated;
revoke insert, update, delete on pitikorana.community_function_assignments from authenticated;
grant select on pitikorana.community_function_codes to authenticated;
grant select on pitikorana.community_function_assignments to authenticated;

revoke all on function pitikorana.assign_community_function(
  uuid, text, pitikorana.role_scope_type, uuid, timestamptz, timestamptz, text
) from public, anon, authenticated;
revoke all on function pitikorana.update_community_function_assignment(
  uuid, pitikorana.role_scope_type, uuid, timestamptz, timestamptz, text
) from public, anon, authenticated;
revoke all on function pitikorana.end_community_function_assignment(
  uuid, timestamptz
) from public, anon, authenticated;
revoke all on function pitikorana.list_taranaka_referents(uuid)
  from public, anon, authenticated;

grant execute on function pitikorana.assign_community_function(
  uuid, text, pitikorana.role_scope_type, uuid, timestamptz, timestamptz, text
) to authenticated;
grant execute on function pitikorana.update_community_function_assignment(
  uuid, pitikorana.role_scope_type, uuid, timestamptz, timestamptz, text
) to authenticated;
grant execute on function pitikorana.end_community_function_assignment(
  uuid, timestamptz
) to authenticated;
grant execute on function pitikorana.list_taranaka_referents(uuid)
  to authenticated;

comment on column pitikorana.community_function_assignments.person_id is
  'Personne PITIK''ORANA exercant la fonction, avec ou sans compte Auth.';
comment on table pitikorana.community_function_assignments is
  'Historique des fonctions communautaires. Ces fonctions ne conferent aucun role systeme.';
comment on function pitikorana.list_taranaka_referents(uuid) is
  'Referents actifs du Taranaka; le contact est retourne seulement si sa visibilite l''autorise.';
