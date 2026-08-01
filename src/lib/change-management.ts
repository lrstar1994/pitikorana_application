export type AppRole = "agent" | "validator" | "admin" | "person";
export type ChangeRequestStatus = "pending" | "validated" | "rejected" | "clarification" | "conflict";
export type ChangeDecision = Exclude<ChangeRequestStatus, "pending">;

export const DIRECT_EDITABLE_FIELDS = [
  "phone", "whatsapp", "email", "city", "region", "country", "activity",
  "employer", "studies", "training", "experience", "skills",
  "shareableSkills", "interests", "needs", "photo", "photoVisibility",
  "phoneVisibility", "whatsappVisibility", "emailVisibility", "locationVisibility",
  "preferredNotification", "consent",
] as const;

export const SENSITIVE_FIELDS = [
  "razambe", "taranaka", "sampana", "father", "mother", "spouse", "child",
  "sibling", "removeParentChild", "removeSpouse", "lifeStatus", "mergeDuplicates",
  "splitMergedRecords", "referenceRazambe", "falimanjakaOrigin",
] as const;

export type DirectField = typeof DIRECT_EDITABLE_FIELDS[number];
export type SensitiveField = typeof SENSITIVE_FIELDS[number];
export type ChangeField = DirectField | SensitiveField;

export type ChangeRequest = {
  id: string;
  personId: string;
  field: SensitiveField;
  currentValue: string;
  proposedValue: string;
  reason: string;
  source: string;
  confirmer: string;
  attachment: string;
  additionalNote: string;
  submittedBy: string;
  assignedTo: string;
  status: ChangeRequestStatus;
  createdAt: string;
  updatedAt: string;
  decidedBy: string;
  decidedAt: string;
  decisionNote: string;
};

export type AuditEntry = {
  id: string;
  personId: string;
  field: ChangeField;
  oldValue: string;
  newValue: string;
  actor: string;
  createdAt: string;
  kind: "direct" | "genealogy" | "consent" | "photo" | "contact" | "attachment" | "duplicate";
  status: ChangeRequestStatus | "applied";
  validatedBy: string;
  decisionNote: string;
  source: string;
};

export type ChangeManagementState = {
  overrides: Record<string, Partial<Record<ChangeField, string>>>;
  requests: ChangeRequest[];
  audit: AuditEntry[];
};

export type CorrectionInput = Omit<ChangeRequest, "id" | "status" | "createdAt" | "updatedAt" | "decidedBy" | "decidedAt" | "decisionNote">;

export const EMPTY_CHANGE_STATE: ChangeManagementState = { overrides: {}, requests: [], audit: [] };

function entryKind(field: ChangeField): AuditEntry["kind"] {
  if (field === "consent") return "consent";
  if (field === "photo" || field === "photoVisibility") return "photo";
  if (["phone", "whatsapp", "email", "city", "region", "country", "phoneVisibility", "whatsappVisibility", "emailVisibility", "locationVisibility", "preferredNotification"].includes(field)) return "contact";
  if (field === "mergeDuplicates" || field === "splitMergedRecords") return "duplicate";
  if ((SENSITIVE_FIELDS as readonly string[]).includes(field)) return "genealogy";
  return "direct";
}

export function createInitialChangeState(): ChangeManagementState {
  const createdAt = "2026-08-01T10:20:00.000Z";
  return {
    overrides: {},
    requests: [{
      id: "change-demo-001",
      personId: "demo-001",
      field: "sampana",
      currentValue: "HONORÉ sy Fara",
      proposedValue: "RAKOTO sy Lalao",
      reason: "Fanitsiana natolotry ny havana nandritra ny fanisana.",
      source: "Fanazavan’i RAZAFY Lalao",
      confirmer: "RAZAFIMANJATO Solo",
      attachment: "porofo-sampana-demo.pdf",
      additionalNote: "",
      submittedBy: "RAKOTO Andry",
      assignedTo: "ANDRIAMIH Aina",
      status: "pending",
      createdAt,
      updatedAt: createdAt,
      decidedBy: "",
      decidedAt: "",
      decisionNote: "",
    }],
    audit: [{
      id: "audit-demo-001",
      personId: "demo-001",
      field: "phone",
      oldValue: "034 01 000 00",
      newValue: "034 01 000 01",
      actor: "RAKOTO Andry",
      createdAt: "2026-08-01T09:15:00.000Z",
      kind: "contact",
      status: "applied",
      validatedBy: "",
      decisionNote: "",
      source: "Ilay olona",
    }],
  };
}

export function recordDirectChanges(
  state: ChangeManagementState,
  personId: string,
  currentValues: Partial<Record<DirectField, string>>,
  changes: Partial<Record<DirectField, string>>,
  actor: string,
  now = new Date().toISOString(),
): ChangeManagementState {
  const changedEntries = Object.entries(changes).filter(([field, value]) =>
    value !== undefined && value !== (currentValues[field as DirectField] ?? "")
  ) as Array<[DirectField, string]>;
  if (!changedEntries.length) return state;
  return {
    ...state,
    overrides: {
      ...state.overrides,
      [personId]: { ...(state.overrides[personId] ?? {}), ...Object.fromEntries(changedEntries) },
    },
    audit: [
      ...changedEntries.map(([field, value], index): AuditEntry => ({
        id: `audit-${Date.parse(now)}-${index}`,
        personId,
        field,
        oldValue: currentValues[field] ?? "",
        newValue: value,
        actor,
        createdAt: now,
        kind: entryKind(field),
        status: "applied",
        validatedBy: "",
        decisionNote: "",
        source: "Modification directe",
      })),
      ...state.audit,
    ],
  };
}

export function submitCorrectionRequest(
  state: ChangeManagementState,
  input: CorrectionInput,
  now = new Date().toISOString(),
): ChangeManagementState {
  const request: ChangeRequest = {
    ...input,
    id: `change-${Date.parse(now)}-${state.requests.length}`,
    status: "pending",
    createdAt: now,
    updatedAt: now,
    decidedBy: "",
    decidedAt: "",
    decisionNote: "",
  };
  return {
    ...state,
    requests: [request, ...state.requests],
    audit: [{
      id: `audit-request-${request.id}`,
      personId: request.personId,
      field: request.field,
      oldValue: request.currentValue,
      newValue: request.proposedValue,
      actor: request.submittedBy,
      createdAt: now,
      kind: entryKind(request.field),
      status: "pending",
      validatedBy: "",
      decisionNote: "",
      source: request.source,
    }, ...state.audit],
  };
}

export function decideCorrectionRequest(
  state: ChangeManagementState,
  requestId: string,
  decision: ChangeDecision,
  decisionNote: string,
  responsible: string,
  now = new Date().toISOString(),
): ChangeManagementState {
  const request = state.requests.find((item) => item.id === requestId);
  if (!request) throw new Error("request_not_found");
  if (decision !== "validated" && !decisionNote.trim()) throw new Error("decision_note_required");
  const updatedRequest = { ...request, status: decision, decisionNote: decisionNote.trim(), decidedBy: responsible, decidedAt: now, updatedAt: now };
  const overrides = decision === "validated"
    ? { ...state.overrides, [request.personId]: { ...(state.overrides[request.personId] ?? {}), [request.field]: request.proposedValue } }
    : state.overrides;
  return {
    ...state,
    overrides,
    requests: state.requests.map((item) => item.id === requestId ? updatedRequest : item),
    audit: [{
      id: `audit-decision-${requestId}-${Date.parse(now)}`,
      personId: request.personId,
      field: request.field,
      oldValue: request.currentValue,
      newValue: request.proposedValue,
      actor: request.submittedBy,
      createdAt: now,
      kind: entryKind(request.field),
      status: decision,
      validatedBy: responsible,
      decisionNote: decisionNote.trim(),
      source: request.source,
    }, ...state.audit],
  };
}

export function canPerformChangeAction(role: AppRole, action: "direct_edit" | "propose" | "decide" | "view_all_history", ownsRequest = false): boolean {
  if (action === "direct_edit" || action === "propose") return role === "agent" || role === "admin" || role === "person";
  if (action === "decide") return (role === "validator" || role === "admin") && !ownsRequest;
  return role === "admin";
}
