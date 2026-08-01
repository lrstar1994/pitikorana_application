-- PITIK'ORANA - demande publique d'inscription.
-- Migration locale uniquement. Ne pas appliquer a distance sans revue manuelle.
-- Les tables metier restent privees ; seuls quatre RPC a surface minimale sont ouverts.

begin;

create table if not exists pitikorana.public_registration_rpc_events (
  id bigint generated always as identity primary key,
  client_token uuid not null,
  action text not null check (action in ('search', 'draft', 'submit')),
  normalized_query text,
  created_at timestamptz not null default now()
);

create table if not exists pitikorana.public_registration_candidate_tokens (
  token uuid primary key default gen_random_uuid(),
  client_token uuid not null,
  person_id uuid not null references pitikorana.people(id) on delete cascade,
  normalized_query text not null,
  created_at timestamptz not null default now(),
  expires_at timestamptz not null default (now() + interval '2 hours')
);

create table if not exists pitikorana.public_registration_drafts (
  request_id uuid primary key,
  client_token uuid not null,
  existing_candidate_token uuid,
  normalized_search_query text not null,
  payload jsonb not null check (jsonb_typeof(payload) = 'object'),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists public_registration_drafts_client_idx
  on pitikorana.public_registration_drafts(client_token, updated_at desc);
create index if not exists public_registration_rpc_events_window_idx
  on pitikorana.public_registration_rpc_events(action, created_at desc);
create index if not exists public_registration_rpc_events_client_idx
  on pitikorana.public_registration_rpc_events(client_token, action, created_at desc);
create index if not exists public_registration_candidate_tokens_client_idx
  on pitikorana.public_registration_candidate_tokens(client_token, expires_at desc);
create index if not exists public_registration_candidate_tokens_expiry_idx
  on pitikorana.public_registration_candidate_tokens(expires_at);

alter table pitikorana.public_registration_rpc_events enable row level security;
alter table pitikorana.public_registration_candidate_tokens enable row level security;
alter table pitikorana.public_registration_drafts enable row level security;

revoke all on table pitikorana.public_registration_rpc_events from PUBLIC, anon, authenticated;
revoke all on table pitikorana.public_registration_candidate_tokens from PUBLIC, anon, authenticated;
revoke all on table pitikorana.public_registration_drafts from PUBLIC, anon, authenticated;
revoke all on sequence pitikorana.public_registration_rpc_events_id_seq from PUBLIC, anon, authenticated;

create or replace function pitikorana.enforce_public_registration_rate_limit(
  p_client_token uuid,
  p_action text,
  p_normalized_query text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_client_count integer;
  v_global_count integer;
begin
  if p_client_token is null or p_action not in ('search', 'draft', 'submit') then
    raise exception 'public_registration_request_invalid';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended('pitikorana:public-registration:' || p_action, 0)
  );

  delete from pitikorana.public_registration_rpc_events
  where created_at < now() - interval '1 day';

  if p_action = 'search' then
    select count(*) into v_client_count
    from pitikorana.public_registration_rpc_events
    where client_token = p_client_token
      and action = 'search'
      and created_at >= now() - interval '1 minute';
    select count(*) into v_global_count
    from pitikorana.public_registration_rpc_events
    where action = 'search'
      and created_at >= now() - interval '1 minute';
    if v_client_count >= 8 or v_global_count >= 30
      or (select count(*) from pitikorana.public_registration_rpc_events where client_token = p_client_token and action = 'search' and created_at >= now() - interval '1 day') >= 40
      or (select count(*) from pitikorana.public_registration_rpc_events where action = 'search' and created_at >= now() - interval '1 day') >= 300 then
      raise exception 'public_registration_temporarily_unavailable';
    end if;
  elsif p_action = 'draft' then
    select count(*) into v_client_count
    from pitikorana.public_registration_rpc_events
    where client_token = p_client_token
      and action = 'draft'
      and created_at >= now() - interval '1 hour';
    select count(*) into v_global_count
    from pitikorana.public_registration_rpc_events
    where action = 'draft'
      and created_at >= now() - interval '1 minute';
    if v_client_count >= 20 or v_global_count >= 60 then
      raise exception 'public_registration_temporarily_unavailable';
    end if;
  else
    select count(*) into v_client_count
    from pitikorana.public_registration_rpc_events
    where client_token = p_client_token
      and action = 'submit'
      and created_at >= now() - interval '1 hour';
    select count(*) into v_global_count
    from pitikorana.public_registration_rpc_events
    where action = 'submit'
      and created_at >= now() - interval '1 minute';
    if v_client_count >= 3 or v_global_count >= 30 then
      raise exception 'public_registration_temporarily_unavailable';
    end if;
  end if;

  insert into pitikorana.public_registration_rpc_events(client_token, action, normalized_query)
  values (p_client_token, p_action, nullif(p_normalized_query, ''));
end;
$$;

drop function if exists pitikorana.search_public_registration_candidates(text, integer);

create or replace function pitikorana.search_public_registration_candidates(
  p_query text,
  p_client_token uuid,
  p_limit integer default 5
)
returns table (
  candidate_token uuid,
  family_name text,
  given_names text,
  usage_name text
)
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_query text := pitikorana.normalize_people_search(coalesce(p_query, ''));
  v_limit integer := greatest(1, least(coalesce(p_limit, 5), 5));
begin
  if p_client_token is null
    or char_length(v_query) < 5
    or char_length(v_query) > 120
    or v_query !~ '^[[:alnum:] ''-]+$'
    or exists (
      select 1
      from pg_catalog.regexp_split_to_table(v_query, '\s+') token
      where char_length(token) < 2
    )
    or (
      select count(*)
      from pg_catalog.regexp_split_to_table(v_query, '\s+') token
    ) > 6 then
    raise exception 'public_registration_search_invalid';
  end if;

  perform pitikorana.enforce_public_registration_rate_limit(p_client_token, 'search', v_query);

  delete from pitikorana.public_registration_candidate_tokens
  where expires_at < now();

  return query
  with candidates as (
    select person.id, person.family_name, coalesce(person.given_names, '') given_names,
      coalesce(person.usage_name, '') usage_name
    from pitikorana.people person
    where person.deleted_at is null
      and not person.is_demo
      and not person.is_provisional
      and person.census_status in ('submitted', 'validated')
      and not exists (
        select 1
        from pg_catalog.regexp_split_to_table(v_query, '\s+') token
        where pitikorana.normalize_people_search(concat_ws(
          ' ', person.family_name, person.given_names, person.usage_name,
          array_to_string(person.alternate_names, ' ')
        )) not like '%' || token || '%'
      )
    order by person.family_name, person.given_names
    limit v_limit
  ),
  issued_tokens as (
    insert into pitikorana.public_registration_candidate_tokens(
      token, client_token, person_id, normalized_query
    )
    select gen_random_uuid(), p_client_token, candidate.id, v_query
    from candidates candidate
    returning token, person_id
  )
  select issued.token, candidate.family_name, candidate.given_names, candidate.usage_name
  from issued_tokens issued
  join candidates candidate on candidate.id = issued.person_id
  order by candidate.family_name, candidate.given_names;
end;
$$;

create or replace function pitikorana.list_public_registration_references()
returns table (
  id uuid,
  parent_id uuid,
  node_type text,
  canonical_name text
)
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select node.id, node.parent_id, node.node_type, node.canonical_name
  from pitikorana.family_reference_nodes node
  where node.status = 'verified'
    and not node.is_demo
  order by
    case node.node_type when 'razambe' then 1 when 'taranaka' then 2 else 3 end,
    node.canonical_name;
$$;

drop function if exists pitikorana.save_public_registration_draft(text, uuid, uuid, jsonb, text);

create or replace function pitikorana.save_public_registration_draft(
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
as $$
declare
  v_query text := pitikorana.normalize_people_search(coalesce(p_search_query, ''));
  v_request_id uuid;
begin
  if p_client_token is null
    or nullif(btrim(coalesce(p_website, '')), '') is not null
    or p_payload is null
    or jsonb_typeof(p_payload) <> 'object'
    or pg_column_size(p_payload) > 50000
    or jsonb_typeof(coalesce(p_payload -> 'fullRecord', '{}'::jsonb)) <> 'object'
    or p_payload::text ~ '[<>]'
    or char_length(v_query) < 5 then
    raise exception 'public_registration_request_invalid';
  end if;

  begin
    v_request_id := nullif(p_payload ->> 'clientRequestId', '')::uuid;
  exception when invalid_text_representation then
    raise exception 'public_registration_request_invalid';
  end;
  if v_request_id is null then
    raise exception 'public_registration_request_invalid';
  end if;

  if not exists (
    select 1 from pitikorana.public_registration_rpc_events event
    where event.client_token = p_client_token
      and event.action = 'search'
      and event.normalized_query = v_query
      and event.created_at >= now() - interval '2 hours'
  ) then
    raise exception 'public_registration_search_required';
  end if;

  if p_existing_candidate_token is not null and not exists (
    select 1 from pitikorana.public_registration_candidate_tokens token
    where token.token = p_existing_candidate_token
      and token.client_token = p_client_token
      and token.normalized_query = v_query
      and token.expires_at >= now()
  ) then
    raise exception 'public_registration_candidate_invalid';
  end if;

  perform pitikorana.enforce_public_registration_rate_limit(p_client_token, 'draft', v_query);
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('pitikorana:public-registration-draft:' || v_request_id::text, 0));

  insert into pitikorana.public_registration_drafts(
    request_id, client_token, existing_candidate_token, normalized_search_query, payload
  ) values (
    v_request_id, p_client_token, p_existing_candidate_token, v_query, p_payload
  )
  on conflict (request_id) do update
  set existing_candidate_token = excluded.existing_candidate_token,
      normalized_search_query = excluded.normalized_search_query,
      payload = excluded.payload,
      updated_at = now()
  where pitikorana.public_registration_drafts.client_token = excluded.client_token
  returning request_id into v_request_id;

  if v_request_id is null then
    raise exception 'public_registration_request_invalid';
  end if;
  return v_request_id;
end;
$$;
drop function if exists pitikorana.submit_public_registration_request(text, uuid, jsonb, text);

create or replace function pitikorana.submit_public_registration_request(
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
as $$
declare
  v_search text := pitikorana.normalize_people_search(coalesce(p_search_query, ''));
  v_family_name text;
  v_given_names text;
  v_usage_name text;
  v_phone text;
  v_email text;
  v_birth_date date;
  v_birth_year smallint;
  v_razambe_id uuid;
  v_taranaka_id uuid;
  v_sampana_id uuid;
  v_person_id uuid;
  v_related_person_id uuid;
  v_request_id uuid;
  v_existing_request uuid;
  v_attachment_unknown boolean;
  v_possible_duplicates jsonb := '[]'::jsonb;
  v_current_value jsonb := '{}'::jsonb;
  v_relatives jsonb := '[]'::jsonb;
  v_relative jsonb;
  v_relative_kind text;
  v_relative_query text;
  v_relative_name text;
  v_relative_token uuid;
  v_client_request_id uuid;
begin
  if nullif(btrim(coalesce(p_website, '')), '') is not null then
    raise exception 'public_registration_request_invalid';
  end if;
  if p_client_token is null
    or p_payload is null
    or jsonb_typeof(p_payload) <> 'object'
    or pg_column_size(p_payload) > 50000
    or jsonb_typeof(coalesce(p_payload -> 'fullRecord', '{}'::jsonb)) <> 'object'
    or p_payload::text ~ '[<>]'
    or char_length(v_search) < 5
    or char_length(v_search) > 120
    or v_search !~ '^[[:alnum:] ''-]+$'
    or exists (select 1 from pg_catalog.regexp_split_to_table(v_search, '\s+') token where char_length(token) < 2)
    or (select count(*) from pg_catalog.regexp_split_to_table(v_search, '\s+') token) > 6 then
    raise exception 'public_registration_request_invalid';
  end if;

  begin
    v_client_request_id := nullif(p_payload ->> 'clientRequestId', '')::uuid;
  exception when others then
    raise exception 'public_registration_request_invalid';
  end;
  if v_client_request_id is null then
    raise exception 'public_registration_request_invalid';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_client_request_id::text, 0)
  );

  select request.id into v_existing_request
  from pitikorana.validation_requests request
  where request.request_type = 'public_registration'
    and request.proposed_value -> 'meta' ->> 'clientRequestId' = v_client_request_id::text
  order by request.created_at desc
  limit 1;
  if v_existing_request is not null then
    return v_existing_request;
  end if;

  if not exists (
    select 1 from pitikorana.public_registration_rpc_events event
    where event.client_token = p_client_token
      and event.action = 'search'
      and event.normalized_query = v_search
      and event.created_at >= now() - interval '2 hours'
  ) then
    raise exception 'public_registration_request_invalid';
  end if;

  perform pitikorana.enforce_public_registration_rate_limit(p_client_token, 'submit', null);

  v_family_name := btrim(regexp_replace(coalesce(p_payload ->> 'familyName', ''), '\s+', ' ', 'g'));
  v_given_names := btrim(regexp_replace(coalesce(p_payload ->> 'givenNames', ''), '\s+', ' ', 'g'));
  v_usage_name := nullif(btrim(regexp_replace(coalesce(p_payload ->> 'usageName', ''), '\s+', ' ', 'g')), '');
  v_phone := nullif(btrim(regexp_replace(coalesce(p_payload ->> 'phone', ''), '\s+', ' ', 'g')), '');
  v_email := nullif(lower(btrim(p_payload ->> 'email')), '');
  begin
    v_attachment_unknown := coalesce((p_payload ->> 'attachmentUnknown')::boolean, false);
  exception when others then
    raise exception 'public_registration_request_invalid';
  end;

  if v_family_name = '' or v_given_names = ''
    or char_length(v_family_name) > 120 or char_length(v_given_names) > 180
    or coalesce(char_length(v_usage_name), 0) > 120
    or concat_ws('', v_family_name, v_given_names, coalesce(v_usage_name, '')) ~ '[<>]' then
    raise exception 'public_registration_request_invalid';
  end if;
  if coalesce(p_payload ->> 'sex', '') not in ('male', 'female')
    or coalesce(p_payload ->> 'lifeStatus', '') not in ('living', 'deceased') then
    raise exception 'public_registration_request_invalid';
  end if;
  begin
    if nullif(p_payload ->> 'birthDate', '') is not null then
      v_birth_date := (p_payload ->> 'birthDate')::date;
      v_birth_year := extract(year from v_birth_date)::smallint;
    elsif coalesce(p_payload ->> 'birthYear', '') ~ '^[0-9]{4}$' then
      v_birth_year := (p_payload ->> 'birthYear')::smallint;
    else
      raise exception 'public_registration_request_invalid';
    end if;
  exception when datetime_field_overflow or invalid_datetime_format or numeric_value_out_of_range then
    raise exception 'public_registration_request_invalid';
  end;
  if v_birth_year < 1850 or v_birth_year > extract(year from current_date)::smallint
    or v_birth_date > current_date
    or nullif(btrim(p_payload ->> 'birthPlace'), '') is null
    or char_length(btrim(p_payload ->> 'birthPlace')) > 180
    or char_length(coalesce(btrim(p_payload ->> 'currentAddress'), '')) > 500 then
    raise exception 'public_registration_request_invalid';
  end if;
  if v_phone is null or v_phone !~ '^\+?[0-9][0-9 .()/-]{5,29}$'
    or v_email is null or char_length(v_email) > 254
    or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
    or coalesce(p_payload ->> 'preferredContact', '') not in ('sms', 'whatsapp', 'email')
    or concat_ws('', v_phone, v_email, p_payload ->> 'birthPlace', p_payload ->> 'currentAddress') ~ '[<>]' then
    raise exception 'public_registration_request_invalid';
  end if;
  begin
    if not coalesce((p_payload ->> 'consentVerification')::boolean, false)
      or not coalesce((p_payload ->> 'consentFamilyLinks')::boolean, false)
      or not coalesce((p_payload ->> 'consentReservedAccess')::boolean, false) then
      raise exception 'public_registration_request_invalid';
    end if;
  exception when invalid_text_representation then
    raise exception 'public_registration_request_invalid';
  end;

  begin
    v_razambe_id := nullif(p_payload ->> 'razambeId', '')::uuid;
    v_taranaka_id := nullif(p_payload ->> 'taranakaId', '')::uuid;
    v_sampana_id := nullif(p_payload ->> 'sampanaId', '')::uuid;
  exception when others then
    raise exception 'public_registration_request_invalid';
  end;
  if not v_attachment_unknown then
    if v_razambe_id is null or not exists (
      select 1 from pitikorana.family_reference_nodes node
      where node.id = v_razambe_id and node.node_type = 'razambe'
        and node.status = 'verified' and not node.is_demo
    ) then raise exception 'public_registration_request_invalid'; end if;
    if v_taranaka_id is not null and not exists (
      select 1 from pitikorana.family_reference_nodes node
      where node.id = v_taranaka_id and node.parent_id = v_razambe_id
        and node.node_type = 'taranaka' and node.status = 'verified' and not node.is_demo
    ) then raise exception 'public_registration_request_invalid'; end if;
    if v_sampana_id is not null and not exists (
      select 1 from pitikorana.family_reference_nodes node
      where node.id = v_sampana_id and node.parent_id = v_taranaka_id
        and node.node_type = 'sampana' and node.status = 'verified' and not node.is_demo
    ) then raise exception 'public_registration_request_invalid'; end if;
  else
    v_razambe_id := null; v_taranaka_id := null; v_sampana_id := null;
  end if;

  if jsonb_typeof(coalesce(p_payload -> 'relatives', '[]'::jsonb)) <> 'array'
    or jsonb_array_length(coalesce(p_payload -> 'relatives', '[]'::jsonb)) > 25 then
    raise exception 'public_registration_request_invalid';
  end if;

  for v_relative in
    select item from jsonb_array_elements(p_payload -> 'relatives') item
  loop
    v_relative_kind := v_relative ->> 'kind';
    v_relative_query := pitikorana.normalize_people_search(coalesce(v_relative ->> 'query', ''));
    v_relative_name := nullif(btrim(regexp_replace(coalesce(v_relative ->> 'provisionalName', ''), '\s+', ' ', 'g')), '');
    v_related_person_id := null;
    v_relative_token := null;

    if v_relative_kind is null
      or v_relative_kind not in ('father','mother','spouse','sibling','child')
      or char_length(v_relative_query) > 120
      or coalesce(char_length(v_relative_name), 0) > 220
      or concat_ws('', v_relative_query, coalesce(v_relative_name, '')) ~ '[<>]' then
      raise exception 'public_registration_request_invalid';
    end if;

    if nullif(v_relative ->> 'existingCandidateToken', '') is null and v_relative_name is null then
      if v_relative_kind in ('father', 'mother') then
        raise exception 'public_registration_request_invalid';
      else
        continue;
      end if;
    end if;

    if char_length(v_relative_query) < 5 or not exists (
      select 1 from pitikorana.public_registration_rpc_events event
      where event.client_token = p_client_token
        and event.action = 'search'
        and event.normalized_query = v_relative_query
        and event.created_at >= now() - interval '2 hours'
    ) then
      raise exception 'public_registration_request_invalid';
    end if;

    if nullif(v_relative ->> 'existingCandidateToken', '') is not null then
      begin
        v_relative_token := (v_relative ->> 'existingCandidateToken')::uuid;
      exception when others then
        raise exception 'public_registration_request_invalid';
      end;
      select token.person_id into v_related_person_id
      from pitikorana.public_registration_candidate_tokens token
      where token.token = v_relative_token
        and token.client_token = p_client_token
        and token.normalized_query = v_relative_query
        and token.expires_at >= now();
      if v_related_person_id is null then
        raise exception 'public_registration_request_invalid';
      end if;
      v_relative_name := null;
    end if;

    v_relatives := v_relatives || jsonb_build_array(jsonb_build_object(
      'kind', v_relative_kind,
      'query', v_relative_query,
      'existingPersonId', v_related_person_id,
      'provisionalName', v_relative_name
    ));
  end loop;

  if (select count(*) from jsonb_array_elements(v_relatives) item where item ->> 'kind' = 'father') <> 1
    or (select count(*) from jsonb_array_elements(v_relatives) item where item ->> 'kind' = 'mother') <> 1
    or (select count(*) from jsonb_array_elements(v_relatives) item where item ->> 'kind' = 'spouse') > 1 then
    raise exception 'public_registration_request_invalid';
  end if;

  perform pg_catalog.pg_advisory_xact_lock(
    pg_catalog.hashtextextended(v_phone || '|' || v_email, 0)
  );
  if exists (
    select 1
    from pitikorana.validation_requests request
    where request.request_type = 'public_registration'
      and request.status in ('pending', 'needs_information', 'conflict')
      and (
        request.proposed_value -> 'contact' ->> 'phone' = v_phone
        or request.proposed_value -> 'contact' ->> 'email' = v_email
      )
  ) then
    raise exception 'public_registration_request_already_pending';
  end if;

  if p_existing_candidate_token is not null then
    select token.person_id into v_person_id
    from pitikorana.public_registration_candidate_tokens token
    where token.token = p_existing_candidate_token
      and token.client_token = p_client_token
      and token.normalized_query = v_search
      and token.expires_at >= now();
    if v_person_id is null then
      raise exception 'public_registration_request_invalid';
    end if;

    select jsonb_build_object(
      'identity', jsonb_build_object(
        'familyName', person.family_name, 'givenNames', person.given_names,
        'usageName', person.usage_name, 'sex', person.sex,
        'lifeStatus', person.life_status, 'birthDate', person.birth_date,
        'birthYear', person.birth_year, 'birthPlace', person.birth_place
      ),
      'contact', coalesce((
        select jsonb_agg(jsonb_build_object(
          'type', contact.contact_type, 'value', contact.value,
          'preferred', contact.preferred, 'visibility', contact.visibility
        ) order by contact.created_at)
        from pitikorana.person_contacts contact
        where contact.person_id = person.id and contact.archived_at is null
      ), '[]'::jsonb),
      'family', jsonb_build_object(
        'razambeId', person.razambe_id, 'taranakaId', person.taranaka_id,
        'sampanaId', person.sampana_id
      )
    ) into v_current_value
    from pitikorana.people person
    where person.id = v_person_id;
  else
    select coalesce(jsonb_agg(jsonb_build_object(
      'personId', duplicate.id,
      'name', concat_ws(' ', duplicate.family_name, duplicate.given_names)
    )), '[]'::jsonb)
    into v_possible_duplicates
    from (
      select person.id, person.family_name, person.given_names
      from pitikorana.people person
      where person.deleted_at is null and not person.is_demo
        and pitikorana.normalize_people_search(concat_ws(' ', person.family_name, person.given_names))
          = pitikorana.normalize_people_search(concat_ws(' ', v_family_name, v_given_names))
      limit 5
    ) duplicate;

    insert into pitikorana.people (
      family_name, given_names, usage_name, sex, life_status, birth_date, birth_year,
      birth_place, current_address, razambe_id, taranaka_id, sampana_id,
      completion_status, consent_status, genealogy_status, duplicate_status,
      census_status, is_provisional, is_demo, created_by, updated_by
    ) values (
      v_family_name, v_given_names, v_usage_name, p_payload ->> 'sex',
      p_payload ->> 'lifeStatus', v_birth_date, v_birth_year,
      btrim(p_payload ->> 'birthPlace'), nullif(btrim(p_payload ->> 'currentAddress'), ''),
      v_razambe_id, v_taranaka_id, v_sampana_id,
      'incomplete', 'pending_absent_person', 'pending',
      case when jsonb_array_length(v_possible_duplicates) > 0 then 'possible' else 'none' end,
      'submitted', true, false, null, null
    ) returning id into v_person_id;

    insert into pitikorana.person_contacts(person_id, contact_type, value, preferred, visibility)
    values
      (v_person_id, case when p_payload ->> 'preferredContact' = 'whatsapp' then 'whatsapp' else 'phone' end,
        v_phone, p_payload ->> 'preferredContact' in ('sms','whatsapp'), 'on_approved_request'),
      (v_person_id, 'email', v_email, p_payload ->> 'preferredContact' = 'email', 'on_approved_request');
    insert into pitikorana.consent_records(person_id, consent_type, granted, status, visibility, obtained_by)
    values
      (v_person_id, 'public_registration_verification', true, 'granted', 'verification_team', null),
      (v_person_id, 'family_links_recording', true, 'granted', 'verification_team', null),
      (v_person_id, 'reserved_access_after_validation', true, 'granted', 'verification_team', null);
  end if;

  insert into pitikorana.validation_requests(
    person_id, request_type, status, requested_by, target_type, target_id,
    current_value, proposed_value, priority
  ) values (
    v_person_id, 'public_registration', 'pending', null,
    case when p_existing_candidate_token is null then 'provisional_person' else 'person' end,
    v_person_id, v_current_value,
    jsonb_build_object(
      'meta', jsonb_build_object(
        'origin', 'public_registration',
        'clientRequestId', v_client_request_id,
        'searchQuery', p_search_query
      ),
      'identity', jsonb_build_object(
        'familyName', v_family_name, 'givenNames', v_given_names,
        'usageName', v_usage_name, 'sex', p_payload ->> 'sex',
        'lifeStatus', p_payload ->> 'lifeStatus', 'birthDate', v_birth_date,
        'birthYear', v_birth_year, 'birthPlace', p_payload ->> 'birthPlace'
      ),
      'contact', jsonb_build_object(
        'phone', v_phone, 'email', v_email,
        'currentAddress', nullif(btrim(p_payload ->> 'currentAddress'), ''),
        'preferredContact', p_payload ->> 'preferredContact'
      ),
      'family', jsonb_build_object(
        'attachmentUnknown', v_attachment_unknown,
        'razambeId', v_razambe_id, 'taranakaId', v_taranaka_id, 'sampanaId', v_sampana_id
      ),
      'relationships', v_relatives,
      'fullRecord', coalesce(p_payload -> 'fullRecord', '{}'::jsonb),
      'possibleDuplicates', v_possible_duplicates,
      'consents', jsonb_build_object(
        'verification', true, 'familyLinks', true, 'reservedAccess', true
      )
    ), 4
  ) returning id into v_request_id;

  insert into pitikorana.audit_logs(actor_id, entity_type, entity_id, action, new_values)
  values (
    null, 'validation_request', v_request_id, 'public_registration_submitted',
    jsonb_build_object(
      'status', 'pending',
      'target_type', case when p_existing_candidate_token is null then 'provisional_person' else 'person' end
    )
  );
  delete from pitikorana.public_registration_drafts
  where request_id = v_client_request_id and client_token = p_client_token;

  return v_request_id;
end;
$$;

create unique index if not exists validation_requests_public_registration_client_id_uidx
  on pitikorana.validation_requests ((proposed_value -> 'meta' ->> 'clientRequestId'))
  where request_type = 'public_registration';

drop policy if exists validation_requests_public_registration_admin_only
  on pitikorana.validation_requests;
create policy validation_requests_public_registration_admin_only
on pitikorana.validation_requests
as restrictive
for select
to authenticated
using (
  request_type <> 'public_registration'
  or pitikorana.is_functional_admin()
);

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
  select case
    when p_proposed_value -> 'meta' ->> 'origin' = 'public_registration'
      then pitikorana.is_functional_admin()
    else
      pitikorana.is_functional_admin()
      or (
        p_person_id is not null
        and pitikorana.has_role_for_person('genealogy_validator', p_person_id)
      )
      or (
        pitikorana.validation_request_scope_node(
          p_person_id, p_target_type, p_target_id, p_proposed_value
        ) is not null
        and pitikorana.has_role_in_scope(
          'genealogy_validator',
          pitikorana.validation_request_scope_node(
            p_person_id, p_target_type, p_target_id, p_proposed_value
          )
        )
      )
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
        consent_status = case
          when p_request.request_type = 'public_registration'
            and coalesce((p_request.proposed_value -> 'consents' ->> 'verification')::boolean, false)
            and coalesce((p_request.proposed_value -> 'consents' ->> 'familyLinks')::boolean, false)
            and coalesce((p_request.proposed_value -> 'consents' ->> 'reservedAccess')::boolean, false)
            then 'granted'::pitikorana.consent_status
          else consent_status
        end,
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

revoke all on function pitikorana.enforce_public_registration_rate_limit(uuid, text, text)
  from PUBLIC, anon, authenticated;
revoke all on function pitikorana.can_decide_validation(uuid, text, uuid, jsonb)
  from PUBLIC, anon, authenticated;
revoke all on function pitikorana.apply_approved_validation(pitikorana.validation_requests, uuid)
  from PUBLIC, anon, authenticated;
revoke all on function pitikorana.search_public_registration_candidates(text, uuid, integer)
  from PUBLIC, anon, authenticated;
revoke all on function pitikorana.list_public_registration_references()
  from PUBLIC, anon, authenticated;
revoke all on function pitikorana.save_public_registration_draft(text, uuid, uuid, jsonb, text)
  from PUBLIC, anon, authenticated;
revoke all on function pitikorana.submit_public_registration_request(text, uuid, uuid, jsonb, text)
  from PUBLIC, anon, authenticated;

grant usage on schema pitikorana to anon, authenticated;
grant execute on function pitikorana.search_public_registration_candidates(text, uuid, integer)
  to anon, authenticated;
grant execute on function pitikorana.list_public_registration_references()
  to anon, authenticated;
grant execute on function pitikorana.save_public_registration_draft(text, uuid, uuid, jsonb, text)
  to anon, authenticated;
grant execute on function pitikorana.submit_public_registration_request(text, uuid, uuid, jsonb, text)
  to anon, authenticated;

commit;
