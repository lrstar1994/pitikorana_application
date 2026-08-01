-- Patch pré-test : date exacte ou année seule de décès.
-- Ne pas appliquer à distance sans validation manuelle.

alter table pitikorana.people
  add column if not exists death_year integer;

alter table pitikorana.people
  drop constraint if exists people_death_year_range_check,
  add constraint people_death_year_range_check
    check (death_year is null or death_year between 1000 and 9999) not valid,
  drop constraint if exists people_death_date_or_year_check,
  add constraint people_death_date_or_year_check
    check (death_date is null or death_year is null) not valid,
  drop constraint if exists people_living_without_death_fields_check,
  add constraint people_living_without_death_fields_check
    check (life_status = 'deceased' or (death_date is null and death_year is null)) not valid;

comment on column pitikorana.people.death_date is
  'Date exacte de décès lorsqu’elle est connue. Ne jamais fabriquer un 01/01.';
comment on column pitikorana.people.death_year is
  'Année de décès seule lorsque la date exacte est inconnue.';

-- Conserver le contrôle métier historique dans une fonction interne non appelable
-- par les rôles API, puis enrichir la RPC publique existante de façon atomique.
alter function pitikorana.save_census_person(uuid, jsonb)
  rename to save_census_person_without_death_fields;

revoke all on function pitikorana.save_census_person_without_death_fields(uuid, jsonb)
  from PUBLIC, anon, authenticated;

create function pitikorana.save_census_person(
  p_person_id uuid,
  p_payload jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_person_id uuid;
  v_life_status text;
  v_death_date date;
  v_death_year integer;
begin
  v_life_status := coalesce(nullif(p_payload ->> 'life_status', ''), 'unknown');
  if v_life_status not in ('living', 'deceased', 'unknown') then
    raise exception 'invalid_life_status';
  end if;

  if v_life_status = 'deceased' then
    v_death_date := nullif(p_payload ->> 'death_date', '')::date;
    if nullif(p_payload ->> 'death_year', '') is not null then
      if (p_payload ->> 'death_year') !~ '^[0-9]{4}$' then
        raise exception 'invalid_death_year';
      end if;
      v_death_year := (p_payload ->> 'death_year')::integer;
      if v_death_year not between 1000 and 9999 then
        raise exception 'invalid_death_year';
      end if;
    end if;
    if v_death_date is not null and v_death_year is not null then
      raise exception 'death_date_or_year_only';
    end if;
  end if;

  v_person_id := pitikorana.save_census_person_without_death_fields(p_person_id, p_payload);

  update pitikorana.people
  set
    death_date = case when v_life_status = 'deceased' then v_death_date else null end,
    death_year = case when v_life_status = 'deceased' then v_death_year else null end
  where id = v_person_id;

  return v_person_id;
end;
$$;

revoke all on function pitikorana.apply_change_request_items(uuid, uuid, uuid)
  from PUBLIC, anon, authenticated;

revoke all on function pitikorana.save_census_person(uuid, jsonb)
  from PUBLIC, anon;
grant execute on function pitikorana.save_census_person(uuid, jsonb)
  to authenticated;

-- Recompiler le bundle afin que son appel interne résolve bien la RPC enrichie.
create or replace function pitikorana.save_census_person_bundle(
  p_person_id uuid,
  p_person jsonb,
  p_contacts jsonb,
  p_consents jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_person_id uuid;
begin
  v_person_id := pitikorana.save_census_person(p_person_id, p_person);
  perform pitikorana.save_person_contacts_consents(v_person_id, p_contacts, p_consents);
  return v_person_id;
end;
$$;

revoke all on function pitikorana.save_census_person_bundle(uuid, jsonb, jsonb, jsonb)
  from PUBLIC, anon;
grant execute on function pitikorana.save_census_person_bundle(uuid, jsonb, jsonb, jsonb)
  to authenticated;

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
  v_life_status text;
  v_death_date date;
  v_death_year integer;
begin
  if p_profile_id is null or p_profile_id <> pitikorana.current_profile_id() then
    raise exception 'invalid_profile';
  end if;
  v_family_name := nullif(trim(p_payload ->> 'family_name'), '');
  v_sex := nullif(p_payload ->> 'sex', '');
  v_life_status := coalesce(nullif(p_payload ->> 'life_status', ''), 'unknown');
  if v_family_name is null then raise exception 'provisional_family_name_required'; end if;
  if v_sex is not null and v_sex not in ('male', 'female') then raise exception 'invalid_sex'; end if;
  if v_life_status not in ('living', 'deceased', 'unknown') then raise exception 'invalid_life_status'; end if;

  if v_life_status = 'deceased' then
    v_death_date := nullif(p_payload ->> 'death_date', '')::date;
    if nullif(p_payload ->> 'death_year', '') is not null then
      if (p_payload ->> 'death_year') !~ '^[0-9]{4}$' then raise exception 'invalid_death_year'; end if;
      v_death_year := (p_payload ->> 'death_year')::integer;
      if v_death_year not between 1000 and 9999 then raise exception 'invalid_death_year'; end if;
    end if;
    if v_death_date is not null and v_death_year is not null then raise exception 'death_date_or_year_only'; end if;
  end if;

  insert into pitikorana.people (
    family_name, given_names, sex, life_status, birth_year, death_date, death_year,
    completion_status, consent_status, genealogy_status, duplicate_status,
    census_status, is_provisional, created_by, updated_by
  ) values (
    v_family_name, nullif(trim(p_payload ->> 'given_names'), ''), v_sex, v_life_status,
    nullif(p_payload ->> 'birth_year', '')::smallint, v_death_date, v_death_year,
    'incomplete', 'pending_absent_person', 'pending',
    case when coalesce((p_payload ->> 'possible_duplicate')::boolean, false)
      then 'possible'::pitikorana.duplicate_status else 'none'::pitikorana.duplicate_status end,
    'draft', true, p_profile_id, p_profile_id
  ) returning id into v_person_id;
  return v_person_id;
end;
$$;

revoke all on function pitikorana.create_provisional_family_person(jsonb, uuid)
  from PUBLIC, anon, authenticated;


-- Étendre le mécanisme de correction existant aux informations de décès.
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
        set life_status = v_text_value,
            death_date = case when v_text_value = 'deceased' then death_date else null end,
            death_year = case when v_text_value = 'deceased' then death_year else null end
        where id = p_person_id and v_text_value in ('living', 'deceased', 'unknown');
      elsif v_item.field_name = 'death_date' then
        if (select life_status <> 'deceased' from pitikorana.people where id = p_person_id) then
          raise exception 'death_information_requires_deceased_status';
        end if;
        update pitikorana.people
        set death_date = nullif(v_text_value, '')::date,
            death_year = null
        where id = p_person_id;
      elsif v_item.field_name = 'death_year' then
        if v_text_value !~ '^[0-9]{4}$' or v_text_value::integer not between 1000 and 9999 then
          raise exception 'invalid_death_year';
        end if;
        if (select life_status <> 'deceased' from pitikorana.people where id = p_person_id) then
          raise exception 'death_information_requires_deceased_status';
        end if;
        update pitikorana.people
        set death_date = null,
            death_year = v_text_value::integer
        where id = p_person_id;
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
