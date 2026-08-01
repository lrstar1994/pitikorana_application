-- PITIK'ORANA - PATCH SUPABASE 3
-- Source unique people et attribution serveur created_by / updated_by.
-- Migration locale uniquement. Ne pas appliquer a distance sans confirmation.

create or replace function pitikorana.normalize_people_search(p_value text)
returns text
language sql
immutable
set search_path = pg_catalog, pitikorana
as $$
  select trim(
    regexp_replace(
      translate(
        lower(coalesce(p_value, '')),
        'àáâäãåçèéêëìíîïñòóôöõùúûüýÿ',
        'aaaaaaceeeeiiiinooooouuuuyy'
      ),
      '[^a-z0-9]+',
      ' ',
      'g'
    )
  );
$$;

create or replace function pitikorana.save_census_person(
  p_person_id uuid,
  p_payload jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_saved_id uuid;
  v_status text;
  v_family_name text;
  v_activity_ids text[];
  v_activity_domain_ids text[];
  v_skill_ids text[];
  v_shareable_skill_ids text[];
  v_interest_ids text[];
begin
  v_profile_id := pitikorana.current_profile_id();
  if v_profile_id is null then
    raise exception 'not_authenticated';
  end if;

  v_family_name := nullif(trim(p_payload ->> 'family_name'), '');
  if v_family_name is null then
    raise exception 'family_name_required';
  end if;

  v_status := coalesce(nullif(p_payload ->> 'census_status', ''), 'draft');
  if v_status not in ('draft', 'submitted', 'validated') then
    raise exception 'invalid_census_status';
  end if;

  if v_status = 'validated' and not pitikorana.is_functional_admin() then
    raise exception 'validation_not_authorized';
  end if;

  select coalesce(array_agg(value), '{}'::text[])
    into v_activity_ids
  from jsonb_array_elements_text(coalesce(p_payload -> 'activity_ids', '[]'::jsonb)) value;

  select coalesce(array_agg(value), '{}'::text[])
    into v_activity_domain_ids
  from jsonb_array_elements_text(coalesce(p_payload -> 'activity_domain_ids', '[]'::jsonb)) value;

  select coalesce(array_agg(value), '{}'::text[])
    into v_skill_ids
  from jsonb_array_elements_text(coalesce(p_payload -> 'skill_ids', '[]'::jsonb)) value;

  select coalesce(array_agg(value), '{}'::text[])
    into v_shareable_skill_ids
  from jsonb_array_elements_text(coalesce(p_payload -> 'shareable_skill_ids', '[]'::jsonb)) value
  where value = any(v_skill_ids);

  select coalesce(array_agg(value), '{}'::text[])
    into v_interest_ids
  from jsonb_array_elements_text(coalesce(p_payload -> 'interest_ids', '[]'::jsonb)) value;

  if p_person_id is null then
    if not pitikorana.has_any_role(array['census_agent', 'functional_admin']) then
      raise exception 'person_create_not_authorized';
    end if;

    insert into pitikorana.people (
      family_name,
      given_names,
      usage_name,
      alternate_names,
      sex,
      life_status,
      birth_date,
      birth_year,
      birth_place,
      current_address,
      city,
      region,
      country,
      razambe_id,
      taranaka_id,
      sampana_id,
      activity_ids,
      activity_domain_ids,
      skill_ids,
      shareable_skill_ids,
      interest_ids,
      census_status,
      created_by,
      updated_by
    ) values (
      v_family_name,
      nullif(trim(p_payload ->> 'given_names'), ''),
      nullif(trim(p_payload ->> 'usage_name'), ''),
      coalesce(
        array(select jsonb_array_elements_text(coalesce(p_payload -> 'alternate_names', '[]'::jsonb))),
        '{}'::text[]
      ),
      nullif(p_payload ->> 'sex', ''),
      coalesce(nullif(p_payload ->> 'life_status', ''), 'unknown'),
      nullif(p_payload ->> 'birth_date', '')::date,
      nullif(p_payload ->> 'birth_year', '')::smallint,
      nullif(trim(p_payload ->> 'birth_place'), ''),
      nullif(trim(p_payload ->> 'current_address'), ''),
      nullif(trim(p_payload ->> 'city'), ''),
      nullif(trim(p_payload ->> 'region'), ''),
      nullif(trim(p_payload ->> 'country'), ''),
      nullif(p_payload ->> 'razambe_id', '')::uuid,
      nullif(p_payload ->> 'taranaka_id', '')::uuid,
      nullif(p_payload ->> 'sampana_id', '')::uuid,
      v_activity_ids,
      v_activity_domain_ids,
      v_skill_ids,
      v_shareable_skill_ids,
      v_interest_ids,
      v_status,
      v_profile_id,
      v_profile_id
    )
    returning id into v_saved_id;
  else
    if not pitikorana.can_edit_person(p_person_id) then
      raise exception 'person_update_not_authorized';
    end if;

    update pitikorana.people
    set
      family_name = v_family_name,
      given_names = nullif(trim(p_payload ->> 'given_names'), ''),
      usage_name = nullif(trim(p_payload ->> 'usage_name'), ''),
      alternate_names = coalesce(
        array(select jsonb_array_elements_text(coalesce(p_payload -> 'alternate_names', '[]'::jsonb))),
        '{}'::text[]
      ),
      sex = nullif(p_payload ->> 'sex', ''),
      life_status = coalesce(nullif(p_payload ->> 'life_status', ''), 'unknown'),
      birth_date = nullif(p_payload ->> 'birth_date', '')::date,
      birth_year = nullif(p_payload ->> 'birth_year', '')::smallint,
      birth_place = nullif(trim(p_payload ->> 'birth_place'), ''),
      current_address = nullif(trim(p_payload ->> 'current_address'), ''),
      city = nullif(trim(p_payload ->> 'city'), ''),
      region = nullif(trim(p_payload ->> 'region'), ''),
      country = nullif(trim(p_payload ->> 'country'), ''),
      razambe_id = nullif(p_payload ->> 'razambe_id', '')::uuid,
      taranaka_id = nullif(p_payload ->> 'taranaka_id', '')::uuid,
      sampana_id = nullif(p_payload ->> 'sampana_id', '')::uuid,
      activity_ids = v_activity_ids,
      activity_domain_ids = v_activity_domain_ids,
      skill_ids = v_skill_ids,
      shareable_skill_ids = v_shareable_skill_ids,
      interest_ids = v_interest_ids,
      census_status = v_status,
      updated_by = v_profile_id
    where id = p_person_id
      and deleted_at is null
    returning id into v_saved_id;

    if v_saved_id is null then
      raise exception 'person_not_found';
    end if;
  end if;

  return v_saved_id;
end;
$$;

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
        where pitikorana.normalize_people_search(
          concat_ws(
            ' ',
            person.family_name,
            person.given_names,
            person.usage_name,
            person.calling_name,
            array_to_string(person.alternate_names, ' ')
          )
        ) not like '%' || token || '%'
      )
    )
  order by person.updated_at desc
  limit greatest(1, least(coalesce(p_limit, 50), 100));
$$;

create or replace function pitikorana.get_people_stats()
returns table (
  total_count bigint,
  draft_count bigint,
  submitted_count bigint,
  validated_count bigint
)
language sql
stable
security invoker
set search_path = pg_catalog, pitikorana
as $$
  select
    count(*),
    count(*) filter (where census_status = 'draft'),
    count(*) filter (where census_status = 'submitted'),
    count(*) filter (where census_status = 'validated')
  from pitikorana.people
  where deleted_at is null;
$$;

revoke insert, update on pitikorana.people from authenticated;
revoke all on function pitikorana.save_census_person(uuid, jsonb) from PUBLIC, anon;
revoke all on function pitikorana.search_census_people_ids(text, smallint, integer) from PUBLIC, anon;
revoke all on function pitikorana.get_people_stats() from PUBLIC, anon;

grant execute on function pitikorana.save_census_person(uuid, jsonb) to authenticated;
grant execute on function pitikorana.search_census_people_ids(text, smallint, integer) to authenticated;
grant execute on function pitikorana.get_people_stats() to authenticated;

comment on function pitikorana.save_census_person(uuid, jsonb) is
  'Cree ou modifie une fiche people en derivant created_by/updated_by exclusivement de auth.uid().';
