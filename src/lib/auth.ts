import type { Session } from "@supabase/supabase-js";
import {
  getSupabaseClient,
  isSupabaseConfigured,
  PITIKORANA_DB_SCHEMA,
} from "./supabase.ts";
import {
  activeRoleCodes,
  type RoleAssignment,
  type RoleScopeType,
  type SystemRoleCode,
} from "./authorization.ts";
import {
  parseLoginIdentifier,
  type AccessStatus,
} from "./access-control.ts";

export type AuthProfile = {
  id: string;
  personId: string | null;
  displayName: string;
  preferredLanguage: "mg" | "fr";
  active: boolean;
  accessStatus: AccessStatus;
  mustChangePassword: boolean;
  preferredContactChannel: "sms" | "whatsapp" | "email" | null;
};

export type AuthStatus =
  | "loading"
  | "authenticated"
  | "anonymous"
  | "pending"
  | "inactive"
  | "unauthorized"
  | "unavailable"
  | "error";

export type AuthSnapshot = {
  status: AuthStatus;
  session: Session | null;
  profile: AuthProfile | null;
  assignments: RoleAssignment[];
  roles: SystemRoleCode[];
  errorCode: string | null;
};

type ProfileRow = {
  id: string;
  person_id: string | null;
  display_name: string;
  preferred_language: "mg" | "fr";
  active: boolean;
  access_status?: AccessStatus;
  must_change_password?: boolean;
  preferred_contact_channel?: "sms" | "whatsapp" | "email" | null;
};

type RoleRow = {
  role_code: SystemRoleCode;
  scope_type: RoleScopeType;
  scope_node_id: string | null;
  starts_at: string;
  ends_at: string | null;
  active: boolean;
};

type AccessContext = {
  id: string;
  person_id: string | null;
  display_name: string;
  preferred_language: "mg" | "fr";
  active: boolean;
  access_status: AccessStatus;
  must_change_password: boolean;
  preferred_contact_channel: "sms" | "whatsapp" | "email" | null;
  roles: RoleRow[];
};

const anonymousSnapshot: AuthSnapshot = {
  status: "anonymous",
  session: null,
  profile: null,
  assignments: [],
  roles: [],
  errorCode: null,
};

export const unavailableAuthSnapshot: AuthSnapshot = {
  ...anonymousSnapshot,
  status: "unavailable",
  errorCode: "supabase_not_configured",
};

function mapAssignment(row: RoleRow): RoleAssignment {
  return {
    roleCode: row.role_code,
    scopeType: row.scope_type,
    scopeNodeId: row.scope_node_id,
    startsAt: row.starts_at,
    endsAt: row.ends_at,
    active: row.active,
  };
}

export async function loadAuthSnapshot(
  client: ReturnType<typeof getSupabaseClient> = getSupabaseClient(),
): Promise<AuthSnapshot> {
  const { data: sessionData, error: sessionError } = await client.auth.getSession();
  if (sessionError) {
    return { ...anonymousSnapshot, status: "error", errorCode: "session_read_failed" };
  }
  const session = sessionData.session;
  if (!session) return anonymousSnapshot;

  const accessRpc = typeof client.rpc === "function"
    ? await client.rpc("get_current_access_context")
    : { data: null, error: { message: "rpc_unavailable" } };
  if (!accessRpc.error && accessRpc.data) {
    const context = accessRpc.data as unknown as AccessContext;
    const profile: AuthProfile = {
      id: context.id,
      personId: context.person_id,
      displayName: context.display_name,
      preferredLanguage: context.preferred_language,
      active: context.active,
      accessStatus: context.access_status,
      mustChangePassword: context.must_change_password,
      preferredContactChannel: context.preferred_contact_channel,
    };
    const assignments = (context.roles ?? []).map(mapAssignment);
    if (!profile.active || profile.accessStatus === "disabled") {
      return { status: "inactive", session, profile, assignments: [], roles: [], errorCode: "account_inactive" };
    }
    if (profile.accessStatus === "pending") {
      return { status: "pending", session, profile, assignments: [], roles: [], errorCode: "account_pending" };
    }
    const roles = activeRoleCodes(assignments);
    if (roles.length === 0) {
      return { status: "unauthorized", session, profile, assignments: [], roles: [], errorCode: "account_unauthorized" };
    }
    return { status: "authenticated", session, profile, assignments, roles, errorCode: null };
  }

  const { data: profileData, error: profileError } = await client
    .schema(PITIKORANA_DB_SCHEMA)
    .from("profiles")
    .select("id,person_id,display_name,preferred_language,active")
    .eq("id", session.user.id)
    .maybeSingle();

  if (profileError || !profileData) {
    return {
      ...anonymousSnapshot,
      session,
      status: "error",
      errorCode: profileError ? "profile_read_failed" : "profile_missing",
    };
  }

  const profileRow = profileData as unknown as ProfileRow;
  const profile: AuthProfile = {
    id: profileRow.id,
    personId: profileRow.person_id,
    displayName: profileRow.display_name,
    preferredLanguage: profileRow.preferred_language,
    active: profileRow.active,
    accessStatus: profileRow.access_status ?? (profileRow.active ? "active" : "disabled"),
    mustChangePassword: profileRow.must_change_password ?? false,
    preferredContactChannel: profileRow.preferred_contact_channel ?? null,
  };

  if (!profile.active) {
    return {
      status: "inactive",
      session,
      profile,
      assignments: [],
      roles: [],
      errorCode: "account_inactive",
    };
  }

  const { data: roleData, error: roleError } = await client
    .schema(PITIKORANA_DB_SCHEMA)
    .from("user_role_assignments")
    .select("role_code,scope_type,scope_node_id,starts_at,ends_at,active")
    .eq("profile_id", profile.id)
    .eq("active", true);

  if (roleError) {
    return {
      status: "error",
      session,
      profile,
      assignments: [],
      roles: [],
      errorCode: "roles_read_failed",
    };
  }

  const assignments = ((roleData ?? []) as unknown as RoleRow[]).map(mapAssignment);
  const roles = activeRoleCodes(assignments);
  if (roles.length === 0) {
    return {
      status: "unauthorized",
      session,
      profile,
      assignments: [],
      roles: [],
      errorCode: "account_unauthorized",
    };
  }
  return {
    status: "authenticated",
    session,
    profile,
    assignments,
    roles,
    errorCode: null,
  };
}

export async function signInWithPassword(identifierValue: string, password: string): Promise<AuthSnapshot> {
  if (!isSupabaseConfigured) return unavailableAuthSnapshot;
  const identifier = parseLoginIdentifier(identifierValue);
  if (!identifier) {
    return { ...anonymousSnapshot, status: "error", errorCode: "invalid_identifier" };
  }
  const client = getSupabaseClient();
  const credentials = identifier.kind === "email"
    ? { email: identifier.value, password }
    : { phone: identifier.value, password };
  const { error } = await client.auth.signInWithPassword(credentials);
  if (error) {
    return {
      ...anonymousSnapshot,
      status: "error",
      errorCode: error.code === "invalid_credentials" ? "invalid_credentials" : "sign_in_failed",
    };
  }
  const snapshot = await loadAuthSnapshot(client);
  if (snapshot.status === "inactive" || snapshot.status === "unauthorized") {
    await client.auth.signOut();
    return { ...snapshot, session: null };
  }
  return snapshot;
}

export async function updatePassword(password: string): Promise<"updated" | "failed" | "unavailable"> {
  if (!isSupabaseConfigured) return "unavailable";
  const client = getSupabaseClient();
  const { error } = await client.auth.updateUser({ password });
  return error ? "failed" : "updated";
}

export async function changeRequiredPassword(password: string): Promise<"completed" | "failed" | "unavailable"> {
  if (!isSupabaseConfigured) return "unavailable";
  const client = getSupabaseClient();
  const { data } = await client.auth.getSession();
  const session = data.session;
  if (!session) return "failed";
  try {
    const response = await fetch("/api/auth/complete-password-change", {
      method: "POST",
      headers: {
        "Authorization": "Bearer " + session.access_token,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ password, refreshToken: session.refresh_token }),
    });
    return response.ok ? "completed" : "failed";
  } catch {
    return "failed";
  }
}

// export async function signOutFromSupabase(): Promise<void> {
//   if (!isSupabaseConfigured) return;
//   const { error } = await getSupabaseClient().auth.signOut();
//   if (error) throw new Error("sign_out_failed");
// }
export async function signOutFromSupabase(): Promise<void> {
  if (!isSupabaseConfigured) return;

  const { error } = await getSupabaseClient().auth.signOut({
    scope: "local",
  });

  if (error) {
    console.error("[PITIK'ORANA] Supabase sign out failed", {
      message: error.message,
      status: error.status,
      code: error.code,
    });
  }
}

export async function requestPasswordReset(email: string, redirectTo: string): Promise<"sent" | "failed" | "unavailable"> {
  if (!isSupabaseConfigured) return "unavailable";
  const { error } = await getSupabaseClient().auth.resetPasswordForEmail(email, { redirectTo });
  return error ? "failed" : "sent";
}

export function subscribeToAuthChanges(listener: (snapshot: AuthSnapshot) => void): () => void {
  if (!isSupabaseConfigured) return () => undefined;
  const client = getSupabaseClient();
  const { data } = client.auth.onAuthStateChange(() => {
    void loadAuthSnapshot(client).then(listener);
  });
  return () => data.subscription.unsubscribe();
}

export async function updatePreferredLanguage(language: "mg" | "fr"): Promise<void> {
  if (!isSupabaseConfigured) return;
  const client = getSupabaseClient();
  const { data } = await client.auth.getSession();
  if (!data.session) return;
  const { error } = await client
    .schema(PITIKORANA_DB_SCHEMA)
    .from("profiles")
    .update({ preferred_language: language })
    .eq("id", data.session.user.id);
  if (error) console.error("[PITIK'ORANA] Preferred language update failed");
}
