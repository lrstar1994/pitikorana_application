begin;

insert into storage.buckets (
  id,
  name,
  public,
  file_size_limit,
  allowed_mime_types
)
values (
  'pitikorana-private',
  'pitikorana-private',
  false,
  5242880,
  array['image/jpeg', 'image/png', 'image/webp']
);

alter table pitikorana.files
  add column file_category text not null default 'attachment',
  add column active boolean not null default true,
  add column archived_at timestamptz,
  add column archived_by uuid references pitikorana.profiles(id),
  add column replaced_by uuid references pitikorana.files(id),
  add column updated_at timestamptz not null default now(),
  add constraint files_category_check
    check (btrim(file_category) <> ''),
  add constraint files_profile_photo_storage_check
    check (
      file_category <> 'profile_photo'
      or (
        bucket = 'pitikorana-private'
        and media_type in ('image/jpeg', 'image/png', 'image/webp')
        and size_bytes between 1 and 5242880
        and object_path ~ '^people/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/profile/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$'
      )
    ),
  add constraint files_profile_photo_archive_check
    check (
      file_category <> 'profile_photo'
      or (
        (active and archived_at is null and archived_by is null)
        or
        (not active and archived_at is not null)
      )
    );

create unique index files_one_active_profile_photo_per_person
  on pitikorana.files(person_id)
  where file_category = 'profile_photo' and active;

create index files_profile_photo_history_idx
  on pitikorana.files(person_id, uploaded_at desc)
  where file_category = 'profile_photo';

create trigger files_set_updated_at
before update on pitikorana.files
for each row execute function pitikorana.set_updated_at();

create or replace function pitikorana.can_manage_profile_photo_object(p_object_path text)
returns boolean
language plpgsql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_person_id uuid;
begin
  if auth.uid() is null then
    return false;
  end if;
  if p_object_path !~ '^people/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}/profile/[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\.(jpg|jpeg|png|webp)$' then
    return false;
  end if;
  v_person_id := split_part(p_object_path, '/', 2)::uuid;
  return pitikorana.can_edit_person(v_person_id);
end;
$$;

create or replace function pitikorana.can_view_profile_photo(p_file_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from pitikorana.files photo
    join pitikorana.people person on person.id = photo.person_id
    where photo.id = p_file_id
      and photo.file_category = 'profile_photo'
      and photo.active
      and photo.archived_at is null
      and (
        person.id = pitikorana.current_person_id()
        or pitikorana.can_edit_person(person.id)
        or pitikorana.is_functional_admin()
        or (
          pitikorana.has_role('member')
          and pitikorana.can_read_person(person.id)
          and exists (
            select 1
            from pitikorana.consent_records consent
            where consent.person_id = person.id
              and consent.consent_type = 'photo_storage'
              and consent.revoked_at is null
              and (
                consent.status = 'granted'
                or (
                  person.life_status = 'deceased'
                  and consent.status = 'deceased'
                )
              )
          )
          and (
            photo.visibility = 'validated_members'
            or photo.visibility = 'public_specific_consent'
            or (
              photo.visibility = 'taranaka'
              and pitikorana.shares_taranaka_with_current_person(person.id)
            )
          )
        )
      )
  );
$$;

create or replace function pitikorana.can_view_profile_photo_object(p_object_path text)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, pitikorana
as $$
  select exists (
    select 1
    from pitikorana.files photo
    where photo.bucket = 'pitikorana-private'
      and photo.object_path = p_object_path
      and pitikorana.can_view_profile_photo(photo.id)
  );
$$;

create or replace function pitikorana.activate_person_profile_photo(
  p_person_id uuid,
  p_object_path text,
  p_media_type text,
  p_size_bytes bigint,
  p_visibility pitikorana.visibility_scope
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_old_file_id uuid;
  v_new_file_id uuid;
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;

  v_profile_id := pitikorana.current_profile_id();
  if v_profile_id is null or not pitikorana.can_edit_person(p_person_id) then
    raise exception 'profile_photo_write_forbidden';
  end if;
  if not pitikorana.can_manage_profile_photo_object(p_object_path) then
    raise exception 'profile_photo_path_invalid';
  end if;
  if split_part(p_object_path, '/', 2)::uuid <> p_person_id then
    raise exception 'profile_photo_person_path_mismatch';
  end if;
  if p_media_type not in ('image/jpeg', 'image/png', 'image/webp') then
    raise exception 'profile_photo_media_type_invalid';
  end if;
  if p_size_bytes is null or p_size_bytes < 1 or p_size_bytes > 5242880 then
    raise exception 'profile_photo_size_invalid';
  end if;
  if not (
    (p_media_type = 'image/jpeg' and p_object_path ~ '\.(jpg|jpeg)$')
    or (p_media_type = 'image/png' and p_object_path ~ '\.png$')
    or (p_media_type = 'image/webp' and p_object_path ~ '\.webp$')
  ) then
    raise exception 'profile_photo_extension_mismatch';
  end if;
  if not exists (
    select 1
    from storage.objects storage_object
    where storage_object.bucket_id = 'pitikorana-private'
      and storage_object.name = p_object_path
  ) then
    raise exception 'profile_photo_storage_object_missing';
  end if;

  select photo.id
  into v_old_file_id
  from pitikorana.files photo
  where photo.person_id = p_person_id
    and photo.file_category = 'profile_photo'
    and photo.active
  for update;

  if v_old_file_id is not null then
    update pitikorana.files
    set
      active = false,
      archived_at = now(),
      archived_by = v_profile_id
    where id = v_old_file_id;
  end if;

  insert into pitikorana.files(
    person_id,
    bucket,
    object_path,
    media_type,
    size_bytes,
    visibility,
    uploaded_by,
    file_category,
    active
  )
  values (
    p_person_id,
    'pitikorana-private',
    p_object_path,
    p_media_type,
    p_size_bytes,
    p_visibility,
    v_profile_id,
    'profile_photo',
    true
  )
  returning id into v_new_file_id;

  if v_old_file_id is not null then
    update pitikorana.files
    set replaced_by = v_new_file_id
    where id = v_old_file_id;
  end if;

  insert into pitikorana.audit_logs(
    actor_id, entity_type, entity_id, action, old_values, new_values
  )
  values (
    v_profile_id,
    'profile_photo',
    v_new_file_id,
    case when v_old_file_id is null then 'profile_photo_added' else 'profile_photo_replaced' end,
    case when v_old_file_id is null then null else jsonb_build_object('file_id', v_old_file_id) end,
    jsonb_build_object(
      'file_id', v_new_file_id,
      'person_id', p_person_id,
      'visibility', p_visibility
    )
  );

  return v_new_file_id;
end;
$$;

create or replace function pitikorana.archive_person_profile_photo(
  p_file_id uuid
)
returns void
language plpgsql
security definer
set search_path = pg_catalog, pitikorana
as $$
declare
  v_profile_id uuid;
  v_photo pitikorana.files%rowtype;
begin
  if auth.uid() is null then
    raise exception 'authentication_required';
  end if;

  v_profile_id := pitikorana.current_profile_id();
  select photo.*
  into v_photo
  from pitikorana.files photo
  where photo.id = p_file_id
    and photo.file_category = 'profile_photo'
  for update;

  if not found then
    raise exception 'profile_photo_not_found';
  end if;
  if v_profile_id is null or not pitikorana.can_edit_person(v_photo.person_id) then
    raise exception 'profile_photo_write_forbidden';
  end if;
  if not v_photo.active then
    return;
  end if;

  update pitikorana.files
  set
    active = false,
    archived_at = now(),
    archived_by = v_profile_id
  where id = p_file_id;

  insert into pitikorana.audit_logs(
    actor_id, entity_type, entity_id, action, old_values, new_values
  )
  values (
    v_profile_id,
    'profile_photo',
    p_file_id,
    'profile_photo_archived',
    jsonb_build_object('active', true),
    jsonb_build_object('active', false, 'person_id', v_photo.person_id)
  );
end;
$$;

drop policy if exists files_select_visibility on pitikorana.files;
drop policy if exists files_insert_editor on pitikorana.files;
drop policy if exists files_update_uploader_or_admin on pitikorana.files;

create policy files_authorized_read
on pitikorana.files
for select
to authenticated
using (
  (
    file_category = 'profile_photo'
    and pitikorana.can_view_profile_photo(id)
  )
  or (
    file_category <> 'profile_photo'
    and person_id is not null
    and pitikorana.can_view_contact(person_id, visibility)
  )
);

create policy pitikorana_profile_photos_select
on storage.objects
for select
to authenticated
using (
  bucket_id = 'pitikorana-private'
  and pitikorana.can_view_profile_photo_object(name)
);

create policy pitikorana_profile_photos_insert
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'pitikorana-private'
  and pitikorana.can_manage_profile_photo_object(name)
);

create policy pitikorana_profile_photo_orphan_cleanup
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'pitikorana-private'
  and pitikorana.can_manage_profile_photo_object(name)
  and not exists (
    select 1
    from pitikorana.files photo
    where photo.bucket = 'pitikorana-private'
      and photo.object_path = name
      and photo.active
  )
);

revoke all on table pitikorana.files from PUBLIC, anon;
revoke insert, update, delete on table pitikorana.files from authenticated;
grant select on table pitikorana.files to authenticated;

revoke all on function pitikorana.can_manage_profile_photo_object(text) from PUBLIC, anon, authenticated;
revoke all on function pitikorana.can_view_profile_photo(uuid) from PUBLIC, anon, authenticated;
revoke all on function pitikorana.can_view_profile_photo_object(text) from PUBLIC, anon, authenticated;
revoke all on function pitikorana.activate_person_profile_photo(uuid, text, text, bigint, pitikorana.visibility_scope) from PUBLIC, anon, authenticated;
revoke all on function pitikorana.archive_person_profile_photo(uuid) from PUBLIC, anon, authenticated;
grant execute on function pitikorana.can_manage_profile_photo_object(text) to authenticated;
grant execute on function pitikorana.can_view_profile_photo(uuid) to authenticated;
grant execute on function pitikorana.can_view_profile_photo_object(text) to authenticated;
grant execute on function pitikorana.activate_person_profile_photo(uuid, text, text, bigint, pitikorana.visibility_scope) to authenticated;
grant execute on function pitikorana.archive_person_profile_photo(uuid) to authenticated;

comment on table pitikorana.files is
  'Métadonnées des fichiers PITIK''ORANA. Les photos de profil sont privées dans Supabase Storage.';
comment on column pitikorana.files.object_path is
  'Chemin Storage stable sans nom, téléphone, e-mail ni autre donnée personnelle.';

commit;
