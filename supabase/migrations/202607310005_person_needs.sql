begin;

create table pitikorana.need_category_codes (
  code text primary key,
  label_fr text not null,
  label_mg text not null,
  active boolean not null default true,
  display_order integer not null default 0,
  created_at timestamptz not null default now()
);

insert into pitikorana.need_category_codes(code, label_fr, label_mg, display_order)
values
  ('employment', 'Emploi / activité professionnelle', 'Asa / asa fivelomana', 10),
  ('service', 'Recherche de service', 'Fitadiavana tolotra', 20),
  ('skill', 'Recherche de compétence', 'Fitadiavana fahaiza-manao', 30),
  ('training_advice', 'Formation / conseil', 'Fiofanana / torohevitra', 40),
  ('material', 'Matériel', 'Fitaovana', 50),
  ('administrative', 'Aide administrative', 'Fanampiana ara-pitantanana', 60),
  ('social_support', 'Aide sociale', 'Fanampiana ara-tsosialy', 70),
  ('family_support', 'Entraide familiale', 'Fifanampiana ara-pianakaviana', 80),
  ('connection', 'Mise en relation', 'Fampifandraisana', 90),
  ('other', 'Autre', 'Hafa', 100);

alter table pitikorana.person_needs
  add column client_key text,
  add column category text,
  add column title text,
  add column description text,
  add column status text not null default 'active',
  add column updated_at timestamptz not null default now(),
  add column created_by uuid references pitikorana.profiles(id),
  add column updated_by uuid references pitikorana.profiles(id),
  add column closed_at timestamptz,
  add column closed_by uuid references pitikorana.profiles(id),
  add column closure_note text;

update pitikorana.person_needs
set
  client_key = id::text,
  category = case
    when domain = 'employment' then 'employment'
    when domain = 'training' then 'training_advice'
    when domain = 'health' then 'social_support'
    else 'other'
  end,
  title = left(nature, 160),
  description = nature,
  updated_at = created_at;

alter table pitikorana.person_needs
  alter column client_key set not null,
  alter column category set not null,
  alter column title set not null,
  alter column description set not null,
  add constraint person_needs_category_fkey
    foreign key (category) references pitikorana.need_category_codes(code),
  add constraint person_needs_client_key_check
    check (btrim(client_key) <> ''),
  add constraint person_needs_title_check
    check (btrim(title) <> '' and length(title) <= 160),
  add constraint person_needs_description_check
    check (btrim(description) <> ''),
  add constraint person_needs_status_check
    check (status in ('active', 'resolved', 'closed', 'cancelled')),
  add constraint person_needs_closure_check
    check (
      (status = 'active' and closed_at is null and closed_by is null)
      or
      (status <> 'active' and closed_at is not null)
    );

create unique index person_needs_person_client_key_unique
  on pitikorana.person_needs(person_id, client_key);
create index person_needs_person_status_updated_idx
  on pitikorana.person_needs(person_id, status, updated_at desc);
create index person_needs_category_status_idx
  on pitikorana.person_needs(category, status, updated_at desc);
create index person_needs_visibility_status_idx
  on pitikorana.person_needs(visibility, status);

create trigger person_needs_set_updated_at
before update on pitikorana.person_needs
for each row execute function pitikorana.set_updated_at();

alter table pitikorana.need_category_codes enable row level security;
alter table pitikorana.person_needs enable row level security;

drop policy if exists needs_select_restricted on pitikorana.person_needs;
drop policy if exists needs_insert_editor on pitikorana.person_needs;
drop policy if exists needs_update_editor on pitikorana.person_needs;

create or replace function pitikorana.can_view_person_need(
  p_person_id uuid,
  p_visibility pitikorana.visibility_scope,
  p_sensitive boolean
)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select
    auth.uid() is not null
    and (
      p_person_id = pitikorana.current_person_id()
      or pitikorana.can_edit_person(p_person_id)
      or pitikorana.is_functional_admin()
      or (
        not p_sensitive
        and pitikorana.has_role('member')
        and pitikorana.can_read_person(p_person_id)
        and (
          p_visibility = 'validated_members'
          or (
            p_visibility = 'taranaka'
            and pitikorana.shares_taranaka_with_current_person(p_person_id)
          )
        )
      )
    );
$$;

create or replace function pitikorana.save_person_needs(
  p_person_id uuid,
  p_needs jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_item jsonb;
  v_need pitikorana.person_needs%rowtype;
  v_need_id uuid;
  v_client_key text;
  v_category text;
  v_title text;
  v_description text;
  v_visibility pitikorana.visibility_scope;
  v_assistance_type text;
  v_duration text;
  v_contact_permission boolean;
  v_sensitive boolean;
  v_result jsonb := '[]'::jsonb;
  v_changed boolean;
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;

  v_profile_id := pitikorana.current_profile_id();
  if v_profile_id is null or not pitikorana.can_edit_person(p_person_id) then
    raise exception 'person_need_write_forbidden';
  end if;

  if p_needs is null or jsonb_typeof(p_needs) <> 'array' then
    raise exception 'person_needs_must_be_an_array';
  end if;

  for v_item in select value from jsonb_array_elements(p_needs)
  loop
    v_need_id := null;
    if coalesce(v_item->>'id', '') ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$' then
      v_need_id := (v_item->>'id')::uuid;
    end if;

    v_client_key := btrim(coalesce(v_item->>'clientKey', ''));
    v_category := btrim(coalesce(v_item->>'category', ''));
    v_title := btrim(coalesce(v_item->>'title', ''));
    v_description := btrim(coalesce(v_item->>'description', ''));
    v_visibility := coalesce(nullif(v_item->>'visibility', ''), 'verification_team')::pitikorana.visibility_scope;
    v_assistance_type := nullif(btrim(coalesce(v_item->>'assistanceType', '')), '');
    v_duration := nullif(btrim(coalesce(v_item->>'duration', '')), '');
    v_contact_permission := coalesce((v_item->>'contactPermission')::boolean, false);
    v_sensitive := coalesce((v_item->>'sensitive')::boolean, false);

    if v_client_key = '' or v_category = '' or v_title = '' or v_description = '' then
      raise exception 'person_need_required_fields_missing';
    end if;
    if not exists (
      select 1 from pitikorana.need_category_codes category_code
      where category_code.code = v_category and category_code.active
    ) then
      raise exception 'person_need_category_invalid';
    end if;

    select need.*
    into v_need
    from pitikorana.person_needs need
    where need.person_id = p_person_id
      and (
        (v_need_id is not null and need.id = v_need_id)
        or need.client_key = v_client_key
      )
    order by case when v_need_id is not null and need.id = v_need_id then 0 else 1 end
    limit 1
    for update;

    if found then
      if v_need.status <> 'active' then
        raise exception 'closed_person_need_is_immutable';
      end if;

      v_changed :=
        v_need.category is distinct from v_category
        or v_need.title is distinct from v_title
        or v_need.description is distinct from v_description
        or v_need.visibility is distinct from v_visibility
        or v_need.assistance_type is distinct from v_assistance_type
        or v_need.duration is distinct from v_duration
        or v_need.contact_permission is distinct from v_contact_permission
        or v_need.sensitive is distinct from v_sensitive;

      if v_changed then
        update pitikorana.person_needs
        set
          domain = v_category,
          nature = v_description,
          category = v_category,
          title = v_title,
          description = v_description,
          assistance_type = v_assistance_type,
          visibility = v_visibility,
          duration = v_duration,
          contact_permission = v_contact_permission,
          sensitive = v_sensitive,
          updated_by = v_profile_id
        where id = v_need.id
        returning * into v_need;

        insert into pitikorana.audit_logs(
          actor_id, entity_type, entity_id, action, old_values, new_values
        )
        values (
          v_profile_id,
          'person_need',
          v_need.id,
          'person_need_updated',
          null,
          jsonb_build_object(
            'person_id', p_person_id,
            'category', v_need.category,
            'status', v_need.status,
            'visibility', v_need.visibility
          )
        );
      end if;
    else
      insert into pitikorana.person_needs(
        person_id,
        client_key,
        domain,
        nature,
        category,
        title,
        description,
        assistance_type,
        visibility,
        duration,
        contact_permission,
        sensitive,
        status,
        created_by,
        updated_by
      )
      values (
        p_person_id,
        v_client_key,
        v_category,
        v_description,
        v_category,
        v_title,
        v_description,
        v_assistance_type,
        v_visibility,
        v_duration,
        v_contact_permission,
        v_sensitive,
        'active',
        v_profile_id,
        v_profile_id
      )
      returning * into v_need;

      insert into pitikorana.audit_logs(
        actor_id, entity_type, entity_id, action, old_values, new_values
      )
      values (
        v_profile_id,
        'person_need',
        v_need.id,
        'person_need_created',
        null,
        jsonb_build_object(
          'person_id', p_person_id,
          'category', v_need.category,
          'status', v_need.status,
          'visibility', v_need.visibility
        )
      );
    end if;

    v_result := v_result || jsonb_build_array(jsonb_build_object(
      'id', v_need.id,
      'clientKey', v_need.client_key,
      'category', v_need.category,
      'title', v_need.title,
      'description', v_need.description,
      'status', v_need.status,
      'visibility', v_need.visibility,
      'assistanceType', coalesce(v_need.assistance_type, ''),
      'duration', coalesce(v_need.duration, ''),
      'contactPermission', v_need.contact_permission,
      'sensitive', v_need.sensitive,
      'createdAt', v_need.created_at,
      'updatedAt', v_need.updated_at,
      'closedAt', v_need.closed_at,
      'closureNote', coalesce(v_need.closure_note, '')
    ));
  end loop;

  return v_result;
end;
$$;

create or replace function pitikorana.close_person_need(
  p_need_id uuid,
  p_status text,
  p_note text default null
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_need pitikorana.person_needs%rowtype;
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;
  if p_status not in ('resolved', 'closed', 'cancelled') then
    raise exception 'person_need_closure_status_invalid';
  end if;

  v_profile_id := pitikorana.current_profile_id();
  select need.* into v_need
  from pitikorana.person_needs need
  where need.id = p_need_id
  for update;

  if not found then
    raise exception 'person_need_not_found';
  end if;
  if v_profile_id is null or not pitikorana.can_edit_person(v_need.person_id) then
    raise exception 'person_need_write_forbidden';
  end if;
  if v_need.status <> 'active' then
    return;
  end if;

  update pitikorana.person_needs
  set
    status = p_status,
    closed_at = now(),
    closed_by = v_profile_id,
    closure_note = nullif(btrim(coalesce(p_note, '')), ''),
    updated_by = v_profile_id
  where id = p_need_id;

  insert into pitikorana.audit_logs(
    actor_id, entity_type, entity_id, action, old_values, new_values
  )
  values (
    v_profile_id,
    'person_need',
    p_need_id,
    'person_need_closed',
    jsonb_build_object('status', v_need.status),
    jsonb_build_object('status', p_status)
  );
end;
$$;

create or replace function pitikorana.reopen_person_need(p_need_id uuid)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_need pitikorana.person_needs%rowtype;
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;

  v_profile_id := pitikorana.current_profile_id();
  select need.* into v_need
  from pitikorana.person_needs need
  where need.id = p_need_id
  for update;

  if not found then
    raise exception 'person_need_not_found';
  end if;
  if v_profile_id is null or not pitikorana.can_edit_person(v_need.person_id) then
    raise exception 'person_need_write_forbidden';
  end if;
  if v_need.status = 'active' then
    return;
  end if;

  update pitikorana.person_needs
  set
    status = 'active',
    closed_at = null,
    closed_by = null,
    closure_note = null,
    updated_by = v_profile_id
  where id = p_need_id;

  insert into pitikorana.audit_logs(
    actor_id, entity_type, entity_id, action, old_values, new_values
  )
  values (
    v_profile_id,
    'person_need',
    p_need_id,
    'person_need_reopened',
    jsonb_build_object('status', v_need.status),
    jsonb_build_object('status', 'active')
  );
end;
$$;

create policy need_category_codes_authenticated_read
on pitikorana.need_category_codes
for select
to authenticated
using (active or pitikorana.is_functional_admin());

create policy person_needs_authorized_read
on pitikorana.person_needs
for select
to authenticated
using (
  pitikorana.can_view_person_need(person_id, visibility, sensitive)
);

revoke all on table pitikorana.need_category_codes from public, anon;
revoke all on table pitikorana.person_needs from public, anon;
revoke insert, update, delete on table pitikorana.need_category_codes from authenticated;
revoke insert, update, delete on table pitikorana.person_needs from authenticated;
grant select on table pitikorana.need_category_codes to authenticated;
grant select on table pitikorana.person_needs to authenticated;

revoke all on function pitikorana.can_view_person_need(uuid, pitikorana.visibility_scope, boolean) from public, anon, authenticated;
revoke all on function pitikorana.save_person_needs(uuid, jsonb) from public, anon, authenticated;
revoke all on function pitikorana.close_person_need(uuid, text, text) from public, anon, authenticated;
revoke all on function pitikorana.reopen_person_need(uuid) from public, anon, authenticated;
grant execute on function pitikorana.can_view_person_need(uuid, pitikorana.visibility_scope, boolean) to authenticated;
grant execute on function pitikorana.save_person_needs(uuid, jsonb) to authenticated;
grant execute on function pitikorana.close_person_need(uuid, text, text) to authenticated;
grant execute on function pitikorana.reopen_person_need(uuid) to authenticated;

comment on table pitikorana.person_needs is
  'Besoins structurés PITIK''ORANA. Les écritures métier passent par des RPC sécurisées.';
comment on column pitikorana.person_needs.description is
  'Description fonctionnelle uniquement; ne pas y stocker de diagnostic médical détaillé.';

commit;
