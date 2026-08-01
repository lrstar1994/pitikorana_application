-- PITIK'ORANA - Correctif pré-test recherche personnes et références familiales.
-- Étend uniquement les deux RPC de recherche existantes.

create or replace function pitikorana.search_census_people_ids(
  p_query text,
  p_birth_year smallint default null,
  p_limit integer default 50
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
    and (
      p_birth_year is null
      or person.birth_year = p_birth_year
      or extract(year from person.birth_date)::smallint = p_birth_year
    )
    and (
      pitikorana.normalize_people_search(p_query) = ''
      or not exists (
        select 1
        from regexp_split_to_table(
          pitikorana.normalize_people_search(p_query),
          '\s+'
        ) token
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
              node.canonical_name,
              array_to_string(node.alternate_names, ' ')
            ), ' ')
            from pitikorana.family_reference_nodes node
            where node.id in (person.razambe_id, person.taranaka_id, person.sampana_id)
              or exists (
                select 1
                from pitikorana.person_family_nodes person_node
                where person_node.person_id = person.id
                  and person_node.node_id = node.id
                  and person_node.archived_at is null
              )
          ),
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
  limit greatest(1, least(coalesce(p_limit, 50), 100));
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
              node.canonical_name,
              array_to_string(node.alternate_names, ' ')
            ), ' ')
            from pitikorana.family_reference_nodes node
            where node.id in (person.razambe_id, person.taranaka_id, person.sampana_id)
              or exists (
                select 1
                from pitikorana.person_family_nodes person_node
                where person_node.person_id = person.id
                  and person_node.node_id = node.id
                  and person_node.archived_at is null
              )
          ),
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

revoke all on function pitikorana.search_census_people_ids(text, smallint, integer) from PUBLIC, anon;
revoke all on function pitikorana.search_family_people_ids(text, smallint, uuid, uuid, uuid, integer) from PUBLIC, anon;

grant execute on function pitikorana.search_census_people_ids(text, smallint, integer) to authenticated;
grant execute on function pitikorana.search_family_people_ids(text, smallint, uuid, uuid, uuid, integer) to authenticated;
