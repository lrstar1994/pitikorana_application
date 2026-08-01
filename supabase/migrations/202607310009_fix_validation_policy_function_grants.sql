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
  with candidate_scope as (
    select case
      when p_target_type = 'family_reference_node' then p_target_id
      when p_target_type = 'person_family_node'
        then nullif(p_proposed_value ->> 'node_id', '')::uuid
      else coalesce(person.sampana_id, person.taranaka_id, person.razambe_id)
    end as node_id
    from (select 1) seed_row
    left join pitikorana.people person on person.id = p_person_id
  )
  select case
    when pitikorana.is_functional_admin() then candidate_scope.node_id
    when p_person_id is not null
      and pitikorana.has_role_for_person('genealogy_validator', p_person_id)
      then candidate_scope.node_id
    when candidate_scope.node_id is not null
      and pitikorana.has_role_in_scope('genealogy_validator', candidate_scope.node_id)
      then candidate_scope.node_id
    else null
  end
  from candidate_scope;
$$;

revoke all on function pitikorana.validation_request_scope_node(uuid, text, uuid, jsonb)
  from PUBLIC, anon, authenticated;

grant execute on function pitikorana.validation_request_scope_node(uuid, text, uuid, jsonb)
  to authenticated;
