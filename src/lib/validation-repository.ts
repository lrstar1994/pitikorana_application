import { getSupabaseClient, PITIKORANA_DB_SCHEMA } from "./supabase.ts";
import { normalizeStoredDateToIso } from "./date-input.ts";

export type ValidationStatus =
  | "pending"
  | "approved"
  | "rejected"
  | "needs_information"
  | "conflict"
  | "cancelled";

export type ValidationDecisionInput =
  | "approved"
  | "rejected"
  | "needs_information"
  | "conflict";

export type ValidationTargetType =
  | "person"
  | "provisional_person"
  | "family_reference_node"
  | "person_family_node"
  | "relationship";

export type ValidationRequestRecord = {
  id: string;
  personId: string | null;
  relationshipId: string | null;
  requestType: string;
  targetType: ValidationTargetType;
  targetId: string | null;
  status: ValidationStatus;
  requestedBy: string | null;
  assignedTo: string | null;
  currentValue: Record<string, unknown>;
  proposedValue: Record<string, unknown>;
  sourceId: string | null;
  informantPersonId: string | null;
  priority: number;
  decisionNote: string;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
  personName: string;
  razambeId: string | null;
  taranakaId: string | null;
  sampanaId: string | null;
};

export type ChangeRequestItemRecord = {
  id: string;
  itemType: "field" | "relationship" | "family_reference" | "duplicate";
  fieldName: string;
  relationshipId: string | null;
  currentPersonId: string | null;
  proposedPersonId: string | null;
  currentReferenceNodeId: string | null;
  proposedReferenceNodeId: string | null;
  currentValue: unknown;
  proposedValue: unknown;
};

export type ChangeRequestRecord = {
  id: string;
  personId: string;
  targetType: "person" | "relationship" | "family_reference_node" | "person_family_node";
  targetId: string | null;
  reason: string;
  source: string;
  submittedBy: string;
  assignedTo: string | null;
  status: "pending" | "validated" | "rejected" | "clarification_required" | "conflict";
  decisionNote: string;
  createdAt: string;
  updatedAt: string;
  personName: string;
  items: ChangeRequestItemRecord[];
};

export type AuditLogRecord = {
  id: string;
  actorId: string | null;
  entityType: string;
  entityId: string | null;
  action: string;
  oldValues: unknown;
  newValues: unknown;
  createdAt: string;
};

export type ValidationDecisionRecord = {
  id: string;
  validationRequestId: string | null;
  changeRequestId: string | null;
  decision: "validated" | "rejected" | "clarification_required" | "conflict";
  note: string;
  decidedBy: string;
  decidedAt: string;
  oldValues: unknown;
  newValues: unknown;
};

export type ValidationFilters = {
  status?: ValidationStatus | "";
  requestType?: string;
  personQuery?: string;
  requesterId?: string;
  from?: string;
  to?: string;
  razambeId?: string;
  taranakaId?: string;
  sampanaId?: string;
};

export type ValidationQueueStats = {
  pending: number;
  conflict: number;
  needsInformation: number;
  recentlyApproved: number;
};

export type PersonRecordValidationState = {
  id: string;
  status: ValidationStatus;
  createdAt: string;
  updatedAt: string;
  resolvedAt: string | null;
};

export type SubmitValidationInput = {
  personId?: string | null;
  relationshipId?: string | null;
  requestType: string;
  targetType: ValidationTargetType;
  targetId?: string | null;
  currentValue?: Record<string, unknown>;
  proposedValue?: Record<string, unknown>;
  sourceId?: string | null;
  informantPersonId?: string | null;
  priority?: number;
  assignedTo?: string | null;
};

export type SubmitChangeItemInput = {
  itemType: ChangeRequestItemRecord["itemType"];
  fieldName?: string;
  relationshipId?: string | null;
  currentPersonId?: string | null;
  proposedPersonId?: string | null;
  currentReferenceNodeId?: string | null;
  proposedReferenceNodeId?: string | null;
  currentValue?: unknown;
  proposedValue?: unknown;
};

export type SubmitChangeInput = {
  personId: string;
  reason: string;
  source?: string;
  assignedTo?: string | null;
  confirmingPersonId?: string | null;
  additionalNote?: string;
  targetType?: ChangeRequestRecord["targetType"];
  targetId?: string | null;
  items: SubmitChangeItemInput[];
};

type PersonRelation = {
  family_name?: string;
  given_names?: string | null;
  razambe_id?: string | null;
  taranaka_id?: string | null;
  sampana_id?: string | null;
};

type ValidationRow = {
  id: string;
  person_id: string | null;
  relationship_id: string | null;
  request_type: string;
  target_type: ValidationTargetType | null;
  target_id: string | null;
  status: ValidationStatus;
  requested_by: string | null;
  assigned_to: string | null;
  current_value: Record<string, unknown> | null;
  proposed_value: Record<string, unknown> | null;
  source_id: string | null;
  informant_person_id: string | null;
  priority: number;
  decision_note: string | null;
  created_at: string;
  updated_at: string;
  resolved_at: string | null;
  person?: PersonRelation | PersonRelation[] | null;
};

type ChangeItemRow = {
  id: string;
  item_type: ChangeRequestItemRecord["itemType"];
  field_name: string | null;
  relationship_id: string | null;
  current_person_id: string | null;
  proposed_person_id: string | null;
  current_reference_node_id: string | null;
  proposed_reference_node_id: string | null;
  current_value: unknown;
  proposed_value: unknown;
};

type ChangeRow = {
  id: string;
  person_id: string;
  target_type: ChangeRequestRecord["targetType"];
  target_id: string | null;
  reason: string;
  source: string | null;
  submitted_by: string;
  assigned_to: string | null;
  status: ChangeRequestRecord["status"];
  decision_note: string | null;
  created_at: string;
  updated_at: string;
  person?: PersonRelation | PersonRelation[] | null;
  items?: ChangeItemRow[] | null;
};

type AuditRow = {
  id: number | string;
  actor_id: string | null;
  entity_type: string;
  entity_id: string | null;
  action: string;
  old_values: unknown;
  new_values: unknown;
  created_at: string;
};

type DecisionRow = {
  id: string;
  validation_request_id: string | null;
  change_request_id: string | null;
  decision: ValidationDecisionRecord["decision"];
  note: string | null;
  decided_by: string;
  decided_at: string;
  old_values: unknown;
  new_values: unknown;
};

function oneRelation(value: PersonRelation | PersonRelation[] | null | undefined): PersonRelation | null {
  return Array.isArray(value) ? value[0] ?? null : value ?? null;
}

function personName(value: ValidationRow["person"] | ChangeRow["person"]): string {
  const person = oneRelation(value);
  return [person?.family_name, person?.given_names].filter(Boolean).join(" ");
}

function throwValidationError(operation: string, error: { message?: string } | null) {
  if (!error) return;
  console.error(`[PITIK'ORANA] Supabase validation ${operation} failed`, error.message ?? error);
  throw new Error(`validation_${operation}_failed`);
}

export function mapValidationRequest(row: ValidationRow): ValidationRequestRecord {
  const person = oneRelation(row.person);
  return {
    id: row.id,
    personId: row.person_id,
    relationshipId: row.relationship_id,
    requestType: row.request_type,
    targetType: row.target_type ?? "person",
    targetId: row.target_id,
    status: row.status,
    requestedBy: row.requested_by,
    assignedTo: row.assigned_to,
    currentValue: row.current_value ?? {},
    proposedValue: row.proposed_value ?? {},
    sourceId: row.source_id,
    informantPersonId: row.informant_person_id,
    priority: row.priority,
    decisionNote: row.decision_note ?? "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    resolvedAt: row.resolved_at,
    personName: personName(row.person),
    razambeId: person?.razambe_id ?? null,
    taranakaId: person?.taranaka_id ?? null,
    sampanaId: person?.sampana_id ?? null,
  };
}

function mapChangeItem(row: ChangeItemRow): ChangeRequestItemRecord {
  return {
    id: row.id,
    itemType: row.item_type,
    fieldName: row.field_name ?? "",
    relationshipId: row.relationship_id,
    currentPersonId: row.current_person_id,
    proposedPersonId: row.proposed_person_id,
    currentReferenceNodeId: row.current_reference_node_id,
    proposedReferenceNodeId: row.proposed_reference_node_id,
    currentValue: row.current_value,
    proposedValue: row.proposed_value,
  };
}

export function mapChangeRequest(row: ChangeRow): ChangeRequestRecord {
  return {
    id: row.id,
    personId: row.person_id,
    targetType: row.target_type,
    targetId: row.target_id,
    reason: row.reason,
    source: row.source ?? "",
    submittedBy: row.submitted_by,
    assignedTo: row.assigned_to,
    status: row.status,
    decisionNote: row.decision_note ?? "",
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    personName: personName(row.person),
    items: (row.items ?? []).map(mapChangeItem),
  };
}

export class ValidationRepository {
  private readonly client: ReturnType<typeof getSupabaseClient>;

  constructor(client: ReturnType<typeof getSupabaseClient>) {
    this.client = client;
  }

  async listValidationRequests(filters: ValidationFilters = {}): Promise<ValidationRequestRecord[]> {
    let query = this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("validation_requests")
      .select([
        "id", "person_id", "relationship_id", "request_type", "target_type", "target_id",
        "status", "requested_by", "assigned_to", "current_value", "proposed_value",
        "source_id", "informant_person_id", "priority", "decision_note", "created_at",
        "updated_at", "resolved_at",
        "person:people!validation_requests_person_id_fkey(family_name,given_names,razambe_id,taranaka_id,sampana_id)",
      ].join(","))
      .order("priority", { ascending: false })
      .order("created_at", { ascending: true });

    if (filters.status) query = query.eq("status", filters.status);
    if (filters.requestType) query = query.eq("request_type", filters.requestType);
    if (filters.requesterId) query = query.eq("requested_by", filters.requesterId);
    const from = normalizeStoredDateToIso(filters.from);
    const to = normalizeStoredDateToIso(filters.to);
    if (from) query = query.gte("created_at", from);
    if (to) query = query.lte("created_at", `${to}T23:59:59.999Z`);

    const { data, error } = await query;
    throwValidationError("list_requests", error);
    return ((data ?? []) as unknown as ValidationRow[])
      .map(mapValidationRequest)
      .filter((request) =>
        (!filters.personQuery || request.personName.toLocaleLowerCase().includes(filters.personQuery.toLocaleLowerCase()))
        && (!filters.razambeId || request.razambeId === filters.razambeId)
        && (!filters.taranakaId || request.taranakaId === filters.taranakaId)
        && (!filters.sampanaId || request.sampanaId === filters.sampanaId)
      );
  }

  async getPersonRecordValidation(personId: string): Promise<PersonRecordValidationState | null> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("validation_requests")
      .select("id,status,created_at,updated_at,resolved_at")
      .eq("person_id", personId)
      .eq("request_type", "person_record")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    throwValidationError("person_record_state", error);
    if (!data) return null;
    const row = data as {
      id: string;
      status: ValidationStatus;
      created_at: string;
      updated_at: string;
      resolved_at: string | null;
    };
    return {
      id: row.id,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      resolvedAt: row.resolved_at,
    };
  }

  async listChangeRequests(): Promise<ChangeRequestRecord[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("change_requests")
      .select([
        "id", "person_id", "target_type", "target_id", "reason", "source", "submitted_by",
        "assigned_to", "status", "decision_note", "created_at", "updated_at",
        "person:people!change_requests_person_id_fkey(family_name,given_names)",
        "items:change_request_items(id,item_type,field_name,relationship_id,current_person_id,proposed_person_id,current_reference_node_id,proposed_reference_node_id,current_value,proposed_value)",
      ].join(","))
      .order("created_at", { ascending: true });
    throwValidationError("list_changes", error);
    return ((data ?? []) as unknown as ChangeRow[]).map(mapChangeRequest);
  }

  async listValidationHistory(): Promise<ValidationDecisionRecord[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("validation_decisions")
      .select("id,validation_request_id,change_request_id,decision,note,decided_by,decided_at,old_values,new_values")
      .order("decided_at", { ascending: false });
    throwValidationError("list_history", error);
    return ((data ?? []) as unknown as DecisionRow[]).map((row) => ({
      id: row.id,
      validationRequestId: row.validation_request_id,
      changeRequestId: row.change_request_id,
      decision: row.decision,
      note: row.note ?? "",
      decidedBy: row.decided_by,
      decidedAt: row.decided_at,
      oldValues: row.old_values,
      newValues: row.new_values,
    }));
  }

  async listPersonAudit(personId: string): Promise<AuditLogRecord[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("audit_logs")
      .select("id,actor_id,entity_type,entity_id,action,old_values,new_values,created_at")
      .eq("entity_id", personId)
      .order("created_at", { ascending: false });
    throwValidationError("person_audit", error);
    return ((data ?? []) as unknown as AuditRow[]).map((row) => ({
      id: String(row.id),
      actorId: row.actor_id,
      entityType: row.entity_type,
      entityId: row.entity_id,
      action: row.action,
      oldValues: row.old_values,
      newValues: row.new_values,
      createdAt: row.created_at,
    }));
  }

  async getQueueStats(): Promise<ValidationQueueStats> {
    const requests = await this.listValidationRequests();
    const recentBoundary = Date.now() - (7 * 24 * 60 * 60 * 1000);
    return {
      pending: requests.filter((item) => item.status === "pending").length,
      conflict: requests.filter((item) => item.status === "conflict").length,
      needsInformation: requests.filter((item) => item.status === "needs_information").length,
      recentlyApproved: requests.filter((item) =>
        item.status === "approved" && new Date(item.updatedAt).getTime() >= recentBoundary
      ).length,
    };
  }

  async submitValidation(input: SubmitValidationInput): Promise<string> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("submit_validation_request", {
        p_payload: {
          person_id: input.personId ?? null,
          relationship_id: input.relationshipId ?? null,
          request_type: input.requestType,
          target_type: input.targetType,
          target_id: input.targetId ?? null,
          current_value: input.currentValue ?? {},
          proposed_value: input.proposedValue ?? {},
          source_id: input.sourceId ?? null,
          informant_person_id: input.informantPersonId ?? null,
          priority: input.priority ?? 0,
          assigned_to: input.assignedTo ?? null,
        },
      });
    throwValidationError("submit_request", error);
    return String(data);
  }

  async decideValidation(id: string, decision: ValidationDecisionInput, note: string): Promise<void> {
    const { error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("decide_validation_request", {
        p_request_id: id,
        p_decision: decision,
        p_note: note || null,
      });
    throwValidationError("decide_request", error);
  }

  async resubmitValidation(
    id: string,
    currentValue: Record<string, unknown>,
    proposedValue: Record<string, unknown>,
    response: string,
  ): Promise<void> {
    const { error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("resubmit_validation_request", {
        p_request_id: id,
        p_current_value: currentValue,
        p_proposed_value: proposedValue,
        p_decision_response: response,
      });
    throwValidationError("resubmit_request", error);
  }

  async submitChange(input: SubmitChangeInput): Promise<string> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("submit_change_request", {
        p_payload: {
          person_id: input.personId,
          reason: input.reason,
          source: input.source ?? null,
          assigned_to: input.assignedTo ?? null,
          confirming_person_id: input.confirmingPersonId ?? null,
          additional_note: input.additionalNote ?? null,
          target_type: input.targetType ?? "person",
          target_id: input.targetId ?? null,
          items: input.items.map((item) => ({
            item_type: item.itemType,
            field_name: item.fieldName ?? null,
            relationship_id: item.relationshipId ?? null,
            current_person_id: item.currentPersonId ?? null,
            proposed_person_id: item.proposedPersonId ?? null,
            current_reference_node_id: item.currentReferenceNodeId ?? null,
            proposed_reference_node_id: item.proposedReferenceNodeId ?? null,
            current_value: item.currentValue ?? null,
            proposed_value: item.proposedValue ?? null,
          })),
        },
      });
    throwValidationError("submit_change", error);
    return String(data);
  }

  async decideChange(id: string, decision: ValidationDecisionInput, note: string): Promise<void> {
    const { error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("decide_change_request", {
        p_request_id: id,
        p_decision: decision,
        p_note: note || null,
      });
    throwValidationError("decide_change", error);
  }
}

let singleton: ValidationRepository | null = null;

export function getValidationRepository(): ValidationRepository {
  if (!singleton) singleton = new ValidationRepository(getSupabaseClient());
  return singleton;
}
