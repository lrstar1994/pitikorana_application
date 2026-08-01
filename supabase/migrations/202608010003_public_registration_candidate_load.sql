-- PITIK'ORANA - chargement minimal et securise d'une fiche candidate existante.
-- Migration locale uniquement. Ne pas appliquer a distance sans revue manuelle.
-- Le navigateur ne recoit jamais l'identifiant interne, les contacts, les relations,
-- la genealogie, la photo, le profil ou les besoins de la personne.

begin;

drop function if exists pitikorana.load_public_registration_candidate(uuid, uuid, text);

create function pitikorana.load_public_registration_candidate(
  p_candidate_token uuid,
  p_client_token uuid,
  p_search_query text
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $function$
declare
  v_query text := pitikorana.normalize_people_search(coalesce(p_search_query, ''));
  v_result jsonb;
begin
  if p_candidate_token is null
    or p_client_token is null
    or char_length(v_query) < 5
    or char_length(v_query) > 120 then
    raise exception 'public_registration_request_invalid';
  end if;

  select jsonb_build_object(
    'family_name', person.family_name,
    'given_names', coalesce(person.given_names, ''),
    'usage_name', coalesce(person.usage_name, '')
  )
  into v_result
  from pitikorana.public_registration_candidate_tokens token
  join pitikorana.people person on person.id = token.person_id
  where token.token = p_candidate_token
    and token.client_token = p_client_token
    and token.normalized_query = v_query
    and token.expires_at >= now()
    and person.deleted_at is null
    and not person.is_demo
    and not person.is_provisional
    and person.census_status in ('submitted', 'validated');

  if v_result is null then
    raise exception 'public_registration_request_invalid';
  end if;

  return v_result;
end;
$function$;

revoke all on function pitikorana.load_public_registration_candidate(uuid, uuid, text)
  from PUBLIC, anon, authenticated;
grant execute on function pitikorana.load_public_registration_candidate(uuid, uuid, text)
  to anon, authenticated;

commit;