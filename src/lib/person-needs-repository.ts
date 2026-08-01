import { getSupabaseClient, PITIKORANA_DB_SCHEMA } from "./supabase.ts";

export const needCategoryCodes = [
  "employment",
  "service",
  "skill",
  "training_advice",
  "material",
  "administrative",
  "social_support",
  "family_support",
  "connection",
  "other",
] as const;

export type NeedCategoryCode = typeof needCategoryCodes[number];
export type PersonNeedStatus = "active" | "resolved" | "closed" | "cancelled";
export type PersonNeedVisibility =
  | "taranaka"
  | "validated_members"
  | "on_approved_request"
  | "verification_team";

export type NeedCategory = {
  code: NeedCategoryCode;
  labelFr: string;
  labelMg: string;
  active: boolean;
  displayOrder: number;
};

export type PersonNeedDraft = {
  id?: string;
  clientKey: string;
  category: NeedCategoryCode;
  title: string;
  description: string;
  status: PersonNeedStatus;
  visibility: PersonNeedVisibility;
  assistanceType: string;
  duration: string;
  contactPermission: boolean;
  sensitive: boolean;
  createdAt?: string;
  updatedAt?: string;
  closedAt?: string | null;
  closureNote?: string;
};

export type PersonNeed = PersonNeedDraft & {
  id: string;
  personId: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  closureNote: string;
};

export type PersonNeedSummary = PersonNeed & {
  personName: string;
  taranakaName: string;
};

export type PersonNeedFilters = {
  personId?: string;
  category?: NeedCategoryCode | "";
  status?: PersonNeedStatus | "";
  text?: string;
  limit?: number;
};

type NeedCategoryRow = {
  code: NeedCategoryCode;
  label_fr: string;
  label_mg: string;
  active: boolean;
  display_order: number;
};

type PersonNeedRow = {
  id: string;
  person_id: string;
  client_key: string;
  category: NeedCategoryCode;
  title: string;
  description: string;
  status: PersonNeedStatus;
  visibility: PersonNeedVisibility;
  assistance_type: string | null;
  duration: string | null;
  contact_permission: boolean;
  sensitive: boolean;
  created_at: string;
  updated_at: string;
  closed_at: string | null;
  closure_note: string | null;
};

type SavedNeedRow = {
  id: string;
  clientKey: string;
  category: NeedCategoryCode;
  title: string;
  description: string;
  status: PersonNeedStatus;
  visibility: PersonNeedVisibility;
  assistanceType: string;
  duration: string;
  contactPermission: boolean;
  sensitive: boolean;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  closureNote: string;
};

type NeedPersonRow = {
  id: string;
  family_name: string;
  given_names: string | null;
  taranaka_id: string | null;
};

type NeedNodeRow = {
  id: string;
  canonical_name: string;
};

function repositoryError(operation: string, error: { message?: string } | null) {
  if (!error) return;
  console.error(`[PITIK'ORANA] Supabase person needs ${operation} failed`, error.message ?? error);
  throw new Error(`person_needs_${operation}_failed`);
}

function mapRow(row: PersonNeedRow): PersonNeed {
  return {
    id: row.id,
    personId: row.person_id,
    clientKey: row.client_key,
    category: row.category,
    title: row.title,
    description: row.description,
    status: row.status,
    visibility: row.visibility,
    assistanceType: row.assistance_type ?? "",
    duration: row.duration ?? "",
    contactPermission: row.contact_permission,
    sensitive: row.sensitive,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    closedAt: row.closed_at,
    closureNote: row.closure_note ?? "",
  };
}

export function createPersonNeedDraft(
  overrides: Partial<PersonNeedDraft> = {},
): PersonNeedDraft {
  const generatedKey = typeof globalThis.crypto?.randomUUID === "function"
    ? globalThis.crypto.randomUUID()
    : `need-${Date.now()}-${Math.random().toString(16).slice(2)}`;
  return {
    clientKey: generatedKey,
    category: "other",
    title: "",
    description: "",
    status: "active",
    visibility: "verification_team",
    assistanceType: "",
    duration: "",
    contactPermission: false,
    sensitive: false,
    ...overrides,
  };
}

export function parsePersonNeeds(value: string | undefined): PersonNeedDraft[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((candidate) => {
      if (!candidate || typeof candidate !== "object") return [];
      const need = candidate as Partial<PersonNeedDraft>;
      if (!needCategoryCodes.includes(need.category as NeedCategoryCode)) return [];
      if (!need.clientKey || typeof need.clientKey !== "string") return [];
      return [{
        id: typeof need.id === "string" ? need.id : undefined,
        clientKey: need.clientKey,
        category: need.category as NeedCategoryCode,
        title: typeof need.title === "string" ? need.title : "",
        description: typeof need.description === "string" ? need.description : "",
        status: ["active", "resolved", "closed", "cancelled"].includes(need.status ?? "")
          ? need.status as PersonNeedStatus
          : "active",
        visibility: ["taranaka", "validated_members", "on_approved_request", "verification_team"]
          .includes(need.visibility ?? "")
          ? need.visibility as PersonNeedVisibility
          : "verification_team",
        assistanceType: typeof need.assistanceType === "string" ? need.assistanceType : "",
        duration: typeof need.duration === "string" ? need.duration : "",
        contactPermission: need.contactPermission === true,
        sensitive: need.sensitive === true,
        createdAt: typeof need.createdAt === "string" ? need.createdAt : undefined,
        updatedAt: typeof need.updatedAt === "string" ? need.updatedAt : undefined,
        closedAt: typeof need.closedAt === "string" ? need.closedAt : null,
        closureNote: typeof need.closureNote === "string" ? need.closureNote : "",
      }];
    });
  } catch {
    return [];
  }
}

export function serializePersonNeeds(needs: readonly PersonNeedDraft[]): string {
  return JSON.stringify(needs);
}

export function legacyNeedToDraft(values: Record<string, string>): PersonNeedDraft[] {
  if (!values.needNature?.trim() && values.hasNeeds !== "yes") return [];
  const legacyCategory: NeedCategoryCode =
    values.needDomain === "employment"
      ? "employment"
      : values.needDomain === "training"
        ? "training_advice"
        : values.needDomain === "health"
          ? "social_support"
          : "other";
  return [createPersonNeedDraft({
    clientKey: "legacy-primary-need",
    category: legacyCategory,
    title: values.needNature?.trim().slice(0, 160) || "Besoin à préciser",
    description: values.needNature?.trim() || "À préciser",
    visibility: ["taranaka", "validated_members", "on_approved_request", "verification_team"]
      .includes(values.needVisibility)
      ? values.needVisibility as PersonNeedVisibility
      : "verification_team",
    assistanceType: values.needType ?? "",
    duration: values.needDuration ?? "",
    contactPermission: values.needContactConsent === "yes",
  })];
}

export class PersonNeedsRepository {
  private readonly client: ReturnType<typeof getSupabaseClient>;

  constructor(client: ReturnType<typeof getSupabaseClient>) {
    this.client = client;
  }

  async listNeedCategories(): Promise<NeedCategory[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("need_category_codes")
      .select("code,label_fr,label_mg,active,display_order")
      .order("display_order", { ascending: true });
    repositoryError("list_categories", error);
    return ((data ?? []) as NeedCategoryRow[]).map((row) => ({
      code: row.code,
      labelFr: row.label_fr,
      labelMg: row.label_mg,
      active: row.active,
      displayOrder: row.display_order,
    }));
  }

  async listPersonNeeds(personId: string): Promise<PersonNeed[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("person_needs")
      .select([
        "id", "person_id", "client_key", "category", "title", "description",
        "status", "visibility", "assistance_type", "duration", "contact_permission",
        "sensitive", "created_at", "updated_at", "closed_at", "closure_note",
      ].join(","))
      .eq("person_id", personId)
      .order("created_at", { ascending: false });
    repositoryError("list_person", error);
    return ((data ?? []) as unknown as PersonNeedRow[]).map(mapRow);
  }

  async savePersonNeeds(
    personId: string,
    needs: readonly PersonNeedDraft[],
  ): Promise<PersonNeedDraft[]> {
    const activeNeeds = needs.filter((need) => need.status === "active");
    const invalid = activeNeeds.find((need) =>
      !need.clientKey.trim()
      || !need.title.trim()
      || !need.description.trim()
      || !needCategoryCodes.includes(need.category));
    if (invalid) throw new Error("person_needs_invalid_draft");

    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("save_person_needs", {
        p_person_id: personId,
        p_needs: activeNeeds,
      });
    repositoryError("save", error);
    return ((data ?? []) as SavedNeedRow[]).map((row) => ({ ...row }));
  }

  async createPersonNeed(personId: string, need: PersonNeedDraft): Promise<PersonNeedDraft> {
    const [saved] = await this.savePersonNeeds(personId, [need]);
    if (!saved) throw new Error("person_needs_create_empty_result");
    return saved;
  }

  async updatePersonNeed(personId: string, need: PersonNeedDraft): Promise<PersonNeedDraft> {
    return this.createPersonNeed(personId, need);
  }

  async closePersonNeed(
    needId: string,
    status: Exclude<PersonNeedStatus, "active">,
    note = "",
  ): Promise<void> {
    const { error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("close_person_need", {
        p_need_id: needId,
        p_status: status,
        p_note: note || null,
      });
    repositoryError("close", error);
  }

  async reopenPersonNeed(needId: string): Promise<void> {
    const { error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("reopen_person_need", { p_need_id: needId });
    repositoryError("reopen", error);
  }

  async listActiveNeeds(filters: PersonNeedFilters = {}): Promise<PersonNeed[]> {
    let query = this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("person_needs")
      .select([
        "id", "person_id", "client_key", "category", "title", "description",
        "status", "visibility", "assistance_type", "duration", "contact_permission",
        "sensitive", "created_at", "updated_at", "closed_at", "closure_note",
      ].join(","))
      .eq("status", filters.status || "active")
      .order("updated_at", { ascending: false })
      .limit(filters.limit ?? 100);
    if (filters.personId) query = query.eq("person_id", filters.personId);
    if (filters.category) query = query.eq("category", filters.category);
    if (filters.text?.trim()) {
      const text = filters.text.trim().replaceAll(",", " ");
      query = query.or(`title.ilike.%${text}%,description.ilike.%${text}%`);
    }
    const { data, error } = await query;
    repositoryError("list_active", error);
    return ((data ?? []) as unknown as PersonNeedRow[]).map(mapRow);
  }

  async listNeedSummaries(filters: PersonNeedFilters = {}): Promise<PersonNeedSummary[]> {
    const needs = await this.listActiveNeeds(filters);
    const personIds = [...new Set(needs.map((need) => need.personId))];
    if (personIds.length === 0) return [];
    const peopleResult = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("people")
      .select("id,family_name,given_names,taranaka_id")
      .in("id", personIds);
    repositoryError("list_summary_people", peopleResult.error);
    const people = (peopleResult.data ?? []) as unknown as NeedPersonRow[];
    const taranakaIds = [...new Set(people.map((person) => person.taranaka_id)
      .filter((id): id is string => Boolean(id)))];
    const nodeResult = taranakaIds.length
      ? await this.client.schema(PITIKORANA_DB_SCHEMA)
        .from("family_reference_nodes")
        .select("id,canonical_name")
        .in("id", taranakaIds)
      : { data: [], error: null };
    repositoryError("list_summary_nodes", nodeResult.error);
    const peopleById = new Map(people.map((person) => [person.id, person]));
    const nodesById = new Map(((nodeResult.data ?? []) as NeedNodeRow[])
      .map((node) => [node.id, node.canonical_name]));
    return needs.map((need) => {
      const person = peopleById.get(need.personId);
      return {
        ...need,
        personName: person
          ? `${person.family_name} ${person.given_names ?? ""}`.trim()
          : need.personId,
        taranakaName: nodesById.get(person?.taranaka_id ?? "") ?? "",
      };
    });
  }
}

let repository: PersonNeedsRepository | null = null;

export function getPersonNeedsRepository(): PersonNeedsRepository {
  if (!repository) repository = new PersonNeedsRepository(getSupabaseClient());
  return repository;
}
