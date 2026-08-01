-- PITIK'ORANA - PATCH SUPABASE 5
-- Rattachements Razambe/Taranaka/Sampana et liens familiaux.
-- Migration locale uniquement. Ne pas appliquer a distance sans confirmation.

alter table pitikorana.people
  add column if not exists is_provisional boolean not null default false;

alter table pitikorana.family_reference_nodes
  add column if not exists sex text,
  add column if not exists spouse_name text,
  add column if not exists spouse_person_id uuid references pitikorana.people(id),
  add column if not exists spouse_origin_village text,
  add column if not exists source_note text,
  add column if not exists confirming_person text,
  add column if not exists proposal_note text;

alter table pitikorana.family_reference_nodes
  drop constraint if exists family_reference_nodes_sex_check;

alter table pitikorana.family_reference_nodes
  add constraint family_reference_nodes_sex_check
  check (sex is null or sex in ('male', 'female'));

alter table pitikorana.person_family_nodes
  add column if not exists archived_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

alter table pitikorana.person_relationships
  add column if not exists updated_by uuid references pitikorana.profiles(id),
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists relation_context jsonb not null default '{}'::jsonb,
  add column if not exists archived_at timestamptz;

create index person_family_nodes_active_node_idx
  on pitikorana.person_family_nodes(node_id, person_id)
  where archived_at is null;

create index relationships_active_person_idx
  on pitikorana.person_relationships(person_id, relationship_type)
  where archived_at is null;

create index relationships_active_related_idx
  on pitikorana.person_relationships(related_person_id, relationship_type)
  where archived_at is null;

create or replace function pitikorana.propose_family_reference_node(
  p_payload jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_node_id uuid;
  v_node_type text;
  v_parent_id uuid;
  v_parent_type text;
  v_name text;
  v_sex text;
begin
  v_profile_id := pitikorana.current_profile_id();
  if v_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  if not pitikorana.has_any_role(array['census_agent', 'genealogy_validator', 'functional_admin']) then
    raise exception 'family_node_create_not_authorized';
  end if;

  v_node_type := nullif(lower(trim(p_payload ->> 'node_type')), '');
  v_name := nullif(trim(p_payload ->> 'canonical_name'), '');
  v_parent_id := nullif(p_payload ->> 'parent_id', '')::uuid;
  v_sex := nullif(p_payload ->> 'sex', '');

  if v_node_type not in ('razambe', 'taranaka', 'sampana') or v_name is null then
    raise exception 'invalid_family_node';
  end if;
  if v_sex is not null and v_sex not in ('male', 'female') then
    raise exception 'invalid_sex';
  end if;

  if v_node_type = 'razambe' and v_parent_id is not null then
    raise exception 'razambe_must_not_have_parent';
  elsif v_node_type <> 'razambe' then
    select node_type into v_parent_type
    from pitikorana.family_reference_nodes
    where id = v_parent_id;
    if v_parent_type is null
       or (v_node_type = 'taranaka' and v_parent_type <> 'razambe')
       or (v_node_type = 'sampana' and v_parent_type <> 'taranaka') then
      raise exception 'invalid_family_node_parent';
    end if;
  end if;

  insert into pitikorana.family_reference_nodes (
    parent_id,
    node_type,
    canonical_name,
    alternate_names,
    status,
    proposed_by,
    sex,
    spouse_name,
    spouse_person_id,
    spouse_origin_village,
    source_note,
    confirming_person,
    proposal_note
  ) values (
    v_parent_id,
    v_node_type,
    v_name,
    case
      when nullif(trim(p_payload ->> 'alternate_name'), '') is null then '{}'::text[]
      else array[trim(p_payload ->> 'alternate_name')]
    end,
    'pending',
    v_profile_id,
    v_sex,
    nullif(trim(p_payload ->> 'spouse_name'), ''),
    nullif(p_payload ->> 'spouse_person_id', '')::uuid,
    nullif(trim(p_payload ->> 'spouse_origin_village'), ''),
    nullif(trim(p_payload ->> 'source'), ''),
    nullif(trim(p_payload ->> 'confirming_person'), ''),
    nullif(trim(p_payload ->> 'note'), '')
  )
  returning id into v_node_id;

  return v_node_id;
end;
$$;

create or replace function pitikorana.create_provisional_family_person(
  p_payload jsonb,
  p_profile_id uuid
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_person_id uuid;
  v_family_name text;
  v_sex text;
begin
  if p_profile_id is null or p_profile_id <> pitikorana.current_profile_id() then
    raise exception 'invalid_profile';
  end if;
  v_family_name := nullif(trim(p_payload ->> 'family_name'), '');
  v_sex := nullif(p_payload ->> 'sex', '');
  if v_family_name is null then
    raise exception 'provisional_family_name_required';
  end if;
  if v_sex is not null and v_sex not in ('male', 'female') then
    raise exception 'invalid_sex';
  end if;

  insert into pitikorana.people (
    family_name,
    given_names,
    sex,
    life_status,
    birth_year,
    completion_status,
    consent_status,
    genealogy_status,
    duplicate_status,
    census_status,
    is_provisional,
    created_by,
    updated_by
  ) values (
    v_family_name,
    nullif(trim(p_payload ->> 'given_names'), ''),
    v_sex,
    coalesce(nullif(p_payload ->> 'life_status', ''), 'unknown'),
    nullif(p_payload ->> 'birth_year', '')::smallint,
    'incomplete',
    'pending_absent_person',
    'pending',
    case when coalesce((p_payload ->> 'possible_duplicate')::boolean, false)
      then 'possible'::pitikorana.duplicate_status
      else 'none'::pitikorana.duplicate_status
    end,
    'draft',
    true,
    p_profile_id,
    p_profile_id
  )
  returning id into v_person_id;
  return v_person_id;
end;
$$;

create or replace function pitikorana.save_person_family_links(
  p_person_id uuid,
  p_family jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_node jsonb;
  v_relation jsonb;
  v_node_id uuid;
  v_related_id uuid;
  v_source_id uuid;
  v_subject_id uuid;
  v_object_id uuid;
  v_relation_type pitikorana.relationship_type;
  v_direction text;
  v_existing_id uuid;
  v_kept_relationship_ids uuid[] := '{}'::uuid[];
  v_razambe_id uuid;
  v_taranaka_id uuid;
  v_sampana_id uuid;
begin
  v_profile_id := pitikorana.current_profile_id();
  if v_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  if not pitikorana.can_edit_person(p_person_id) then
    raise exception 'person_update_not_authorized';
  end if;
  if jsonb_typeof(coalesce(p_family, '{}'::jsonb)) <> 'object' then
    raise exception 'invalid_family_payload';
  end if;

  v_razambe_id := nullif(p_family ->> 'razambe_id', '')::uuid;
  v_taranaka_id := nullif(p_family ->> 'taranaka_id', '')::uuid;
  v_sampana_id := nullif(p_family ->> 'sampana_id', '')::uuid;

  if v_taranaka_id is not null and not exists (
    select 1 from pitikorana.family_reference_nodes
    where id = v_taranaka_id and node_type = 'taranaka' and parent_id = v_razambe_id
  ) then
    raise exception 'incompatible_taranaka';
  end if;
  if v_sampana_id is not null and not exists (
    select 1 from pitikorana.family_reference_nodes
    where id = v_sampana_id and node_type = 'sampana' and parent_id = v_taranaka_id
  ) then
    raise exception 'incompatible_sampana';
  end if;

  update pitikorana.person_family_nodes
  set archived_at = now(), updated_at = now()
  where person_id = p_person_id
    and archived_at is null
    and node_id not in (
      select id from unnest(array_remove(array[v_razambe_id, v_taranaka_id, v_sampana_id], null)) id
    );

  foreach v_node_id in array array_remove(array[v_razambe_id, v_taranaka_id, v_sampana_id], null)
  loop
    insert into pitikorana.person_family_nodes (
      person_id, node_id, status, archived_at, updated_at
    ) values (
      p_person_id, v_node_id, 'pending', null, now()
    )
    on conflict (person_id, node_id) do update
      set archived_at = null,
          updated_at = now();
  end loop;

  for v_relation in
    select value from jsonb_array_elements(coalesce(p_family -> 'relationships', '[]'::jsonb))
  loop
    v_related_id := nullif(v_relation ->> 'related_person_id', '')::uuid;
    if v_related_id is null then
      v_related_id := pitikorana.create_provisional_family_person(
        coalesce(v_relation -> 'provisional_person', '{}'::jsonb),
        v_profile_id
      );
    end if;
    if v_related_id = p_person_id then
      raise exception 'self_relationship_not_allowed';
    end if;

    v_direction := coalesce(nullif(v_relation ->> 'direction', ''), 'other');
    if v_direction = 'parent' then
      v_subject_id := v_related_id;
      v_object_id := p_person_id;
      v_relation_type := 'parent';
    elsif v_direction = 'child' then
      v_subject_id := p_person_id;
      v_object_id := v_related_id;
      v_relation_type := 'parent';
    elsif v_direction = 'spouse' then
      v_subject_id := p_person_id;
      v_object_id := v_related_id;
      v_relation_type := 'spouse';
    elsif v_direction = 'sibling' then
      v_subject_id := p_person_id;
      v_object_id := v_related_id;
      v_relation_type := 'sibling';
    else
      raise exception 'invalid_relationship_direction';
    end if;

    v_source_id := null;
    if nullif(trim(v_relation ->> 'source'), '') is not null then
      insert into pitikorana.data_sources (
        source_type, description, informant_person_id, captured_by
      ) values (
        'field_declaration',
        trim(v_relation ->> 'source'),
        nullif(v_relation ->> 'informant_person_id', '')::uuid,
        v_profile_id
      )
      returning id into v_source_id;
    end if;

    select relation.id into v_existing_id
    from pitikorana.person_relationships relation
    where relation.person_id = v_subject_id
      and relation.related_person_id = v_object_id
      and relation.relationship_type = v_relation_type
    limit 1;

    if v_existing_id is null then
      insert into pitikorana.person_relationships (
        person_id,
        related_person_id,
        relationship_type,
        certainty,
        source_id,
        validation_status,
        relation_context,
        created_by,
        updated_by,
        archived_at
      ) values (
        v_subject_id,
        v_object_id,
        v_relation_type,
        greatest(0, least(coalesce((v_relation ->> 'certainty')::smallint, 50), 100)),
        v_source_id,
        'pending',
        coalesce(v_relation -> 'context', '{}'::jsonb),
        v_profile_id,
        v_profile_id,
        null
      )
      returning id into v_existing_id;
    else
      update pitikorana.person_relationships
      set source_id = coalesce(v_source_id, source_id),
          certainty = greatest(0, least(coalesce((v_relation ->> 'certainty')::smallint, certainty), 100)),
          relation_context = coalesce(v_relation -> 'context', relation_context),
          updated_by = v_profile_id,
          updated_at = now(),
          archived_at = null
      where id = v_existing_id
        and validation_status <> 'verified';
    end if;

    -- Une fratrie renseignee avec des parents communs produit aussi les liens
    -- parent-enfant correspondants. Le lien sibling reste un indice en attente,
    -- jamais la seule verite genealogique lorsque les parents sont connus.
    if v_direction = 'sibling'
       and coalesce(v_relation -> 'context' ->> 'shared_parents', 'unknown') in ('both', 'father', 'mother') then
      insert into pitikorana.person_relationships (
        person_id,
        related_person_id,
        relationship_type,
        certainty,
        validation_status,
        relation_context,
        created_by,
        updated_by
      )
      select
        parent_relation.person_id,
        v_related_id,
        'parent',
        50,
        'pending',
        jsonb_build_object(
          'role',
          parent_relation.relation_context ->> 'role',
          'derived_from',
          'shared_sibling_parents'
        ),
        v_profile_id,
        v_profile_id
      from pitikorana.person_relationships parent_relation
      where parent_relation.related_person_id = p_person_id
        and parent_relation.relationship_type = 'parent'
        and parent_relation.archived_at is null
        and (
          coalesce(v_relation -> 'context' ->> 'shared_parents', '') = 'both'
          or parent_relation.relation_context ->> 'role'
             = coalesce(v_relation -> 'context' ->> 'shared_parents', '')
        )
      on conflict (person_id, related_person_id, relationship_type) do nothing;
    end if;
    v_kept_relationship_ids := array_append(v_kept_relationship_ids, v_existing_id);
    v_existing_id := null;
  end loop;

  update pitikorana.person_relationships relation
  set archived_at = now(),
      updated_by = v_profile_id,
      updated_at = now()
  where relation.archived_at is null
    and relation.validation_status <> 'verified'
    and relation.created_by = v_profile_id
    and relation.relation_context ->> 'role' in ('father', 'mother', 'spouse', 'child', 'sibling')
    and (
      relation.person_id = p_person_id
      or relation.related_person_id = p_person_id
    )
    and not (relation.id = any(v_kept_relationship_ids));
end;
$$;

create or replace function pitikorana.save_census_person_family_bundle(
  p_person_id uuid,
  p_person jsonb,
  p_contacts jsonb,
  p_consents jsonb,
  p_family jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_person_id uuid;
begin
  v_person_id := pitikorana.save_census_person_bundle(
    p_person_id,
    p_person,
    p_contacts,
    p_consents
  );
  perform pitikorana.save_person_family_links(v_person_id, p_family);
  return v_person_id;
end;
$$;

create or replace function pitikorana.search_family_people_ids(
  p_query text,
  p_birth_year smallint default null,
  p_razambe_id uuid default null,
  p_taranaka_id uuid default null,
  p_sampana_id uuid default null,
  p_limit integer default 20
)
returns table (person_id uuid)
language sql
stable
security invoker
set search_path = pg_catalog, pitikorana
as $$
  select person.id
  from pitikorana.people person
  where person.deleted_at is null
    and (p_birth_year is null
      or person.birth_year = p_birth_year
      or extract(year from person.birth_date)::smallint = p_birth_year)
    and (p_razambe_id is null or person.razambe_id = p_razambe_id)
    and (p_taranaka_id is null or person.taranaka_id = p_taranaka_id)
    and (p_sampana_id is null or person.sampana_id = p_sampana_id)
    and (
      pitikorana.normalize_people_search(p_query) = ''
      or not exists (
        select 1
        from regexp_split_to_table(pitikorana.normalize_people_search(p_query), '\s+') token
        where pitikorana.normalize_people_search(concat_ws(
          ' ',
          person.family_name,
          person.given_names,
          person.usage_name,
          person.calling_name,
          array_to_string(person.alternate_names, ' '),
          (
            select string_agg(concat_ws(
              ' ',
              parent.family_name,
              parent.given_names,
              parent.usage_name,
              array_to_string(parent.alternate_names, ' ')
            ), ' ')
            from pitikorana.person_relationships parent_link
            join pitikorana.people parent on parent.id = parent_link.person_id
            where parent_link.related_person_id = person.id
              and parent_link.relationship_type = 'parent'
              and parent_link.archived_at is null
              and parent.deleted_at is null
          )
        )) not like '%' || token || '%'
      )
    )
  order by person.updated_at desc
  limit greatest(1, least(coalesce(p_limit, 20), 100));
$$;

revoke all on function pitikorana.propose_family_reference_node(jsonb) from public, anon;
revoke all on function pitikorana.create_provisional_family_person(jsonb, uuid) from public, anon;
revoke all on function pitikorana.save_person_family_links(uuid, jsonb) from public, anon;
revoke all on function pitikorana.save_census_person_family_bundle(uuid, jsonb, jsonb, jsonb, jsonb) from public, anon;
revoke all on function pitikorana.search_family_people_ids(text, smallint, uuid, uuid, uuid, integer) from public, anon;

grant execute on function pitikorana.propose_family_reference_node(jsonb) to authenticated;
grant execute on function pitikorana.save_census_person_family_bundle(uuid, jsonb, jsonb, jsonb, jsonb) to authenticated;
grant execute on function pitikorana.search_family_people_ids(text, smallint, uuid, uuid, uuid, integer) to authenticated;

comment on function pitikorana.save_person_family_links(uuid, jsonb) is
  'Synchronise les rattachements actifs et ajoute les liens familiaux en attente. Les liens verifies ne sont jamais ecrases.';
