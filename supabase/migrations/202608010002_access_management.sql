-- PITIK'ORANA - statuts d'acces, mot de passe provisoire et contexte Auth.
-- Migration locale uniquement. Application distante manuelle apres diagnostic.
begin;

alter table pitikorana.profiles
  add column access_status text not null default 'active',
  add column must_change_password boolean not null default false,
  add column preferred_contact_channel text;


update pitikorana.profiles
set access_status = case when active then 'active' else 'disabled' end;
alter table pitikorana.profiles
  add constraint profiles_access_status_check
    check (access_status in ('active', 'pending', 'disabled')),
  add constraint profiles_preferred_contact_channel_check
    check (preferred_contact_channel is null or preferred_contact_channel in ('sms', 'whatsapp', 'email')),
  add constraint profiles_active_status_consistency_check
    check ((active and access_status in ('active', 'pending')) or (not active and access_status = 'disabled'));

create index profiles_access_state_idx
  on pitikorana.profiles(access_status, must_change_password, updated_at desc);

comment on column pitikorana.profiles.access_status is
  'Etat d acces metier: pending, active ou disabled. Ne remplace pas Supabase Auth.';
comment on column pitikorana.profiles.must_change_password is
  'Bloque les donnees metier via RLS jusqu au changement reel du mot de passe par le endpoint serveur.';
comment on column pitikorana.profiles.preferred_contact_channel is
  'Canal choisi pour transmettre manuellement les identifiants; aucune valeur de contact n est stockee ici.';

create or replace function pitikorana.current_profile_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select profile.id
  from pitikorana.profiles profile
  where profile.id = auth.uid()
    and profile.active
    and profile.access_status = 'active'
    and not profile.must_change_password;
$$;

create or replace function pitikorana.current_person_id()
returns uuid
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select profile.person_id
  from pitikorana.profiles profile
  where profile.id = pitikorana.current_profile_id();
$$;

create or replace function pitikorana.has_role(p_role_code text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from pitikorana.user_role_assignments assignment
    where assignment.profile_id = pitikorana.current_profile_id()
      and assignment.role_code = p_role_code
      and assignment.active
      and assignment.starts_at <= now()
      and (assignment.ends_at is null or assignment.ends_at > now())
  );
$$;

create or replace function pitikorana.has_role_in_scope(p_role_code text, p_node_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from pitikorana.user_role_assignments assignment
    where assignment.profile_id = pitikorana.current_profile_id()
      and assignment.role_code = p_role_code
      and assignment.active
      and assignment.starts_at <= now()
      and (assignment.ends_at is null or assignment.ends_at > now())
      and (
        assignment.scope_type = 'global'
        or (
          p_node_id is not null
          and pitikorana.node_is_within_scope(p_node_id, assignment.scope_node_id)
        )
      )
  );
$$;

create or replace function pitikorana.has_role_for_person(p_role_code text, p_person_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from pitikorana.user_role_assignments assignment
    where assignment.profile_id = pitikorana.current_profile_id()
      and assignment.role_code = p_role_code
      and assignment.active
      and assignment.starts_at <= now()
      and (assignment.ends_at is null or assignment.ends_at > now())
      and (
        assignment.scope_type = 'global'
        or pitikorana.person_is_within_node(p_person_id, assignment.scope_node_id)
      )
  );
$$;

create or replace function pitikorana.get_current_access_context()
returns jsonb
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select jsonb_build_object(
    'id', profile.id,
    'person_id', profile.person_id,
    'display_name', profile.display_name,
    'preferred_language', profile.preferred_language,
    'active', profile.active,
    'access_status', profile.access_status,
    'must_change_password', profile.must_change_password,
    'preferred_contact_channel', profile.preferred_contact_channel,
    'roles', coalesce((
      select jsonb_agg(jsonb_build_object(
        'role_code', assignment.role_code,
        'scope_type', assignment.scope_type,
        'scope_node_id', assignment.scope_node_id,
        'starts_at', assignment.starts_at,
        'ends_at', assignment.ends_at,
        'active', assignment.active
      ) order by assignment.starts_at)
      from pitikorana.user_role_assignments assignment
      where assignment.profile_id = profile.id
        and assignment.active
        and assignment.starts_at <= now()
        and (assignment.ends_at is null or assignment.ends_at > now())
    ), '[]'::jsonb)
  )
  from pitikorana.profiles profile
  where profile.id = auth.uid();
$$;

create or replace function pitikorana.set_profile_access_status(
  p_profile_id uuid,
  p_access_status text,
  p_must_change_password boolean,
  p_preferred_contact_channel text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
begin
  if not pitikorana.is_functional_admin() then
    raise exception 'access_management_forbidden';
  end if;
  if p_access_status not in ('active', 'pending', 'disabled') then
    raise exception 'access_status_invalid';
  end if;
  if p_preferred_contact_channel is not null
     and p_preferred_contact_channel not in ('sms', 'whatsapp', 'email') then
    raise exception 'preferred_contact_channel_invalid';
  end if;
  update pitikorana.profiles
  set active = p_access_status <> 'disabled',
      access_status = p_access_status,
      must_change_password = case when p_access_status = 'active' then p_must_change_password else false end,
      preferred_contact_channel = p_preferred_contact_channel,
      updated_at = now()
  where id = p_profile_id;
  if not found then raise exception 'profile_not_found'; end if;
  insert into pitikorana.audit_logs(actor_id, entity_type, entity_id, action, new_values)
  values (auth.uid(), 'profile', p_profile_id, 'access_status_changed', jsonb_build_object(
    'access_status', p_access_status,
    'must_change_password', case when p_access_status = 'active' then p_must_change_password else false end,
    'preferred_contact_channel', p_preferred_contact_channel
  ));
end;
$$;

create or replace function pitikorana.set_profile_active(p_profile_id uuid, p_active boolean)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
begin
  perform pitikorana.set_profile_access_status(
    p_profile_id,
    case when p_active then 'active' else 'disabled' end,
    false,
    (select preferred_contact_channel from pitikorana.profiles where id = p_profile_id)
  );
end;
$$;

revoke all on function pitikorana.get_current_access_context() from PUBLIC, anon, authenticated;
revoke all on function pitikorana.set_profile_access_status(uuid, text, boolean, text) from PUBLIC, anon, authenticated;
revoke all on function pitikorana.current_profile_id() from PUBLIC, anon, authenticated;
revoke all on function pitikorana.current_person_id() from PUBLIC, anon, authenticated;
revoke all on function pitikorana.has_role(text) from PUBLIC, anon, authenticated;
revoke all on function pitikorana.has_role_in_scope(text, uuid) from PUBLIC, anon, authenticated;
revoke all on function pitikorana.has_role_for_person(text, uuid) from PUBLIC, anon, authenticated;
revoke all on function pitikorana.set_profile_active(uuid, boolean) from PUBLIC, anon, authenticated;

grant execute on function pitikorana.get_current_access_context() to authenticated;
grant execute on function pitikorana.set_profile_access_status(uuid, text, boolean, text) to authenticated;
grant execute on function pitikorana.current_profile_id() to authenticated;
grant execute on function pitikorana.current_person_id() to authenticated;
grant execute on function pitikorana.has_role(text) to authenticated;
grant execute on function pitikorana.has_role_in_scope(text, uuid) to authenticated;
grant execute on function pitikorana.has_role_for_person(text, uuid) to authenticated;
grant execute on function pitikorana.set_profile_active(uuid, boolean) to authenticated;

commit;
