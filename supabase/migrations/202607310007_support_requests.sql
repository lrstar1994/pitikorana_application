begin;

create table pitikorana.support_requests (
  id uuid primary key default gen_random_uuid(),
  requester_name text not null,
  phone text,
  email text,
  facebook text,
  preferred_channel text not null,
  subject text not null,
  message text not null,
  status text not null default 'new',
  assigned_to uuid references pitikorana.profiles(id),
  internal_note text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  responded_at timestamptz,
  closed_at timestamptz,
  constraint support_requests_requester_name_check
    check (
      char_length(requester_name) between 1 and 120
      and requester_name !~ '[<>]'
    ),
  constraint support_requests_phone_check
    check (
      phone is null
      or (
        char_length(phone) between 6 and 30
        and phone ~ '^\+?[0-9][0-9 .()/-]{5,29}$'
        and phone !~ '[<>]'
      )
    ),
  constraint support_requests_email_check
    check (
      email is null
      or (
        char_length(email) <= 254
        and email ~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
        and email !~ '[<>]'
      )
    ),
  constraint support_requests_facebook_check
    check (
      facebook is null
      or (
        char_length(facebook) <= 255
        and facebook !~ '[<>]'
      )
    ),
  constraint support_requests_contact_check
    check (phone is not null or email is not null or facebook is not null),
  constraint support_requests_preferred_channel_check
    check (preferred_channel in ('phone', 'whatsapp', 'facebook', 'email')),
  constraint support_requests_preferred_contact_check
    check (
      (preferred_channel in ('phone', 'whatsapp') and phone is not null)
      or (preferred_channel = 'email' and email is not null)
      or (preferred_channel = 'facebook' and facebook is not null)
    ),
  constraint support_requests_subject_check
    check (
      subject in (
        'connection_problem',
        'registration_help',
        'profile_help',
        'information_correction',
        'genealogy_question',
        'general_question',
        'other'
      )
    ),
  constraint support_requests_message_check
    check (
      char_length(message) between 1 and 4000
      and message !~ '[<>]'
    ),
  constraint support_requests_status_check
    check (status in ('new', 'in_progress', 'answered', 'closed')),
  constraint support_requests_internal_note_check
    check (
      internal_note is null
      or (
        char_length(internal_note) <= 2000
        and internal_note !~ '[<>]'
      )
    ),
  constraint support_requests_status_dates_check
    check (
      (status <> 'answered' or responded_at is not null)
      and (status <> 'closed' or closed_at is not null)
    )
);

comment on table pitikorana.support_requests is
  'Demandes d''aide PITIK''ORANA. Entrée publique uniquement par RPC contrôlée; suivi réservé à l''administration fonctionnelle.';

create index support_requests_queue_idx
  on pitikorana.support_requests (
    (
      case status
        when 'new' then 0
        when 'in_progress' then 1
        when 'answered' then 2
        else 3
      end
    ),
    created_at desc
  );

create index support_requests_assigned_status_idx
  on pitikorana.support_requests(assigned_to, status, updated_at desc);

create trigger support_requests_set_updated_at
before update on pitikorana.support_requests
for each row execute function pitikorana.set_updated_at();

create or replace function pitikorana.submit_public_support_request(
  p_requester_name text,
  p_phone text,
  p_email text,
  p_facebook text,
  p_preferred_channel text,
  p_subject text,
  p_message text,
  p_website text default ''
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_requester_name text;
  v_phone text;
  v_email text;
  v_facebook text;
  v_message text;
  v_request_id uuid;
  v_actor_id uuid;
begin
  if btrim(coalesce(p_website, '')) <> '' then
    raise exception 'support_request_rejected';
  end if;

  v_requester_name := btrim(regexp_replace(coalesce(p_requester_name, ''), '\s+', ' ', 'g'));
  v_phone := nullif(btrim(regexp_replace(coalesce(p_phone, ''), '\s+', ' ', 'g')), '');
  v_email := nullif(lower(btrim(coalesce(p_email, ''))), '');
  v_facebook := nullif(btrim(regexp_replace(coalesce(p_facebook, ''), '\s+', ' ', 'g')), '');
  v_message := btrim(regexp_replace(coalesce(p_message, ''), E'\r\n?', E'\n', 'g'));

  if v_requester_name = '' then
    raise exception 'support_request_name_required';
  end if;
  if char_length(v_requester_name) > 120 then
    raise exception 'support_request_name_too_long';
  end if;
  if v_message = '' then
    raise exception 'support_request_message_required';
  end if;
  if char_length(v_message) > 4000 then
    raise exception 'support_request_message_too_long';
  end if;
  if p_subject is null or p_subject not in (
    'connection_problem',
    'registration_help',
    'profile_help',
    'information_correction',
    'genealogy_question',
    'general_question',
    'other'
  ) then
    raise exception 'support_request_subject_invalid';
  end if;
  if p_preferred_channel is null
    or p_preferred_channel not in ('phone', 'whatsapp', 'facebook', 'email') then
    raise exception 'support_request_channel_invalid';
  end if;
  if v_phone is null and v_email is null and v_facebook is null then
    raise exception 'support_request_contact_required';
  end if;
  if p_preferred_channel in ('phone', 'whatsapp') and v_phone is null then
    raise exception 'support_request_preferred_contact_missing';
  end if;
  if p_preferred_channel = 'email' and v_email is null then
    raise exception 'support_request_preferred_contact_missing';
  end if;
  if p_preferred_channel = 'facebook' and v_facebook is null then
    raise exception 'support_request_preferred_contact_missing';
  end if;
  if v_phone is not null and (
    char_length(v_phone) > 30
    or v_phone !~ '^\+?[0-9][0-9 .()/-]{5,29}$'
  ) then
    raise exception 'support_request_phone_invalid';
  end if;
  if v_email is not null and (
    char_length(v_email) > 254
    or v_email !~* '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'
  ) then
    raise exception 'support_request_email_invalid';
  end if;
  if v_facebook is not null and char_length(v_facebook) > 255 then
    raise exception 'support_request_facebook_too_long';
  end if;
  if concat_ws(
    '',
    v_requester_name,
    coalesce(v_phone, ''),
    coalesce(v_email, ''),
    coalesce(v_facebook, ''),
    v_message
  ) ~ '[<>]' then
    raise exception 'support_request_plain_text_required';
  end if;

  if exists (
    select 1
    from pitikorana.support_requests request
    where request.created_at > now() - interval '30 seconds'
      and (
        (v_phone is not null and request.phone = v_phone)
        or (v_email is not null and request.email = v_email)
        or (v_facebook is not null and request.facebook = v_facebook)
      )
  ) then
    raise exception 'support_request_rate_limited';
  end if;

  insert into pitikorana.support_requests (
    requester_name,
    phone,
    email,
    facebook,
    preferred_channel,
    subject,
    message
  )
  values (
    v_requester_name,
    v_phone,
    v_email,
    v_facebook,
    p_preferred_channel,
    p_subject,
    v_message
  )
  returning id into v_request_id;

  v_actor_id := case
    when auth.uid() is null then null
    else pitikorana.current_profile_id()
  end;

  insert into pitikorana.audit_logs (
    actor_id,
    entity_type,
    entity_id,
    action,
    new_values
  )
  values (
    v_actor_id,
    'support_request',
    v_request_id,
    'support_request_submitted',
    jsonb_build_object(
      'status', 'new',
      'subject', p_subject,
      'preferred_channel', p_preferred_channel
    )
  );

  return v_request_id;
end;
$$;

create or replace function pitikorana.manage_support_request(
  p_request_id uuid,
  p_status text,
  p_assigned_to uuid,
  p_internal_note text
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_actor_id uuid;
  v_request pitikorana.support_requests%rowtype;
  v_note text;
  v_action text;
begin
  if auth.uid() is null or not pitikorana.is_functional_admin() then
    raise exception 'support_request_management_forbidden';
  end if;

  v_actor_id := pitikorana.current_profile_id();
  if v_actor_id is null then
    raise exception 'support_request_profile_required';
  end if;
  if p_status is null or p_status not in ('new', 'in_progress', 'answered', 'closed') then
    raise exception 'support_request_status_invalid';
  end if;

  v_note := nullif(btrim(regexp_replace(coalesce(p_internal_note, ''), E'\r\n?', E'\n', 'g')), '');
  if v_note is not null and (
    char_length(v_note) > 2000
    or v_note ~ '[<>]'
  ) then
    raise exception 'support_request_note_invalid';
  end if;
  if p_assigned_to is not null and not exists (
    select 1
    from pitikorana.profiles profile
    where profile.id = p_assigned_to
      and profile.active
  ) then
    raise exception 'support_request_assignee_invalid';
  end if;

  select request.*
  into v_request
  from pitikorana.support_requests request
  where request.id = p_request_id
  for update;

  if not found then
    raise exception 'support_request_not_found';
  end if;

  v_action := case
    when v_request.assigned_to is distinct from p_assigned_to
      and p_assigned_to = v_actor_id
      then 'support_request_taken'
    when v_request.status <> 'closed' and p_status = 'closed'
      then 'support_request_closed'
    when v_request.status is distinct from p_status
      then 'support_request_status_changed'
    else 'support_request_updated'
  end;

  update pitikorana.support_requests
  set
    status = p_status,
    assigned_to = p_assigned_to,
    internal_note = v_note,
    responded_at = case
      when p_status = 'answered' and v_request.status <> 'answered' then now()
      when p_status in ('new', 'in_progress') then null
      else responded_at
    end,
    closed_at = case
      when p_status = 'closed' and v_request.status <> 'closed' then now()
      when p_status <> 'closed' then null
      else closed_at
    end
  where id = p_request_id;

  insert into pitikorana.audit_logs (
    actor_id,
    entity_type,
    entity_id,
    action,
    old_values,
    new_values
  )
  values (
    v_actor_id,
    'support_request',
    p_request_id,
    v_action,
    jsonb_build_object(
      'status', v_request.status,
      'assigned_to', v_request.assigned_to,
      'internal_note_present', v_request.internal_note is not null
    ),
    jsonb_build_object(
      'status', p_status,
      'assigned_to', p_assigned_to,
      'internal_note_present', v_note is not null
    )
  );

  return p_request_id;
end;
$$;

create or replace function pitikorana.list_support_request_history(
  p_request_id uuid
)
returns table (
  id bigint,
  action text,
  actor_name text,
  old_status text,
  new_status text,
  created_at timestamptz
)
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select
    audit.id,
    audit.action,
    actor.display_name,
    audit.old_values ->> 'status',
    audit.new_values ->> 'status',
    audit.created_at
  from pitikorana.audit_logs audit
  left join pitikorana.profiles actor on actor.id = audit.actor_id
  where auth.uid() is not null
    and pitikorana.is_functional_admin()
    and audit.entity_type = 'support_request'
    and audit.entity_id = p_request_id
  order by audit.created_at desc;
$$;

alter table pitikorana.support_requests enable row level security;

create policy support_requests_functional_admin_select
on pitikorana.support_requests
for select
to authenticated
using (pitikorana.is_functional_admin());

revoke all on table pitikorana.support_requests from PUBLIC, anon, authenticated;
grant select on table pitikorana.support_requests to authenticated;

revoke all on function pitikorana.submit_public_support_request(
  text, text, text, text, text, text, text, text
) from PUBLIC, anon, authenticated;
revoke all on function pitikorana.manage_support_request(
  uuid, text, uuid, text
) from PUBLIC, anon, authenticated;
revoke all on function pitikorana.list_support_request_history(
  uuid
) from PUBLIC, anon, authenticated;

grant usage on schema pitikorana to anon, authenticated;
grant execute on function pitikorana.submit_public_support_request(
  text, text, text, text, text, text, text, text
) to anon, authenticated;
grant execute on function pitikorana.manage_support_request(
  uuid, text, uuid, text
) to authenticated;
grant execute on function pitikorana.list_support_request_history(
  uuid
) to authenticated;

commit;
