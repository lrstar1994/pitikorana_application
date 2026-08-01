import { getSupabaseClient } from "./supabase.ts";

export const supportSubjects = [
  "connection_problem",
  "registration_help",
  "profile_help",
  "information_correction",
  "genealogy_question",
  "general_question",
  "other",
] as const;

export const supportChannels = [
  "phone",
  "whatsapp",
  "facebook",
  "email",
] as const;

export const supportStatuses = [
  "new",
  "in_progress",
  "answered",
  "closed",
] as const;

export type SupportSubject = typeof supportSubjects[number];
export type SupportChannel = typeof supportChannels[number];
export type SupportStatus = typeof supportStatuses[number];

export type PublicSupportRequestInput = {
  requesterName: string;
  phone: string;
  email: string;
  facebook: string;
  preferredChannel: SupportChannel;
  subject: SupportSubject;
  message: string;
  website?: string;
};

export type SupportRequest = {
  id: string;
  requesterName: string;
  phone: string | null;
  email: string | null;
  facebook: string | null;
  preferredChannel: SupportChannel;
  subject: SupportSubject;
  message: string;
  status: SupportStatus;
  assignedTo: string | null;
  assignedName: string | null;
  internalNote: string | null;
  createdAt: string;
  updatedAt: string;
  respondedAt: string | null;
  closedAt: string | null;
};

export type SupportAssignee = {
  id: string;
  displayName: string;
};

export type SupportHistoryItem = {
  id: number;
  action: string;
  actorName: string | null;
  oldStatus: SupportStatus | null;
  newStatus: SupportStatus | null;
  createdAt: string;
};

export type ManageSupportRequestInput = {
  requestId: string;
  status: SupportStatus;
  assignedTo: string | null;
  internalNote: string;
};

type SupportRequestRow = {
  id: string;
  requester_name: string;
  phone: string | null;
  email: string | null;
  facebook: string | null;
  preferred_channel: SupportChannel;
  subject: SupportSubject;
  message: string;
  status: SupportStatus;
  assigned_to: string | null;
  internal_note: string | null;
  created_at: string;
  updated_at: string;
  responded_at: string | null;
  closed_at: string | null;
  assigned_profile?: { display_name: string } | Array<{ display_name: string }> | null;
};

type SupportHistoryRow = {
  id: number;
  action: string;
  actor_name: string | null;
  old_status: SupportStatus | null;
  new_status: SupportStatus | null;
  created_at: string;
};

export type SupportValidationReason =
  | "name_required"
  | "name_too_long"
  | "message_required"
  | "message_too_long"
  | "contact_required"
  | "phone_invalid"
  | "email_invalid"
  | "facebook_invalid"
  | "unsafe_text"
  | "subject_invalid"
  | "channel_invalid"
  | "bot_detected";

export class SupportValidationError extends Error {
  readonly reason: SupportValidationReason;

  constructor(reason: SupportValidationReason) {
    super(`support_${reason}`);
    this.name = "SupportValidationError";
    this.reason = reason;
  }
}

function normalizeSingleLine(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function assertPlainText(...values: string[]) {
  if (values.some((value) => /[<>]/.test(value))) {
    throw new SupportValidationError("unsafe_text");
  }
}

export function validatePublicSupportRequest(
  input: PublicSupportRequestInput,
): PublicSupportRequestInput {
  const requesterName = normalizeSingleLine(input.requesterName);
  const phone = normalizeSingleLine(input.phone);
  const email = normalizeSingleLine(input.email).toLowerCase();
  const facebook = normalizeSingleLine(input.facebook);
  const message = input.message.trim().replace(/\r\n?/g, "\n");
  const website = normalizeSingleLine(input.website ?? "");

  if (website) throw new SupportValidationError("bot_detected");
  if (!requesterName) throw new SupportValidationError("name_required");
  if (requesterName.length > 120) throw new SupportValidationError("name_too_long");
  if (!message) throw new SupportValidationError("message_required");
  if (message.length > 4000) throw new SupportValidationError("message_too_long");
  if (!supportSubjects.includes(input.subject)) throw new SupportValidationError("subject_invalid");
  if (!supportChannels.includes(input.preferredChannel)) throw new SupportValidationError("channel_invalid");
  if (!phone && !email && !facebook) throw new SupportValidationError("contact_required");
  if (phone && !/^\+?[0-9][0-9 .()/-]{5,29}$/.test(phone)) {
    throw new SupportValidationError("phone_invalid");
  }
  if (email && (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))) {
    throw new SupportValidationError("email_invalid");
  }
  if (facebook.length > 255) throw new SupportValidationError("facebook_invalid");
  if (
    (input.preferredChannel === "phone" || input.preferredChannel === "whatsapp")
    && !phone
  ) {
    throw new SupportValidationError("contact_required");
  }
  if (input.preferredChannel === "email" && !email) {
    throw new SupportValidationError("contact_required");
  }
  if (input.preferredChannel === "facebook" && !facebook) {
    throw new SupportValidationError("contact_required");
  }
  assertPlainText(requesterName, phone, email, facebook, message);

  return {
    ...input,
    requesterName,
    phone,
    email,
    facebook,
    message,
    website: "",
  };
}

function rowAssigneeName(row: SupportRequestRow): string | null {
  if (Array.isArray(row.assigned_profile)) {
    return row.assigned_profile[0]?.display_name ?? null;
  }
  return row.assigned_profile?.display_name ?? null;
}

function mapRequest(row: SupportRequestRow): SupportRequest {
  return {
    id: row.id,
    requesterName: row.requester_name,
    phone: row.phone,
    email: row.email,
    facebook: row.facebook,
    preferredChannel: row.preferred_channel,
    subject: row.subject,
    message: row.message,
    status: row.status,
    assignedTo: row.assigned_to,
    assignedName: rowAssigneeName(row),
    internalNote: row.internal_note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    respondedAt: row.responded_at,
    closedAt: row.closed_at,
  };
}

function supportError(operation: string, error: { message?: string } | null) {
  if (!error) return;
  throw new Error(`support_${operation}_failed:${error.message ?? "unknown"}`);
}

const statusPriority: Record<SupportStatus, number> = {
  new: 0,
  in_progress: 1,
  answered: 2,
  closed: 3,
};

export class SupportRepository {
  private readonly client: ReturnType<typeof getSupabaseClient>;

  constructor(client: ReturnType<typeof getSupabaseClient> = getSupabaseClient()) {
    this.client = client;
  }

  async submitPublicRequest(input: PublicSupportRequestInput): Promise<string> {
    const validated = validatePublicSupportRequest(input);
    const { data, error } = await this.client.rpc("submit_public_support_request", {
      p_requester_name: validated.requesterName,
      p_phone: validated.phone || null,
      p_email: validated.email || null,
      p_facebook: validated.facebook || null,
      p_preferred_channel: validated.preferredChannel,
      p_subject: validated.subject,
      p_message: validated.message,
      p_website: validated.website ?? "",
    });
    supportError("submit", error);
    if (typeof data !== "string") throw new Error("support_submit_missing_id");
    return data;
  }

  async listRequests(): Promise<SupportRequest[]> {
    const { data, error } = await this.client
      .from("support_requests")
      .select(
        "id,requester_name,phone,email,facebook,preferred_channel,subject,message,status,assigned_to,internal_note,created_at,updated_at,responded_at,closed_at,assigned_profile:profiles!support_requests_assigned_to_fkey(display_name)",
      )
      .order("created_at", { ascending: false });
    supportError("list", error);
    return ((data ?? []) as unknown as SupportRequestRow[])
      .map(mapRequest)
      .sort((left, right) =>
        statusPriority[left.status] - statusPriority[right.status]
        || Date.parse(right.createdAt) - Date.parse(left.createdAt));
  }

  async listAssignees(): Promise<SupportAssignee[]> {
    const { data, error } = await this.client
      .from("profiles")
      .select("id,display_name")
      .eq("active", true)
      .order("display_name");
    supportError("assignees", error);
    return ((data ?? []) as Array<{ id: string; display_name: string }>).map((row) => ({
      id: row.id,
      displayName: row.display_name,
    }));
  }

  async listHistory(requestId: string): Promise<SupportHistoryItem[]> {
    const { data, error } = await this.client.rpc("list_support_request_history", {
      p_request_id: requestId,
    });
    supportError("history", error);
    return ((data ?? []) as SupportHistoryRow[]).map((row) => ({
      id: row.id,
      action: row.action,
      actorName: row.actor_name,
      oldStatus: row.old_status,
      newStatus: row.new_status,
      createdAt: row.created_at,
    }));
  }

  async manageRequest(input: ManageSupportRequestInput): Promise<void> {
    if (!supportStatuses.includes(input.status)) {
      throw new SupportValidationError("subject_invalid");
    }
    if (input.internalNote.length > 2000 || /[<>]/.test(input.internalNote)) {
      throw new SupportValidationError(
        input.internalNote.length > 2000 ? "message_too_long" : "unsafe_text",
      );
    }
    const { error } = await this.client.rpc("manage_support_request", {
      p_request_id: input.requestId,
      p_status: input.status,
      p_assigned_to: input.assignedTo,
      p_internal_note: input.internalNote.trim() || null,
    });
    supportError("manage", error);
  }
}

let singleton: SupportRepository | null = null;

export function getSupportRepository(): SupportRepository {
  if (!singleton) singleton = new SupportRepository();
  return singleton;
}
