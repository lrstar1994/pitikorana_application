-- PITIK'ORANA - PATCH SUPABASE 4
-- Contacts, consentements et visibilite. Migration locale uniquement.

alter table pitikorana.person_contacts
  drop constraint if exists person_contacts_contact_type_check;

alter table pitikorana.person_contacts
  add constraint person_contacts_contact_type_check
  check (contact_type in ('phone', 'whatsapp', 'email', 'facebook', 'other'));

alter table pitikorana.person_contacts
  add column if not exists label text,
  add column if not exists notification_preferred boolean not null default false,
  add column if not exists updated_at timestamptz not null default now(),
  add column if not exists archived_at timestamptz;

create index person_contacts_active_person_idx
  on pitikorana.person_contacts(person_id, contact_type)
  where archived_at is null;

create unique index person_contacts_one_preferred_idx
  on pitikorana.person_contacts(person_id)
  where preferred and archived_at is null;

create unique index person_contacts_one_notification_preferred_idx
  on pitikorana.person_contacts(person_id)
  where notification_preferred and archived_at is null;

create unique index consent_records_one_active_type_idx
  on pitikorana.consent_records(person_id, consent_type)
  where revoked_at is null;

create or replace function pitikorana.can_view_contact(
  p_person_id uuid,
  p_visibility pitikorana.visibility_scope
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select
    p_person_id = pitikorana.current_person_id()
    or pitikorana.can_edit_person(p_person_id)
    or pitikorana.has_role('functional_admin')
    or (
      p_visibility = 'validated_members'
      and pitikorana.has_role('member')
      and pitikorana.can_read_person(p_person_id)
    )
    or (
      p_visibility = 'taranaka'
      and pitikorana.has_role('member')
      and pitikorana.shares_taranaka_with_current_person(p_person_id)
    )
    or (
      p_visibility = 'verification_team'
      and pitikorana.has_role_for_person('genealogy_validator', p_person_id)
    );
$$;

create or replace function pitikorana.save_person_contacts_consents(
  p_person_id uuid,
  p_contacts jsonb,
  p_consents jsonb
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_contact jsonb;
  v_consent jsonb;
  v_contact_id uuid;
  v_current_consent pitikorana.consent_records%rowtype;
  v_kept_contact_ids uuid[] := '{}'::uuid[];
  v_contact_type text;
  v_contact_value text;
  v_contact_label text;
  v_visibility pitikorana.visibility_scope;
  v_consent_type text;
  v_consent_status pitikorana.consent_status;
  v_consent_visibility pitikorana.visibility_scope;
  v_granted boolean;
begin
  v_profile_id := pitikorana.current_profile_id();
  if v_profile_id is null then
    raise exception 'not_authenticated';
  end if;
  if not pitikorana.can_edit_person(p_person_id) then
    raise exception 'person_update_not_authorized';
  end if;
  if jsonb_typeof(coalesce(p_contacts, '[]'::jsonb)) <> 'array'
     or jsonb_typeof(coalesce(p_consents, '[]'::jsonb)) <> 'array' then
    raise exception 'invalid_contact_consent_payload';
  end if;
  if (
    select count(*)
    from jsonb_array_elements(coalesce(p_contacts, '[]'::jsonb)) item
    where coalesce((item ->> 'preferred')::boolean, false)
  ) > 1 then
    raise exception 'multiple_preferred_contacts';
  end if;
  if (
    select count(*)
    from jsonb_array_elements(coalesce(p_contacts, '[]'::jsonb)) item
    where coalesce((item ->> 'notification_preferred')::boolean, false)
  ) > 1 then
    raise exception 'multiple_notification_contacts';
  end if;

  for v_contact in
    select value from jsonb_array_elements(coalesce(p_contacts, '[]'::jsonb))
  loop
    v_contact_type := nullif(v_contact ->> 'contact_type', '');
    v_contact_value := nullif(trim(v_contact ->> 'value'), '');
    v_contact_label := nullif(trim(v_contact ->> 'label'), '');
    if v_contact_type not in ('phone', 'whatsapp', 'email', 'facebook', 'other')
       or v_contact_value is null then
      raise exception 'invalid_contact';
    end if;
    v_visibility := coalesce(
      nullif(v_contact ->> 'visibility', '')::pitikorana.visibility_scope,
      'on_approved_request'::pitikorana.visibility_scope
    );
    if v_visibility not in (
      'taranaka'::pitikorana.visibility_scope,
      'validated_members'::pitikorana.visibility_scope,
      'on_approved_request'::pitikorana.visibility_scope
    ) then
      raise exception 'invalid_contact_visibility';
    end if;

    select contact.id into v_contact_id
    from pitikorana.person_contacts contact
    where contact.person_id = p_person_id
      and contact.archived_at is null
      and contact.contact_type = v_contact_type
      and coalesce(contact.label, '') = coalesce(v_contact_label, '')
      and lower(trim(contact.value)) = lower(v_contact_value)
    order by contact.created_at
    limit 1;

    if v_contact_id is null then
      insert into pitikorana.person_contacts (
        person_id, contact_type, value, label, preferred,
        notification_preferred, visibility
      ) values (
        p_person_id,
        v_contact_type,
        v_contact_value,
        v_contact_label,
        coalesce((v_contact ->> 'preferred')::boolean, false),
        coalesce((v_contact ->> 'notification_preferred')::boolean, false),
        v_visibility
      )
      returning id into v_contact_id;
    else
      update pitikorana.person_contacts
      set preferred = coalesce((v_contact ->> 'preferred')::boolean, false),
          notification_preferred = coalesce((v_contact ->> 'notification_preferred')::boolean, false),
          visibility = v_visibility,
          updated_at = now()
      where id = v_contact_id;
    end if;
    v_kept_contact_ids := array_append(v_kept_contact_ids, v_contact_id);
    v_contact_id := null;
  end loop;

  update pitikorana.person_contacts
  set archived_at = now(),
      preferred = false,
      notification_preferred = false,
      updated_at = now()
  where person_id = p_person_id
    and archived_at is null
    and not (id = any(v_kept_contact_ids));

  for v_consent in
    select value from jsonb_array_elements(coalesce(p_consents, '[]'::jsonb))
  loop
    v_current_consent.id := null;
    v_consent_type := nullif(trim(v_consent ->> 'consent_type'), '');
    v_consent_status := nullif(v_consent ->> 'status', '')::pitikorana.consent_status;
    v_granted := case
      when v_consent_status = 'granted' then true
      when v_consent_status = 'refused' then false
      else null
    end;
    v_consent_visibility := nullif(v_consent ->> 'visibility', '')::pitikorana.visibility_scope;
    if v_consent_type is null or v_consent_status is null then
      raise exception 'invalid_consent';
    end if;

    select consent.* into v_current_consent
    from pitikorana.consent_records consent
    where consent.person_id = p_person_id
      and consent.consent_type = v_consent_type
      and consent.revoked_at is null
    order by consent.obtained_at desc
    limit 1;

    if v_current_consent.id is null
       or v_current_consent.status <> v_consent_status
       or v_current_consent.granted is distinct from v_granted
       or v_current_consent.visibility is distinct from v_consent_visibility then
      if v_current_consent.id is not null then
        update pitikorana.consent_records
        set revoked_at = now()
        where id = v_current_consent.id;
      end if;
      insert into pitikorana.consent_records (
        person_id, consent_type, granted, status, visibility,
        obtained_by, obtained_at
      ) values (
        p_person_id, v_consent_type, v_granted, v_consent_status,
        v_consent_visibility, v_profile_id, now()
      );
    end if;
  end loop;
end;
$$;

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

revoke all on function pitikorana.save_person_contacts_consents(uuid, jsonb, jsonb)
  from public, anon;
revoke all on function pitikorana.save_census_person_bundle(uuid, jsonb, jsonb, jsonb)
  from public, anon;
grant execute on function pitikorana.save_person_contacts_consents(uuid, jsonb, jsonb)
  to authenticated;
grant execute on function pitikorana.save_census_person_bundle(uuid, jsonb, jsonb, jsonb)
  to authenticated;

revoke insert, update, delete on pitikorana.person_contacts from authenticated;
revoke insert, update, delete on pitikorana.consent_records from authenticated;

drop policy if exists contacts_select_visibility on pitikorana.person_contacts;
create policy contacts_select_visibility
on pitikorana.person_contacts for select to authenticated
using (
  archived_at is null
  and pitikorana.can_view_contact(person_id, visibility)
);
