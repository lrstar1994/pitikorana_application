-- PITIK'ORANA - statuts Razambe et Taranaka independants.
-- Migration locale uniquement. A appliquer apres 202607310011 et 202608010001.
-- Aucune ligne existante n'est mise a jour par cette migration.

begin;

alter table pitikorana.people
  add column if not exists razambe_identification_status text
    check (razambe_identification_status in ('known', 'to_identify')),
  add column if not exists taranaka_identification_status text
    check (taranaka_identification_status in ('known', 'to_identify')),
  add column if not exists ancestry_evidence jsonb
    check (ancestry_evidence is null or jsonb_typeof(ancestry_evidence) = 'object');

comment on column pitikorana.people.razambe_identification_status is
  'Choix explicite et independant : Razambe connu ou a identifier.';
comment on column pitikorana.people.taranaka_identification_status is
  'Choix explicite et independant : Taranaka connu ou a identifier.';
comment on column pitikorana.people.ancestry_evidence is
  'Indices prives : parents, grands-parents, origine, confirmateur et contact declare.';

create or replace function pitikorana.initialize_provisional_ancestry()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $function$
begin
  if new.is_provisional then
    if new.razambe_identification_status is null then
      new.razambe_identification_status := case when new.razambe_id is null then 'to_identify' else 'known' end;
    end if;
    if new.taranaka_identification_status is null then
      new.taranaka_identification_status := case when new.taranaka_id is null then 'to_identify' else 'known' end;
    end if;
    if new.razambe_identification_status = 'to_identify' then new.razambe_id := null; end if;
    if new.taranaka_identification_status = 'to_identify' then
      new.taranaka_id := null;
      new.sampana_id := null;
    end if;
    if new.razambe_identification_status = 'to_identify'
      or new.taranaka_identification_status = 'to_identify' then
      new.genealogy_status := 'insufficient_information';
    end if;
  end if;
  return new;
end;
$function$;

drop trigger if exists people_initialize_provisional_ancestry on pitikorana.people;
create trigger people_initialize_provisional_ancestry
before insert on pitikorana.people
for each row execute function pitikorana.initialize_provisional_ancestry();

revoke all on function pitikorana.initialize_provisional_ancestry()
  from PUBLIC, anon, authenticated;

alter function pitikorana.save_census_person(uuid, jsonb)
  rename to save_census_person_without_ancestry_status;
revoke all on function pitikorana.save_census_person_without_ancestry_status(uuid, jsonb)
  from PUBLIC, anon, authenticated;

create function pitikorana.save_census_person(
  p_person_id uuid,
  p_payload jsonb
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $function$
declare
  v_person_id uuid;
  v_razambe_status text;
  v_taranaka_status text;
  v_evidence jsonb;
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
begin
  if jsonb_typeof(v_payload) <> 'object' then raise exception 'person_payload_invalid'; end if;

  v_razambe_status := coalesce(nullif(v_payload ->> 'razambe_identification_status', ''),
    case when nullif(v_payload ->> 'razambe_id', '') is null then 'to_identify' else 'known' end);
  v_taranaka_status := coalesce(nullif(v_payload ->> 'taranaka_identification_status', ''),
    case when nullif(v_payload ->> 'taranaka_id', '') is null then 'to_identify' else 'known' end);
  if v_razambe_status not in ('known', 'to_identify')
    or v_taranaka_status not in ('known', 'to_identify') then
    raise exception 'ancestry_identification_status_invalid';
  end if;

  v_evidence := coalesce(v_payload -> 'ancestry_evidence', '{}'::jsonb);
  if jsonb_typeof(v_evidence) <> 'object'
    or pg_column_size(v_evidence) > 16000
    or v_evidence::text ~ '[<>]' then
    raise exception 'ancestry_evidence_invalid';
  end if;

  if v_razambe_status = 'known' and nullif(v_payload ->> 'razambe_id', '') is null then
    raise exception 'known_razambe_requires_reference';
  elsif v_razambe_status = 'to_identify' then
    v_payload := jsonb_set(v_payload, '{razambe_id}', 'null'::jsonb, true);
  end if;
  if v_taranaka_status = 'known' and nullif(v_payload ->> 'taranaka_id', '') is null then
    raise exception 'known_taranaka_requires_reference';
  elsif v_taranaka_status = 'to_identify' then
    v_payload := jsonb_set(v_payload, '{taranaka_id}', 'null'::jsonb, true);
    v_payload := jsonb_set(v_payload, '{sampana_id}', 'null'::jsonb, true);
  end if;

  v_person_id := pitikorana.save_census_person_without_ancestry_status(p_person_id, v_payload);
  update pitikorana.people
  set razambe_identification_status = v_razambe_status,
      taranaka_identification_status = v_taranaka_status,
      ancestry_evidence = v_evidence,
      genealogy_status = case
        when v_razambe_status = 'to_identify' or v_taranaka_status = 'to_identify'
          then 'insufficient_information'::pitikorana.genealogy_status
        when genealogy_status = 'insufficient_information'
          then 'pending'::pitikorana.genealogy_status
        else genealogy_status
      end
  where id = v_person_id;
  return v_person_id;
end;
$function$;

revoke all on function pitikorana.save_census_person(uuid, jsonb)
  from PUBLIC, anon, authenticated;
grant execute on function pitikorana.save_census_person(uuid, jsonb) to authenticated;

alter function pitikorana.submit_public_registration_request(text, uuid, uuid, jsonb, text)
  rename to submit_public_registration_request_without_ancestry_status;
revoke all on function pitikorana.submit_public_registration_request_without_ancestry_status(text, uuid, uuid, jsonb, text)
  from PUBLIC, anon, authenticated;

create function pitikorana.submit_public_registration_request(
  p_search_query text,
  p_client_token uuid,
  p_existing_candidate_token uuid,
  p_payload jsonb,
  p_website text default ''
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $function$
declare
  v_request_id uuid;
  v_razambe_status text := nullif(p_payload ->> 'razambeIdentificationStatus', '');
  v_taranaka_status text := nullif(p_payload ->> 'taranakaIdentificationStatus', '');
  v_proposed_razambe text := nullif(pg_catalog.btrim(p_payload ->> 'proposedRazambeName'), '');
  v_proposed_taranaka text := nullif(pg_catalog.btrim(p_payload ->> 'proposedTaranakaName'), '');
  v_payload jsonb := coalesce(p_payload, '{}'::jsonb);
  v_target_type text;
  v_person_id uuid;
  v_evidence jsonb;
begin
  if v_razambe_status not in ('known', 'to_identify')
    or v_taranaka_status not in ('known', 'to_identify') then
    raise exception 'public_registration_request_invalid';
  end if;
  if coalesce(pg_catalog.length(v_proposed_razambe), 0) > 200
    or coalesce(pg_catalog.length(v_proposed_taranaka), 0) > 200
    or coalesce(v_proposed_razambe, '') ~ '[<>]'
    or coalesce(v_proposed_taranaka, '') ~ '[<>]' then
    raise exception 'public_registration_request_invalid';
  end if;

  if v_razambe_status = 'known' then
    if nullif(v_payload ->> 'razambeId', '') is null and v_proposed_razambe is null then
      raise exception 'public_registration_request_invalid';
    end if;
  else
    v_payload := jsonb_set(v_payload, '{razambeId}', '""'::jsonb, true);
    v_payload := jsonb_set(v_payload, '{proposedRazambeName}', '""'::jsonb, true);
  end if;
  if v_taranaka_status = 'known' then
    if nullif(v_payload ->> 'taranakaId', '') is null and v_proposed_taranaka is null then
      raise exception 'public_registration_request_invalid';
    end if;
  else
    v_payload := jsonb_set(v_payload, '{taranakaId}', '""'::jsonb, true);
    v_payload := jsonb_set(v_payload, '{sampanaId}', '""'::jsonb, true);
    v_payload := jsonb_set(v_payload, '{proposedTaranakaName}', '""'::jsonb, true);
  end if;

  v_request_id := pitikorana.submit_public_registration_request_without_ancestry_status(
    p_search_query, p_client_token, p_existing_candidate_token, v_payload, p_website
  );

  update pitikorana.validation_requests
  set proposed_value = jsonb_set(
    jsonb_set(
      jsonb_set(
        jsonb_set(proposed_value, '{family,razambeIdentificationStatus}', to_jsonb(v_razambe_status), true),
        '{family,taranakaIdentificationStatus}', to_jsonb(v_taranaka_status), true
      ),
      '{family,proposedRazambeName}', to_jsonb(coalesce(v_proposed_razambe, '')), true
    ),
    '{family,proposedTaranakaName}', to_jsonb(coalesce(v_proposed_taranaka, '')), true
  )
  where id = v_request_id
  returning target_type, person_id into v_target_type, v_person_id;

  update pitikorana.validation_requests request
  set current_value = jsonb_set(
    jsonb_set(
      request.current_value,
      '{family,razambeIdentificationStatus}',
      to_jsonb(coalesce(person.razambe_identification_status,
        case when person.razambe_id is null then 'to_identify' else 'known' end)), true
    ),
    '{family,taranakaIdentificationStatus}',
    to_jsonb(coalesce(person.taranaka_identification_status,
      case when person.taranaka_id is null then 'to_identify' else 'known' end)), true
  )
  from pitikorana.people person
  where request.id = v_request_id and person.id = request.person_id;

  if v_target_type = 'provisional_person' then
    v_evidence := jsonb_build_object(
      'paternalGrandfather', coalesce(v_payload -> 'fullRecord' ->> 'paternalGrandfather', ''),
      'paternalGrandmother', coalesce(v_payload -> 'fullRecord' ->> 'paternalGrandmother', ''),
      'maternalGrandfather', coalesce(v_payload -> 'fullRecord' ->> 'maternalGrandfather', ''),
      'maternalGrandmother', coalesce(v_payload -> 'fullRecord' ->> 'maternalGrandmother', ''),
      'originVillage', coalesce(v_payload -> 'fullRecord' ->> 'originVillage', ''),
      'confirmingPerson', coalesce(v_payload -> 'fullRecord' ->> 'confirmingPerson', ''),
      'preferredContact', coalesce(v_payload ->> 'preferredContact', ''),
      'phone', coalesce(v_payload ->> 'phone', ''),
      'whatsapp', coalesce(v_payload -> 'fullRecord' ->> 'whatsapp', ''),
      'email', coalesce(v_payload ->> 'email', '')
    );
    update pitikorana.people
    set razambe_identification_status = v_razambe_status,
        taranaka_identification_status = v_taranaka_status,
        ancestry_evidence = v_evidence,
        genealogy_status = case
          when v_razambe_status = 'to_identify'
            or v_taranaka_status = 'to_identify'
            or (v_razambe_status = 'known' and razambe_id is null)
            or (v_taranaka_status = 'known' and taranaka_id is null)
            then 'insufficient_information'::pitikorana.genealogy_status
          else genealogy_status
        end
    where id = v_person_id and is_provisional;
  end if;
  return v_request_id;
end;
$function$;

revoke all on function pitikorana.submit_public_registration_request(text, uuid, uuid, jsonb, text)
  from PUBLIC, anon, authenticated;
grant execute on function pitikorana.submit_public_registration_request(text, uuid, uuid, jsonb, text)
  to anon, authenticated;

commit;
