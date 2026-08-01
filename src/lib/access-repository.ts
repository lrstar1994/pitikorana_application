import { getSupabaseClient } from "./supabase.ts";
import type { AccessStatus } from "./access-control.ts";
import type { SystemRoleCode } from "./authorization.ts";

export type AccessAccount = {
  id: string;
  personId: string | null;
  displayName: string;
  active: boolean;
  accessStatus: AccessStatus;
  mustChangePassword: boolean;
  preferredContactChannel: "sms" | "whatsapp" | "email" | null;
  roles: SystemRoleCode[];
};

export type ValidatedRegistrationWithoutAccount = {
  requestId: string;
  personId: string;
  submittedAt: string;
};

type ProfileRow = {
  id: string;
  person_id: string | null;
  display_name: string;
  active: boolean;
  access_status: AccessStatus;
  must_change_password: boolean;
  preferred_contact_channel: "sms" | "whatsapp" | "email" | null;
};

export class AccessRepository {
  private readonly client: ReturnType<typeof getSupabaseClient>;

  constructor(client: ReturnType<typeof getSupabaseClient> = getSupabaseClient()) {
    this.client = client;
  }

  async listOverview(): Promise<{
    accounts: AccessAccount[];
    validatedWithoutAccount: ValidatedRegistrationWithoutAccount[];
  }> {
    const [profileResult, roleResult, validationResult] = await Promise.all([
      this.client.from("profiles").select(
        "id,person_id,display_name,active,access_status,must_change_password,preferred_contact_channel",
      ).order("display_name"),
      this.client.from("user_role_assignments")
        .select("profile_id,role_code")
        .eq("active", true),
      this.client.from("validation_requests")
        .select("id,person_id,status,created_at")
        .eq("request_type", "public_registration")
        .eq("status", "resolved")
        .order("created_at", { ascending: false }),
    ]);
    const error = profileResult.error ?? roleResult.error ?? validationResult.error;
    if (error) throw new Error(`access_overview_failed:${error.message}`);

    const rolesByProfile = new Map<string, SystemRoleCode[]>();
    for (const row of (roleResult.data ?? []) as Array<{ profile_id: string; role_code: SystemRoleCode }>) {
      rolesByProfile.set(row.profile_id, [...(rolesByProfile.get(row.profile_id) ?? []), row.role_code]);
    }
    const profiles = (profileResult.data ?? []) as unknown as ProfileRow[];
    const personIdsWithAccount = new Set(profiles.flatMap((profile) => profile.person_id ? [profile.person_id] : []));
    const accounts = profiles.map((profile) => ({
      id: profile.id,
      personId: profile.person_id,
      displayName: profile.display_name,
      active: profile.active,
      accessStatus: profile.access_status,
      mustChangePassword: profile.must_change_password,
      preferredContactChannel: profile.preferred_contact_channel,
      roles: rolesByProfile.get(profile.id) ?? [],
    }));
    const validatedWithoutAccount = ((validationResult.data ?? []) as Array<{
      id: string; person_id: string | null; created_at: string;
    }>).flatMap((request) => request.person_id && !personIdsWithAccount.has(request.person_id)
      ? [{ requestId: request.id, personId: request.person_id, submittedAt: request.created_at }]
      : []);
    return { accounts, validatedWithoutAccount };
  }
}

let singleton: AccessRepository | null = null;
export function getAccessRepository(): AccessRepository {
  if (!singleton) singleton = new AccessRepository();
  return singleton;
}
