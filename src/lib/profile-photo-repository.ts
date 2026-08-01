import { getSupabaseClient, PITIKORANA_DB_SCHEMA } from "./supabase.ts";

export const PROFILE_PHOTO_BUCKET = "pitikorana-private";
export const PROFILE_PHOTO_MAX_BYTES = 5 * 1024 * 1024;
export const PROFILE_PHOTO_SIGNED_URL_SECONDS = 300;
export const PROFILE_PHOTO_MIME_TYPES = [
  "image/jpeg",
  "image/png",
  "image/webp",
] as const;

export type ProfilePhotoMimeType = typeof PROFILE_PHOTO_MIME_TYPES[number];
export type ProfilePhotoVisibility =
  | "verification_team"
  | "taranaka"
  | "validated_members"
  | "public_specific_consent";

export type ProfilePhoto = {
  id: string;
  personId: string;
  objectPath: string;
  mediaType: ProfilePhotoMimeType;
  sizeBytes: number;
  visibility: ProfilePhotoVisibility;
  uploadedAt: string;
  signedUrl: string;
};

type FileRow = {
  id: string;
  person_id: string;
  object_path: string;
  media_type: ProfilePhotoMimeType;
  size_bytes: number;
  visibility: ProfilePhotoVisibility;
  uploaded_at: string;
};

export type ProfilePhotoClient = ReturnType<typeof getSupabaseClient>;

export class ProfilePhotoValidationError extends Error {
  readonly reason: "empty" | "unsupported_type" | "too_large";

  constructor(reason: "empty" | "unsupported_type" | "too_large") {
    super(`profile_photo_${reason}`);
    this.name = "ProfilePhotoValidationError";
    this.reason = reason;
  }
}

function dataError(operation: string, error: { message?: string } | null) {
  if (!error) return;
  console.error(`[PITIK'ORANA] Supabase profile photo ${operation} failed`, error.message ?? error);
  throw new Error(`profile_photo_${operation}_failed`);
}

export function validateProfilePhoto(
  file: Pick<File, "size" | "type">,
): asserts file is Pick<File, "size" | "type"> & { type: ProfilePhotoMimeType } {
  if (file.size < 1) throw new ProfilePhotoValidationError("empty");
  if (!PROFILE_PHOTO_MIME_TYPES.includes(file.type as ProfilePhotoMimeType)) {
    throw new ProfilePhotoValidationError("unsupported_type");
  }
  if (file.size > PROFILE_PHOTO_MAX_BYTES) {
    throw new ProfilePhotoValidationError("too_large");
  }
}

function extensionFor(type: ProfilePhotoMimeType) {
  if (type === "image/jpeg") return "jpg";
  if (type === "image/png") return "png";
  return "webp";
}

export function profilePhotoVisibilityFromForm(value: string | undefined): ProfilePhotoVisibility {
  if (value === "taranaka") return "taranaka";
  if (value === "validated" || value === "validated_members") return "validated_members";
  if (value === "public_specific_consent") return "public_specific_consent";
  return "verification_team";
}

export class ProfilePhotoRepository {
  private readonly client: ProfilePhotoClient;

  constructor(client: ProfilePhotoClient = getSupabaseClient()) {
    this.client = client;
  }

  async getPersonProfilePhoto(personId: string): Promise<ProfilePhoto | null> {
    const { data, error } = await this.client
      .from("files")
      .select("id,person_id,object_path,media_type,size_bytes,visibility,uploaded_at")
      .eq("person_id", personId)
      .eq("file_category", "profile_photo")
      .eq("active", true)
      .maybeSingle();
    dataError("read", error);
    if (!data) return null;

    const row = data as FileRow;
    const { data: signed, error: signedError } = await this.client.storage
      .from(PROFILE_PHOTO_BUCKET)
      .createSignedUrl(row.object_path, PROFILE_PHOTO_SIGNED_URL_SECONDS);
    dataError("signed_url", signedError);
    if (!signed?.signedUrl) throw new Error("profile_photo_signed_url_missing");

    return {
      id: row.id,
      personId: row.person_id,
      objectPath: row.object_path,
      mediaType: row.media_type,
      sizeBytes: row.size_bytes,
      visibility: row.visibility,
      uploadedAt: row.uploaded_at,
      signedUrl: signed.signedUrl,
    };
  }

  async uploadPersonProfilePhoto(
    personId: string,
    file: File,
    visibility: ProfilePhotoVisibility,
  ): Promise<ProfilePhoto> {
    validateProfilePhoto(file);
    const objectPath = `people/${personId}/profile/${crypto.randomUUID()}.${extensionFor(file.type)}`;
    const bucket = this.client.storage.from(PROFILE_PHOTO_BUCKET);
    const { error: uploadError } = await bucket.upload(objectPath, file, {
      contentType: file.type,
      upsert: false,
    });
    dataError("upload", uploadError);

    const { error: activationError } = await this.client.rpc("activate_person_profile_photo", {
      p_person_id: personId,
      p_object_path: objectPath,
      p_media_type: file.type,
      p_size_bytes: file.size,
      p_visibility: visibility,
    });
    if (activationError) {
      const { error: cleanupError } = await bucket.remove([objectPath]);
      if (cleanupError) {
        console.error(
          "[PITIK'ORANA] Profile photo orphan cleanup was not completed",
          cleanupError.message,
        );
      }
      dataError("activation", activationError);
    }

    const photo = await this.getPersonProfilePhoto(personId);
    if (!photo) throw new Error("profile_photo_activation_not_visible");
    return photo;
  }

  async replacePersonProfilePhoto(
    personId: string,
    file: File,
    visibility: ProfilePhotoVisibility,
  ) {
    return this.uploadPersonProfilePhoto(personId, file, visibility);
  }

  async archivePersonProfilePhoto(fileId: string): Promise<void> {
    const { error } = await this.client.rpc("archive_person_profile_photo", {
      p_file_id: fileId,
    });
    dataError("archive", error);
  }
}

export function getProfilePhotoRepository() {
  return new ProfilePhotoRepository();
}

export const PROFILE_PHOTO_SCHEMA = PITIKORANA_DB_SCHEMA;
