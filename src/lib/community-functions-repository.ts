import {
  getCensusPersonRepository,
  type CensusPerson,
} from "./census-person-repository.ts";
import { getSupabaseClient, PITIKORANA_DB_SCHEMA } from "./supabase.ts";

export const communityFunctionCodes = [
  "genealogy_referent",
  "technical_referent",
  "historian",
  "ambassador",
  "treasurer",
  "secretary",
  "validation_lead",
  "other",
] as const;

export type CommunityFunctionCode = typeof communityFunctionCodes[number];
export type CommunityScopeType = "global" | "razambe" | "taranaka" | "sampana";

export type CommunityFunction = {
  code: CommunityFunctionCode;
  labelFr: string;
  labelMg: string;
  active: boolean;
};

export type CommunityAssignment = {
  id: string;
  personId: string;
  profileId: string | null;
  personName: string;
  functionCode: CommunityFunctionCode;
  scopeType: CommunityScopeType;
  scopeNodeId: string | null;
  scopeName: string;
  startsAt: string;
  endsAt: string | null;
  active: boolean;
  notes: string;
  createdBy: string | null;
  createdAt: string;
  updatedAt: string;
};

export type TaranakaReferent = {
  assignmentId: string;
  personId: string;
  profileId: string | null;
  displayName: string;
  functionCode: "genealogy_referent" | "technical_referent";
  labelFr: string;
  labelMg: string;
  startsAt: string;
  endsAt: string | null;
  contactType: string;
  contactValue: string;
};

export type CommunityAssignmentFilters = {
  functionCode?: CommunityFunctionCode | "";
  scopeType?: CommunityScopeType | "";
  scopeNodeId?: string;
  personId?: string;
  active?: boolean | null;
};

export type SaveCommunityAssignmentInput = {
  personId: string;
  functionCode: CommunityFunctionCode;
  scopeType: CommunityScopeType;
  scopeNodeId: string | null;
  startsAt: string;
  endsAt: string | null;
  notes: string;
};

type FunctionRow = {
  code: CommunityFunctionCode;
  label_fr: string;
  label_mg: string;
  active: boolean;
};

type AssignmentRow = {
  id: string;
  person_id: string | null;
  profile_id: string | null;
  function_code: CommunityFunctionCode;
  scope_type: CommunityScopeType;
  scope_node_id: string | null;
  starts_at: string;
  ends_at: string | null;
  active: boolean;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
};

type PersonRow = {
  id: string;
  family_name: string;
  given_names: string | null;
};

type NodeRow = {
  id: string;
  canonical_name: string;
};

type ReferentRow = {
  assignment_id: string;
  person_id: string;
  profile_id: string | null;
  display_name: string;
  function_code: "genealogy_referent" | "technical_referent";
  label_fr: string;
  label_mg: string;
  starts_at: string;
  ends_at: string | null;
  contact_type: string | null;
  contact_value: string | null;
};

function repositoryError(operation: string, error: { message?: string } | null) {
  if (!error) return;
  console.error(`[PITIK'ORANA] Supabase community function ${operation} failed`, error.message ?? error);
  throw new Error(`community_function_${operation}_failed`);
}

function isoOrNull(value: string | null): string | null {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed.toISOString();
}

export class CommunityFunctionsRepository {
  private readonly client: ReturnType<typeof getSupabaseClient>;

  constructor(client: ReturnType<typeof getSupabaseClient>) {
    this.client = client;
  }

  async listCommunityFunctions(): Promise<CommunityFunction[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("community_function_codes")
      .select("code,label_fr,label_mg,active")
      .order("code", { ascending: true });
    repositoryError("list_codes", error);
    return ((data ?? []) as FunctionRow[]).map((row) => ({
      code: row.code,
      labelFr: row.label_fr,
      labelMg: row.label_mg,
      active: row.active,
    }));
  }

  async listCommunityAssignments(
    filters: CommunityAssignmentFilters = {},
  ): Promise<CommunityAssignment[]> {
    let query = this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("community_function_assignments")
      .select([
        "id",
        "person_id",
        "profile_id",
        "function_code",
        "scope_type",
        "scope_node_id",
        "starts_at",
        "ends_at",
        "active",
        "notes",
        "created_by",
        "created_at",
        "updated_at",
      ].join(","))
      .order("created_at", { ascending: false });
    if (filters.functionCode) query = query.eq("function_code", filters.functionCode);
    if (filters.scopeType) query = query.eq("scope_type", filters.scopeType);
    if (filters.scopeNodeId) query = query.eq("scope_node_id", filters.scopeNodeId);
    if (filters.personId) query = query.eq("person_id", filters.personId);
    if (typeof filters.active === "boolean") query = query.eq("active", filters.active);

    const { data, error } = await query;
    repositoryError("list_assignments", error);
    const rows = (data ?? []) as unknown as AssignmentRow[];
    const personIds = [...new Set(rows.map((row) => row.person_id).filter((id): id is string => Boolean(id)))];
    const nodeIds = [...new Set(rows.map((row) => row.scope_node_id).filter((id): id is string => Boolean(id)))];
    const [peopleResult, nodesResult] = await Promise.all([
      personIds.length
        ? this.client.schema(PITIKORANA_DB_SCHEMA).from("people")
          .select("id,family_name,given_names").in("id", personIds)
        : Promise.resolve({ data: [], error: null }),
      nodeIds.length
        ? this.client.schema(PITIKORANA_DB_SCHEMA).from("family_reference_nodes")
          .select("id,canonical_name").in("id", nodeIds)
        : Promise.resolve({ data: [], error: null }),
    ]);
    repositoryError("list_assignment_people", peopleResult.error);
    repositoryError("list_assignment_nodes", nodesResult.error);
    const personNames = new Map(
      ((peopleResult.data ?? []) as PersonRow[]).map((person) => [
        person.id,
        `${person.family_name} ${person.given_names ?? ""}`.trim(),
      ]),
    );
    const nodeNames = new Map(
      ((nodesResult.data ?? []) as NodeRow[]).map((node) => [node.id, node.canonical_name]),
    );
    return rows.map((row) => ({
      id: row.id,
      personId: row.person_id ?? "",
      profileId: row.profile_id,
      personName: personNames.get(row.person_id ?? "") ?? row.person_id ?? "",
      functionCode: row.function_code,
      scopeType: row.scope_type,
      scopeNodeId: row.scope_node_id,
      scopeName: row.scope_type === "global"
        ? "PITIK’ORANA"
        : nodeNames.get(row.scope_node_id ?? "") ?? "",
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      active: row.active,
      notes: row.notes ?? "",
      createdBy: row.created_by,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  async listTaranakaReferents(taranakaId: string): Promise<TaranakaReferent[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("list_taranaka_referents", { p_taranaka_id: taranakaId });
    repositoryError("list_taranaka_referents", error);
    return ((data ?? []) as ReferentRow[]).map((row) => ({
      assignmentId: row.assignment_id,
      personId: row.person_id,
      profileId: row.profile_id,
      displayName: row.display_name,
      functionCode: row.function_code,
      labelFr: row.label_fr,
      labelMg: row.label_mg,
      startsAt: row.starts_at,
      endsAt: row.ends_at,
      contactType: row.contact_type ?? "",
      contactValue: row.contact_value ?? "",
    }));
  }

  async searchAssignablePeople(query: string): Promise<CensusPerson[]> {
    const trimmed = query.trim();
    if (trimmed.length < 2) return [];
    return getCensusPersonRepository().searchPersons({
      familyName: trimmed,
      givenName: "",
      usageName: "",
      alternateName: "",
      limit: 12,
    });
  }

  async assignCommunityFunction(input: SaveCommunityAssignmentInput): Promise<string> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("assign_community_function", {
        p_person_id: input.personId,
        p_function_code: input.functionCode,
        p_scope_type: input.scopeType,
        p_scope_node_id: input.scopeType === "global" ? null : input.scopeNodeId,
        p_starts_at: isoOrNull(input.startsAt),
        p_ends_at: isoOrNull(input.endsAt),
        p_notes: input.notes.trim() || null,
      });
    repositoryError("assign", error);
    return String(data);
  }

  async updateCommunityFunctionAssignment(
    assignmentId: string,
    input: Omit<SaveCommunityAssignmentInput, "personId" | "functionCode">,
  ): Promise<void> {
    const { error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("update_community_function_assignment", {
        p_assignment_id: assignmentId,
        p_scope_type: input.scopeType,
        p_scope_node_id: input.scopeType === "global" ? null : input.scopeNodeId,
        p_starts_at: isoOrNull(input.startsAt),
        p_ends_at: isoOrNull(input.endsAt),
        p_notes: input.notes.trim() || null,
      });
    repositoryError("update", error);
  }

  async endCommunityFunctionAssignment(
    assignmentId: string,
    endsAt = new Date().toISOString(),
  ): Promise<void> {
    const { error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("end_community_function_assignment", {
        p_assignment_id: assignmentId,
        p_ends_at: new Date(endsAt).toISOString(),
      });
    repositoryError("end", error);
  }

  async getPersonCommunityFunctions(personId: string): Promise<CommunityAssignment[]> {
    return this.listCommunityAssignments({ personId });
  }
}

let singleton: CommunityFunctionsRepository | null = null;

export function getCommunityFunctionsRepository(): CommunityFunctionsRepository {
  if (!singleton) singleton = new CommunityFunctionsRepository(getSupabaseClient());
  return singleton;
}
