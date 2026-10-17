begin;

create or replace function pitikorana.list_derived_siblings(p_person_id uuid)
returns table (
  person_id uuid,
  family_name text,
  given_names text,
  usage_name text,
  sex text,
  sibling_kind text,
  derived_status text,
  shared_father boolean,
  shared_mother boolean
)
language plpgsql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
begin
  if pitikorana.current_profile_id() is null then raise exception 'not_authenticated'; end if;
  if not pitikorana.can_read_person(p_person_id) then raise exception 'person_read_not_authorized'; end if;
  return query
  with active_parent_links as (
    select relation.person_id as parent_id, relation.related_person_id as child_id,
      relation.relation_context ->> 'role' as parent_role, relation.validation_status
    from pitikorana.person_relationships relation
    where relation.relationship_type = 'parent'
      and relation.archived_at is null
      and relation.validation_status in ('verified', 'pending')
      and relation.relation_context ->> 'role' in ('father', 'mother')
  ), shared_links as (
    select candidate.child_id as sibling_id, current_link.parent_role,
      current_link.validation_status as current_status, candidate.validation_status as sibling_status
    from active_parent_links current_link
    join active_parent_links candidate on candidate.parent_id = current_link.parent_id
      and candidate.parent_role = current_link.parent_role
      and candidate.child_id <> current_link.child_id
    where current_link.child_id = p_person_id
  ), classified as (
    select shared.sibling_id,
      bool_or(shared.parent_role = 'father') as has_father,
      bool_or(shared.parent_role = 'mother') as has_mother,
      bool_and(shared.current_status = 'verified' and shared.sibling_status = 'verified') as all_verified
    from shared_links shared group by shared.sibling_id
  )
  select person.id, person.family_name, person.given_names, person.usage_name, person.sex::text,
    case when classified.has_father and classified.has_mother then 'full'
      when classified.has_father then 'paternal_half' else 'maternal_half' end,
    case when classified.all_verified then 'verified' else 'pending' end,
    classified.has_father, classified.has_mother
  from classified join pitikorana.people person on person.id = classified.sibling_id
  where person.deleted_at is null and pitikorana.can_read_person(person.id)
  order by person.family_name, person.given_names, person.id;
end;
$$;

revoke all on function pitikorana.list_derived_siblings(uuid) from public, anon;
grant execute on function pitikorana.list_derived_siblings(uuid) to authenticated;
comment on function pitikorana.list_derived_siblings(uuid) is
  'Calcul en lecture seule de la fratrie depuis les liens parent-enfant actifs. Aucun lien sibling n''est créé.';
commit;