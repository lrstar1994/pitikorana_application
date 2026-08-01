-- PATCH SUPABASE 6 — validations, corrections et audit.
-- Migration locale uniquement. Ne pas appliquer a distance sans validation.
-- Tous les objets applicatifs restent dans le schema pitikorana.

alter table pitikorana.validation_requests
  drop constraint if exists validation_requests_status_check;

update pitikorana.validation_requests
set status = case status
  when 'open' then 'pending'
  when 'clarification_requested' then 'needs_information'
  when 'resolved' then 'approved'
  else status
end;

alter table pitikorana.validation_requests
  add column target_type text,
  add column target_id uuid,
  add column current_value jsonb not null default '{}'::jsonb,
  add column proposed_value jsonb not null default '{}'::jsonb,
  add column source_id uuid references pitikorana.data_sources(id),
  add column informant_person_id uuid references pitikorana.people(id),
  add column priority smallint not null default 0 check (priority between 0 and 9),
  add column updated_at timestamptz not null default now(),
  add column decided_by uuid references pitikorana.profiles(id),
  add column resubmission_count integer not null default 0 check (resubmission_count >= 0),
  add constraint validation_requests_status_check
    check (status in (
      'pending',
      'approved',
      'rejected',
      'needs_information',
      'conflict',
      'cancelled'
    )),
  add constraint validation_requests_target_check
    check (
      target_type is null
      or target_type in (
        'person',
        'provisional_person',
        'family_reference_node',
        'person_family_node',
        'relationship'
      )
    );

alter table pitikorana.change_requests
  add column target_type text not null default 'person',
  add column target_id uuid,
  add column resubmission_count integer not null default 0 check (resubmission_count >= 0),
  add column last_submitted_at timestamptz not null default now(),
  add constraint change_requests_target_type_check
    check (target_type in ('person', 'relationship', 'family_reference_node', 'person_family_node'));

alter table pitikorana.validation_decisions
  alter column change_request_id drop not null,
  add column validation_request_id uuid references pitikorana.validation_requests(id),
  add constraint validation_decisions_single_request_check
    check (
      (change_request_id is not null and validation_request_id is null)
      or (change_request_id is null and validation_request_id is not null)
    );

create index validation_requests_queue_idx
  on pitikorana.validation_requests(status, priority desc, created_at);
create index validation_requests_person_idx
  on pitikorana.validation_requests(person_id, status, created_at desc);
create index validation_requests_target_idx
  on pitikorana.validation_requests(target_type, target_id, status);
create index validation_decisions_validation_request_idx
  on pitikorana.validation_decisions(validation_request_id, decided_at desc);
create index change_requests_queue_idx
  on pitikorana.change_requests(status, created_at);
create index audit_logs_person_timeline_idx
  on pitikorana.audit_logs(entity_id, created_at desc)
  where entity_type in ('people', 'person', 'person_relationships', 'person_family_nodes');

create or replace function pitikorana.validation_request_scope_node(
  p_person_id uuid,
  p_target_type text,
  p_target_id uuid,
  p_proposed_value jsonb
)
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select case
    when p_target_type = 'family_reference_node' then p_target_id
    when p_target_type = 'person_family_node'
      then nullif(p_proposed_value ->> 'node_id', '')::uuid
    else coalesce(person.sampana_id, person.taranaka_id, person.razambe_id)
  end
  from (select 1) seed_row
  left join pitikorana.people person on person.id = p_person_id;
$$;

create or replace function pitikorana.can_decide_validation(
  p_person_id uuid,
  p_target_type text,
  p_target_id uuid,
  p_proposed_value jsonb
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select
    pitikorana.is_functional_admin()
    or (
      p_person_id is not null
      and pitikorana.has_role_for_person('genealogy_validator', p_person_id)
    )
    or (
      pitikorana.validation_request_scope_node(
        p_person_id,
        p_target_type,
        p_target_id,
        p_proposed_value
      ) is not null
      and pitikorana.has_role_in_scope(
        'genealogy_validator',
        pitikorana.validation_request_scope_node(
          p_person_id,
          p_target_type,
          p_target_id,
          p_proposed_value
        )
      )
    );
$$;

create or replace function pitikorana.submit_validation_request(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_request_id uuid;
  v_person_id uuid;
  v_relationship_id uuid;
  v_target_id uuid;
  v_target_type text;
begin
  v_profile_id := pitikorana.current_profile_id();
  if v_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  if not pitikorana.has_any_role(array['census_agent', 'functional_admin']) then
    raise exception 'validation_submission_not_authorized';
  end if;
  if jsonb_typeof(coalesce(p_payload, '{}'::jsonb)) <> 'object' then
    raise exception 'invalid_validation_payload';
  end if;

  v_person_id := nullif(p_payload ->> 'person_id', '')::uuid;
  v_relationship_id := nullif(p_payload ->> 'relationship_id', '')::uuid;
  v_target_id := nullif(p_payload ->> 'target_id', '')::uuid;
  v_target_type := coalesce(nullif(p_payload ->> 'target_type', ''), 'person');

  if v_person_id is not null and not pitikorana.can_read_person(v_person_id) then
    raise exception 'validation_person_not_authorized';
  end if;
  if v_target_type not in (
    'person',
    'provisional_person',
    'family_reference_node',
    'person_family_node',
    'relationship'
  ) then
    raise exception 'invalid_validation_target';
  end if;

  insert into pitikorana.validation_requests (
    person_id,
    relationship_id,
    request_type,
    status,
    requested_by,
    assigned_to,
    target_type,
    target_id,
    current_value,
    proposed_value,
    source_id,
    informant_person_id,
    priority,
    updated_at
  ) values (
    v_person_id,
    v_relationship_id,
    coalesce(nullif(trim(p_payload ->> 'request_type'), ''), v_target_type),
    'pending',
    v_profile_id,
    nullif(p_payload ->> 'assigned_to', '')::uuid,
    v_target_type,
    v_target_id,
    coalesce(p_payload -> 'current_value', '{}'::jsonb),
    coalesce(p_payload -> 'proposed_value', '{}'::jsonb),
    nullif(p_payload ->> 'source_id', '')::uuid,
    nullif(p_payload ->> 'informant_person_id', '')::uuid,
    greatest(0, least(coalesce((p_payload ->> 'priority')::smallint, 0), 9)),
    now()
  )
  returning id into v_request_id;

  insert into pitikorana.audit_logs (
    actor_id,
    entity_type,
    entity_id,
    action,
    new_values
  ) values (
    v_profile_id,
    'validation_request',
    v_request_id,
    'validation_submitted',
    jsonb_build_object(
      'person_id', v_person_id,
      'target_type', v_target_type,
      'target_id', v_target_id,
      'request_type', coalesce(nullif(trim(p_payload ->> 'request_type'), ''), v_target_type),
      'status', 'pending'
    )
  );

  return v_request_id;
end;
$$;

create or replace function pitikorana.resubmit_validation_request(
  p_request_id uuid,
  p_current_value jsonb,
  p_proposed_value jsonb,
  p_decision_response text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_request pitikorana.validation_requests%rowtype;
begin
  v_profile_id := pitikorana.current_profile_id();
  if v_profile_id is null then
    raise exception 'not_authenticated';
  end if;

  select request_obj.*
  into v_request
  from pitikorana.validation_requests request_obj
  where request_obj.id = p_request_id
  for update;

  if not found then
    raise exception 'validation_request_not_found';
  end if;
  if v_request.requested_by <> v_profile_id and not pitikorana.is_functional_admin() then
    raise exception 'validation_resubmission_not_authorized';
  end if;
  if v_request.status <> 'needs_information' then
    raise exception 'validation_request_not_completable';
  end if;

  update pitikorana.validation_requests
  set current_value = coalesce(p_current_value, current_value),
      proposed_value = coalesce(p_proposed_value, proposed_value),
      decision_note = nullif(trim(p_decision_response), ''),
      status = 'pending',
      resolved_at = null,
      decided_by = null,
      updated_at = now(),
      resubmission_count = resubmission_count + 1
  where id = p_request_id;

  insert into pitikorana.audit_logs (
    actor_id, entity_type, entity_id, action, old_values, new_values
  ) values (
    v_profile_id,
    'validation_request',
    p_request_id,
    'validation_resubmitted',
    jsonb_build_object('status', v_request.status),
    jsonb_build_object('status', 'pending', 'response', nullif(trim(p_decision_response), ''))
  );

  return p_request_id;
end;
$$;

create or replace function pitikorana.apply_approved_validation(
  p_request pitikorana.validation_requests,
  p_profile_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_node_id uuid;
begin
  if p_request.target_type in ('person', 'provisional_person') then
    update pitikorana.people
    set census_status = 'validated',
        genealogy_status = case
          when p_request.request_type like '%genealogy%' then 'verified'::pitikorana.genealogy_status
          else genealogy_status
        end,
        is_provisional = case
          when p_request.target_type = 'provisional_person' then false
          else is_provisional
        end,
        updated_by = p_profile_id,
        updated_at = now()
    where id = coalesce(p_request.person_id, p_request.target_id);
  elsif p_request.target_type = 'relationship' then
    update pitikorana.person_relationships
    set validation_status = 'verified',
        validated_by = p_profile_id,
        validated_at = now(),
        updated_by = p_profile_id,
        updated_at = now()
    where id = coalesce(p_request.relationship_id, p_request.target_id)
      and archived_at is null;
  elsif p_request.target_type = 'family_reference_node' then
    update pitikorana.family_reference_nodes
    set status = 'verified',
        validated_by = p_profile_id,
        validated_at = now(),
        updated_at = now()
    where id = p_request.target_id;
  elsif p_request.target_type = 'person_family_node' then
    v_node_id := coalesce(
      p_request.target_id,
      nullif(p_request.proposed_value ->> 'node_id', '')::uuid
    );
    update pitikorana.person_family_nodes
    set status = 'verified',
        updated_at = now()
    where person_id = p_request.person_id
      and node_id = v_node_id
      and archived_at is null;
  else
    raise exception 'unsupported_validation_target';
  end if;
end;
$$;

create or replace function pitikorana.decide_validation_request(
  p_request_id uuid,
  p_decision text,
  p_note text default null
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_request pitikorana.validation_requests%rowtype;
  v_decision_status pitikorana.change_request_status;
begin
  v_profile_id := pitikorana.current_profile_id();
  if v_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  if p_decision not in ('approved', 'rejected', 'needs_information', 'conflict') then
    raise exception 'invalid_validation_decision';
  end if;
  if p_decision <> 'approved' and nullif(trim(p_note), '') is null then
    raise exception 'decision_note_required';
  end if;

  select request_obj.*
  into v_request
  from pitikorana.validation_requests request_obj
  where request_obj.id = p_request_id
  for update;

  if not found then
    raise exception 'validation_request_not_found';
  end if;
  if v_request.status not in ('pending', 'conflict') then
    raise exception 'validation_request_already_decided';
  end if;
  if v_request.requested_by = v_profile_id then
    raise exception 'self_validation_forbidden';
  end if;
  if not pitikorana.can_decide_validation(
    v_request.person_id,
    v_request.target_type,
    v_request.target_id,
    v_request.proposed_value
  ) then
    raise exception 'validation_decision_not_authorized';
  end if;

  v_decision_status := case p_decision
    when 'approved' then 'validated'::pitikorana.change_request_status
    when 'rejected' then 'rejected'::pitikorana.change_request_status
    when 'needs_information' then 'clarification_required'::pitikorana.change_request_status
    else 'conflict'::pitikorana.change_request_status
  end;

  insert into pitikorana.validation_decisions (
    validation_request_id,
    change_request_id,
    decision,
    note,
    decided_by,
    old_values,
    new_values,
    source
  ) values (
    p_request_id,
    null,
    v_decision_status,
    nullif(trim(p_note), ''),
    v_profile_id,
    v_request.current_value,
    v_request.proposed_value,
    case when v_request.source_id is null then null else v_request.source_id::text end
  );

  if p_decision = 'approved' then
    perform pitikorana.apply_approved_validation(v_request, v_profile_id);
  end if;

  update pitikorana.validation_requests
  set status = p_decision,
      decision_note = nullif(trim(p_note), ''),
      decided_by = v_profile_id,
      assigned_to = coalesce(assigned_to, v_profile_id),
      resolved_at = case
        when p_decision in ('approved', 'rejected') then now()
        else null
      end,
      updated_at = now()
  where id = p_request_id;

  insert into pitikorana.audit_logs (
    actor_id, entity_type, entity_id, action, old_values, new_values
  ) values (
    v_profile_id,
    'validation_request',
    p_request_id,
    'validation_' || p_decision,
    jsonb_build_object('status', v_request.status, 'value', v_request.current_value),
    jsonb_build_object(
      'status', p_decision,
      'value', v_request.proposed_value,
      'note', nullif(trim(p_note), '')
    )
  );

  if v_request.person_id is not null then
    insert into pitikorana.audit_logs (
      actor_id, entity_type, entity_id, action, old_values, new_values
    ) values (
      v_profile_id,
      'people',
      v_request.person_id,
      'validation_' || p_decision,
      v_request.current_value,
      jsonb_build_object(
        'request_id', p_request_id,
        'value', v_request.proposed_value,
        'note', nullif(trim(p_note), '')
      )
    );
  end if;

  return p_decision;
end;
$$;

create or replace function pitikorana.submit_change_request(p_payload jsonb)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_person_id uuid;
  v_request_id uuid;
  v_item jsonb;
  v_items jsonb;
  v_first_item jsonb;
begin
  v_profile_id := pitikorana.current_profile_id();
  if v_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  if jsonb_typeof(coalesce(p_payload, '{}'::jsonb)) <> 'object' then
    raise exception 'invalid_change_payload';
  end if;

  v_person_id := nullif(p_payload ->> 'person_id', '')::uuid;
  if v_person_id is null or not pitikorana.can_read_person(v_person_id) then
    raise exception 'change_person_not_authorized';
  end if;
  v_items := coalesce(p_payload -> 'items', '[]'::jsonb);
  if jsonb_typeof(v_items) <> 'array' or jsonb_array_length(v_items) = 0 then
    raise exception 'change_items_required';
  end if;
  if nullif(trim(p_payload ->> 'reason'), '') is null then
    raise exception 'change_reason_required';
  end if;

  v_first_item := v_items -> 0;
  insert into pitikorana.change_requests (
    person_id,
    field_or_relation_type,
    current_value,
    proposed_value,
    reason,
    source,
    submitted_by,
    assigned_to,
    status,
    confirming_person_id,
    additional_note,
    target_type,
    target_id,
    last_submitted_at
  ) values (
    v_person_id,
    coalesce(nullif(v_first_item ->> 'field_name', ''), v_first_item ->> 'item_type'),
    coalesce(v_first_item -> 'current_value', '{}'::jsonb),
    coalesce(v_first_item -> 'proposed_value', '{}'::jsonb),
    trim(p_payload ->> 'reason'),
    nullif(trim(p_payload ->> 'source'), ''),
    v_profile_id,
    nullif(p_payload ->> 'assigned_to', '')::uuid,
    'pending',
    nullif(p_payload ->> 'confirming_person_id', '')::uuid,
    nullif(trim(p_payload ->> 'additional_note'), ''),
    coalesce(nullif(p_payload ->> 'target_type', ''), 'person'),
    nullif(p_payload ->> 'target_id', '')::uuid,
    now()
  )
  returning id into v_request_id;

  for v_item in
    select item_value
    from jsonb_array_elements(v_items) item_value
  loop
    if coalesce(v_item ->> 'item_type', '') not in (
      'field', 'relationship', 'family_reference', 'duplicate'
    ) then
      raise exception 'invalid_change_item_type';
    end if;

    insert into pitikorana.change_request_items (
      change_request_id,
      item_type,
      field_name,
      relationship_id,
      current_person_id,
      proposed_person_id,
      current_reference_node_id,
      proposed_reference_node_id,
      current_value,
      proposed_value
    ) values (
      v_request_id,
      v_item ->> 'item_type',
      nullif(v_item ->> 'field_name', ''),
      nullif(v_item ->> 'relationship_id', '')::uuid,
      nullif(v_item ->> 'current_person_id', '')::uuid,
      nullif(v_item ->> 'proposed_person_id', '')::uuid,
      nullif(v_item ->> 'current_reference_node_id', '')::uuid,
      nullif(v_item ->> 'proposed_reference_node_id', '')::uuid,
      v_item -> 'current_value',
      v_item -> 'proposed_value'
    );
  end loop;

  insert into pitikorana.audit_logs (
    actor_id, entity_type, entity_id, action, new_values
  ) values (
    v_profile_id,
    'change_request',
    v_request_id,
    'change_requested',
    jsonb_build_object(
      'person_id', v_person_id,
      'reason', trim(p_payload ->> 'reason'),
      'items', v_items,
      'status', 'pending'
    )
  );

  insert into pitikorana.audit_logs (
    actor_id, entity_type, entity_id, action, new_values
  ) values (
    v_profile_id,
    'people',
    v_person_id,
    'change_requested',
    jsonb_build_object('request_id', v_request_id, 'items', v_items)
  );

  return v_request_id;
end;
$$;

create or replace function pitikorana.apply_change_request_items(
  p_request_id uuid,
  p_person_id uuid,
  p_profile_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_item pitikorana.change_request_items%rowtype;
  v_text_value text;
  v_uuid_value uuid;
  v_relationship_id uuid;
begin
  for v_item in
    select item_obj.*
    from pitikorana.change_request_items item_obj
    where item_obj.change_request_id = p_request_id
    order by item_obj.created_at, item_obj.id
  loop
    if v_item.item_type = 'field' then
      v_text_value := coalesce(
        v_item.proposed_value ->> 'value',
        case when jsonb_typeof(v_item.proposed_value) = 'string'
          then trim(both '"' from v_item.proposed_value::text)
          else null
        end
      );
      if v_item.field_name = 'family_name' then
        update pitikorana.people set family_name = v_text_value where id = p_person_id;
      elsif v_item.field_name = 'given_names' then
        update pitikorana.people set given_names = nullif(v_text_value, '') where id = p_person_id;
      elsif v_item.field_name = 'usage_name' then
        update pitikorana.people set usage_name = nullif(v_text_value, '') where id = p_person_id;
      elsif v_item.field_name = 'sex' then
        if v_text_value is not null and v_text_value not in ('male', 'female') then
          raise exception 'invalid_sex_value';
        end if;
        update pitikorana.people set sex = nullif(v_text_value, '') where id = p_person_id;
      elsif v_item.field_name = 'life_status' then
        update pitikorana.people
        set life_status = v_text_value
        where id = p_person_id and v_text_value in ('living', 'deceased', 'unknown');
      elsif v_item.field_name = 'birth_date' then
        update pitikorana.people set birth_date = nullif(v_text_value, '')::date where id = p_person_id;
      elsif v_item.field_name = 'birth_year' then
        update pitikorana.people set birth_year = nullif(v_text_value, '')::smallint where id = p_person_id;
      elsif v_item.field_name = 'birth_place' then
        update pitikorana.people set birth_place = nullif(v_text_value, '') where id = p_person_id;
      elsif v_item.field_name = 'city' then
        update pitikorana.people set city = nullif(v_text_value, '') where id = p_person_id;
      elsif v_item.field_name = 'region' then
        update pitikorana.people set region = nullif(v_text_value, '') where id = p_person_id;
      elsif v_item.field_name = 'country' then
        update pitikorana.people set country = nullif(v_text_value, '') where id = p_person_id;
      else
        raise exception 'unsupported_change_field';
      end if;
      update pitikorana.people
      set updated_by = p_profile_id, updated_at = now()
      where id = p_person_id;
    elsif v_item.item_type = 'family_reference' then
      v_uuid_value := v_item.proposed_reference_node_id;
      if v_item.field_name = 'razambe' then
        update pitikorana.people set razambe_id = v_uuid_value where id = p_person_id;
      elsif v_item.field_name = 'taranaka' then
        update pitikorana.people set taranaka_id = v_uuid_value where id = p_person_id;
      elsif v_item.field_name = 'sampana' then
        update pitikorana.people set sampana_id = v_uuid_value where id = p_person_id;
      else
        raise exception 'unsupported_reference_change';
      end if;
      update pitikorana.people
      set updated_by = p_profile_id, updated_at = now()
      where id = p_person_id;
    elsif v_item.item_type = 'relationship' then
      v_relationship_id := v_item.relationship_id;
      if v_relationship_id is null then
        select relationship_obj.id
        into v_relationship_id
        from pitikorana.person_relationships relationship_obj
        where relationship_obj.archived_at is null
          and (
            relationship_obj.person_id = p_person_id
            or relationship_obj.related_person_id = p_person_id
          )
          and (
            relationship_obj.relation_context ->> 'role' = v_item.field_name
            or (
              v_item.field_name = 'spouse'
              and relationship_obj.relationship_type = 'spouse'
            )
          )
        order by relationship_obj.created_at desc
        limit 1;
      end if;
      if v_relationship_id is null or v_item.proposed_person_id is null then
        raise exception 'structured_relationship_change_required';
      end if;
      if v_item.field_name in ('father', 'mother') then
        update pitikorana.person_relationships
        set person_id = v_item.proposed_person_id,
            validation_status = 'verified',
            validated_by = p_profile_id,
            validated_at = now(),
            updated_by = p_profile_id,
            updated_at = now()
        where id = v_relationship_id
          and related_person_id = p_person_id
          and relationship_type = 'parent';
      elsif v_item.field_name = 'spouse' then
        update pitikorana.person_relationships
        set person_id = case when person_id = p_person_id then person_id else v_item.proposed_person_id end,
            related_person_id = case when person_id = p_person_id then v_item.proposed_person_id else related_person_id end,
            validation_status = 'verified',
            validated_by = p_profile_id,
            validated_at = now(),
            updated_by = p_profile_id,
            updated_at = now()
        where id = v_relationship_id
          and relationship_type = 'spouse'
          and (person_id = p_person_id or related_person_id = p_person_id);
      else
        raise exception 'unsupported_relationship_change';
      end if;
      if not found then
        raise exception 'relationship_change_not_found';
      end if;
    elsif v_item.item_type = 'duplicate' then
      update pitikorana.people
      set duplicate_status = 'possible',
          updated_by = p_profile_id,
          updated_at = now()
      where id = p_person_id;
    end if;
  end loop;
end;
$$;

create or replace function pitikorana.decide_change_request(
  p_request_id uuid,
  p_decision text,
  p_note text default null
)
returns text
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_request pitikorana.change_requests%rowtype;
  v_status pitikorana.change_request_status;
  v_old_items jsonb;
  v_new_items jsonb;
begin
  v_profile_id := pitikorana.current_profile_id();
  if v_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  if p_decision not in ('approved', 'rejected', 'needs_information', 'conflict') then
    raise exception 'invalid_change_decision';
  end if;
  if p_decision <> 'approved' and nullif(trim(p_note), '') is null then
    raise exception 'decision_note_required';
  end if;

  select request_obj.*
  into v_request
  from pitikorana.change_requests request_obj
  where request_obj.id = p_request_id
  for update;

  if not found then
    raise exception 'change_request_not_found';
  end if;
  if v_request.status not in ('pending', 'conflict', 'clarification_required') then
    raise exception 'change_request_already_decided';
  end if;
  if v_request.submitted_by = v_profile_id then
    raise exception 'self_validation_forbidden';
  end if;
  if not (
    pitikorana.is_functional_admin()
    or pitikorana.has_role_for_person('genealogy_validator', v_request.person_id)
  ) then
    raise exception 'change_decision_not_authorized';
  end if;

  select
    coalesce(jsonb_agg(jsonb_build_object(
      'id', item_obj.id,
      'type', item_obj.item_type,
      'field', item_obj.field_name,
      'value', item_obj.current_value,
      'person_id', item_obj.current_person_id,
      'reference_node_id', item_obj.current_reference_node_id
    ) order by item_obj.created_at), '[]'::jsonb),
    coalesce(jsonb_agg(jsonb_build_object(
      'id', item_obj.id,
      'type', item_obj.item_type,
      'field', item_obj.field_name,
      'value', item_obj.proposed_value,
      'person_id', item_obj.proposed_person_id,
      'reference_node_id', item_obj.proposed_reference_node_id
    ) order by item_obj.created_at), '[]'::jsonb)
  into v_old_items, v_new_items
  from pitikorana.change_request_items item_obj
  where item_obj.change_request_id = p_request_id;

  if p_decision = 'approved' then
    perform pitikorana.apply_change_request_items(
      p_request_id,
      v_request.person_id,
      v_profile_id
    );
  end if;

  v_status := case p_decision
    when 'approved' then 'validated'::pitikorana.change_request_status
    when 'rejected' then 'rejected'::pitikorana.change_request_status
    when 'needs_information' then 'clarification_required'::pitikorana.change_request_status
    else 'conflict'::pitikorana.change_request_status
  end;

  insert into pitikorana.validation_decisions (
    change_request_id,
    validation_request_id,
    decision,
    note,
    decided_by,
    old_values,
    new_values,
    source
  ) values (
    p_request_id,
    null,
    v_status,
    nullif(trim(p_note), ''),
    v_profile_id,
    v_old_items,
    v_new_items,
    v_request.source
  );

  update pitikorana.change_requests
  set status = v_status,
      decision_note = nullif(trim(p_note), ''),
      decided_by = v_profile_id,
      decided_at = case
        when p_decision in ('approved', 'rejected') then now()
        else null
      end,
      updated_at = now()
  where id = p_request_id;

  insert into pitikorana.audit_logs (
    actor_id, entity_type, entity_id, action, old_values, new_values
  ) values (
    v_profile_id,
    'change_request',
    p_request_id,
    'change_' || p_decision,
    jsonb_build_object('status', v_request.status, 'items', v_old_items),
    jsonb_build_object(
      'status', v_status,
      'items', v_new_items,
      'note', nullif(trim(p_note), '')
    )
  );

  insert into pitikorana.audit_logs (
    actor_id, entity_type, entity_id, action, old_values, new_values
  ) values (
    v_profile_id,
    'people',
    v_request.person_id,
    'change_' || p_decision,
    v_old_items,
    jsonb_build_object(
      'request_id', p_request_id,
      'items', v_new_items,
      'note', nullif(trim(p_note), '')
    )
  );

  return v_status::text;
end;
$$;

create or replace function pitikorana.resubmit_change_request(
  p_request_id uuid,
  p_reason text,
  p_source text default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_request pitikorana.change_requests%rowtype;
begin
  v_profile_id := pitikorana.current_profile_id();
  if v_profile_id is null then
    raise exception 'not_authenticated';
  end if;

  select request_obj.*
  into v_request
  from pitikorana.change_requests request_obj
  where request_obj.id = p_request_id
  for update;

  if not found then
    raise exception 'change_request_not_found';
  end if;
  if v_request.submitted_by <> v_profile_id and not pitikorana.is_functional_admin() then
    raise exception 'change_resubmission_not_authorized';
  end if;
  if v_request.status <> 'clarification_required' then
    raise exception 'change_request_not_completable';
  end if;
  if nullif(trim(p_reason), '') is null then
    raise exception 'change_reason_required';
  end if;

  update pitikorana.change_requests
  set reason = trim(p_reason),
      source = coalesce(nullif(trim(p_source), ''), source),
      status = 'pending',
      decided_by = null,
      decided_at = null,
      decision_note = null,
      updated_at = now(),
      last_submitted_at = now(),
      resubmission_count = resubmission_count + 1
  where id = p_request_id;

  insert into pitikorana.audit_logs (
    actor_id, entity_type, entity_id, action, old_values, new_values
  ) values (
    v_profile_id,
    'change_request',
    p_request_id,
    'change_resubmitted',
    jsonb_build_object('status', v_request.status),
    jsonb_build_object('status', 'pending', 'reason', trim(p_reason))
  );

  return p_request_id;
end;
$$;

alter table pitikorana.validation_requests enable row level security;
alter table pitikorana.validation_decisions enable row level security;
alter table pitikorana.change_requests enable row level security;
alter table pitikorana.change_request_items enable row level security;
alter table pitikorana.audit_logs enable row level security;

drop policy if exists validation_requests_select_team on pitikorana.validation_requests;
drop policy if exists validation_requests_insert_authenticated on pitikorana.validation_requests;
drop policy if exists validation_requests_update_validator on pitikorana.validation_requests;
drop policy if exists change_requests_select_team on pitikorana.change_requests;
drop policy if exists change_requests_insert_authenticated on pitikorana.change_requests;
drop policy if exists change_requests_update_validator on pitikorana.change_requests;
drop policy if exists change_items_select_via_request on pitikorana.change_request_items;
drop policy if exists change_items_insert_submitter on pitikorana.change_request_items;
drop policy if exists change_items_update_submitter_pending on pitikorana.change_request_items;
drop policy if exists validation_decisions_select_team on pitikorana.validation_decisions;
drop policy if exists validation_decisions_insert_validator on pitikorana.validation_decisions;
drop policy if exists audit_logs_select_authorized on pitikorana.audit_logs;

create policy validation_requests_select_scoped
on pitikorana.validation_requests for select to authenticated
using (
  requested_by = pitikorana.current_profile_id()
  or assigned_to = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
  or (
    person_id is not null
    and pitikorana.has_role_for_person('genealogy_validator', person_id)
  )
  or (
    pitikorana.validation_request_scope_node(
      person_id,
      target_type,
      target_id,
      proposed_value
    ) is not null
    and pitikorana.has_role_in_scope(
      'genealogy_validator',
      pitikorana.validation_request_scope_node(
        person_id,
        target_type,
        target_id,
        proposed_value
      )
    )
  )
);

create policy change_requests_select_scoped
on pitikorana.change_requests for select to authenticated
using (
  submitted_by = pitikorana.current_profile_id()
  or assigned_to = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
  or pitikorana.has_role_for_person('genealogy_validator', person_id)
);

create policy change_items_select_scoped
on pitikorana.change_request_items for select to authenticated
using (
  exists (
    select 1
    from pitikorana.change_requests request_obj
    where request_obj.id = change_request_id
      and (
        request_obj.submitted_by = pitikorana.current_profile_id()
        or request_obj.assigned_to = pitikorana.current_profile_id()
        or pitikorana.is_functional_admin()
        or pitikorana.has_role_for_person('genealogy_validator', request_obj.person_id)
      )
  )
);

create policy validation_decisions_select_scoped
on pitikorana.validation_decisions for select to authenticated
using (
  decided_by = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
  or (
    validation_request_id is not null
    and exists (
      select 1
      from pitikorana.validation_requests request_obj
      where request_obj.id = validation_request_id
    )
  )
  or (
    change_request_id is not null
    and exists (
      select 1
      from pitikorana.change_requests request_obj
      where request_obj.id = change_request_id
    )
  )
);

create policy audit_logs_select_scoped
on pitikorana.audit_logs for select to authenticated
using (
  actor_id = pitikorana.current_profile_id()
  or pitikorana.is_functional_admin()
  or (
    entity_id is not null
    and entity_type in (
      'people',
      'person',
      'person_relationships',
      'person_family_nodes',
      'validation_request',
      'change_request'
    )
    and (
      pitikorana.has_role_for_person('genealogy_validator', entity_id)
      or entity_id = pitikorana.current_person_id()
    )
  )
);

revoke all on pitikorana.validation_requests from public, anon;
revoke all on pitikorana.validation_decisions from public, anon;
revoke all on pitikorana.change_requests from public, anon;
revoke all on pitikorana.change_request_items from public, anon;
revoke all on pitikorana.audit_logs from public, anon;

revoke insert, update, delete on pitikorana.validation_requests from authenticated;
revoke insert, update, delete on pitikorana.validation_decisions from authenticated;
revoke insert, update, delete on pitikorana.change_requests from authenticated;
revoke insert, update, delete on pitikorana.change_request_items from authenticated;
revoke insert, update, delete on pitikorana.audit_logs from authenticated;

grant select on pitikorana.validation_requests to authenticated;
grant select on pitikorana.validation_decisions to authenticated;
grant select on pitikorana.change_requests to authenticated;
grant select on pitikorana.change_request_items to authenticated;
grant select on pitikorana.audit_logs to authenticated;

revoke all on function pitikorana.validation_request_scope_node(uuid, text, uuid, jsonb) from public, anon;
revoke all on function pitikorana.can_decide_validation(uuid, text, uuid, jsonb) from public, anon;
revoke all on function pitikorana.submit_validation_request(jsonb) from public, anon;
revoke all on function pitikorana.resubmit_validation_request(uuid, jsonb, jsonb, text) from public, anon;
revoke all on function pitikorana.apply_approved_validation(pitikorana.validation_requests, uuid) from public, anon;
revoke all on function pitikorana.decide_validation_request(uuid, text, text) from public, anon;
revoke all on function pitikorana.submit_change_request(jsonb) from public, anon;
revoke all on function pitikorana.apply_change_request_items(uuid, uuid, uuid) from public, anon;
revoke all on function pitikorana.decide_change_request(uuid, text, text) from public, anon;
revoke all on function pitikorana.resubmit_change_request(uuid, text, text) from public, anon;

grant execute on function pitikorana.submit_validation_request(jsonb) to authenticated;
grant execute on function pitikorana.resubmit_validation_request(uuid, jsonb, jsonb, text) to authenticated;
grant execute on function pitikorana.decide_validation_request(uuid, text, text) to authenticated;
grant execute on function pitikorana.submit_change_request(jsonb) to authenticated;
grant execute on function pitikorana.decide_change_request(uuid, text, text) to authenticated;
grant execute on function pitikorana.resubmit_change_request(uuid, text, text) to authenticated;

comment on function pitikorana.decide_validation_request(uuid, text, text) is
  'Decide et applique une validation dans une transaction, avec controle du role, du scope et de l auto-validation.';
comment on function pitikorana.decide_change_request(uuid, text, text) is
  'Decide une correction, applique les elements approuves et conserve decision et audit dans la meme transaction.';
