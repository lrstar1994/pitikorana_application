import { getSupabaseClient, PITIKORANA_DB_SCHEMA } from "./supabase.ts";

export type CensusRecordStatus = "draft" | "submitted" | "validated";

export type CensusPersonDraft = {
  id?: string;
  familyName: string;
  givenName: string;
  usageName: string;
  alternateNames: string[];
  sex: "" | "male" | "female";
  lifeStatus: "" | "living" | "deceased" | "unknown";
  deathDate: string | null;
  deathYear: number | null;
  birthDate: string | null;
  birthYear: number | null;
  birthPlace: string;
  currentAddress: string;
  currentCity: string;
  currentRegion: string;
  currentCountry: string;
  razambeId: string | null;
  taranakaId: string | null;
  sampanaId: string | null;
  razambeIdentificationStatus: "" | "known" | "to_identify";
  taranakaIdentificationStatus: "" | "known" | "to_identify";
  paternalGrandfather: string;
  paternalGrandmother: string;
  maternalGrandfather: string;
  maternalGrandmother: string;
  originVillage: string;
  confirmingPerson: string;
  ancestryPreferredContact?: string;
  ancestryPhone?: string;
  ancestryWhatsapp?: string;
  ancestryEmail?: string;
  activityIds: string[];
  activityDomainIds: string[];
  skillIds: string[];
  shareableSkillIds: string[];
  interestIds: string[];
  status: CensusRecordStatus;
};

export type CensusPerson = CensusPersonDraft & {
  id: string;
  createdAt: string;
  updatedAt: string;
  createdBy: string | null;
  updatedBy: string | null;
  razambeName: string;
  taranakaName: string;
  sampanaName: string;
};

export type CensusReference = {
  id: string;
  parentId: string | null;
  type: "Razambe" | "Taranaka" | "Sampana";
  name: string;
  aliases: string[];
  status: "Voamarina" | "Mbola hohamarinina";
};

export type PeopleSearchInput = {
  query?: string;
  familyName?: string;
  givenName?: string;
  usageName?: string;
  alternateName?: string;
  birthYear?: number | null;
  razambeId?: string | null;
  taranakaId?: string | null;
  sampanaId?: string | null;
  limit?: number;
};

export type PeopleStats = {
  total: number;
  draft: number;
  submitted: number;
  validated: number;
};

type PersonRow = {
  id: string;
  family_name: string;
  given_names: string | null;
  usage_name: string | null;
  alternate_names: string[] | null;
  sex: string | null;
  life_status: string | null;
  death_date: string | null;
  death_year: number | null;
  birth_date: string | null;
  birth_year: number | null;
  birth_place: string | null;
  current_address: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  razambe_id: string | null;
  taranaka_id: string | null;
  sampana_id: string | null;
  razambe_identification_status: string | null;
  taranaka_identification_status: string | null;
  ancestry_evidence: Record<string, unknown> | null;
  activity_ids: string[] | null;
  activity_domain_ids: string[] | null;
  skill_ids: string[] | null;
  shareable_skill_ids: string[] | null;
  interest_ids: string[] | null;
  census_status: CensusRecordStatus;
  created_at: string;
  updated_at: string;
  created_by: string | null;
  updated_by: string | null;
  razambe?: { canonical_name?: string } | Array<{ canonical_name?: string }> | null;
  taranaka?: { canonical_name?: string } | Array<{ canonical_name?: string }> | null;
  sampana?: { canonical_name?: string } | Array<{ canonical_name?: string }> | null;
};

type ReferenceRow = {
  id: string;
  parent_id: string | null;
  node_type: "razambe" | "taranaka" | "sampana";
  canonical_name: string;
  alternate_names: string[] | null;
  status: "verified" | "pending" | "rejected" | "incomplete";
};

const PERSON_SELECT = [
  "id",
  "family_name",
  "given_names",
  "usage_name",
  "alternate_names",
  "sex",
  "life_status",
  "death_date",
  "death_year",
  "birth_date",
  "birth_year",
  "birth_place",
  "current_address",
  "city",
  "region",
  "country",
  "razambe_id",
  "taranaka_id",
  "sampana_id",
  "razambe_identification_status",
  "taranaka_identification_status",
  "ancestry_evidence",
  "activity_ids",
  "activity_domain_ids",
  "skill_ids",
  "shareable_skill_ids",
  "interest_ids",
  "census_status",
  "created_at",
  "updated_at",
  "created_by",
  "updated_by",
  "razambe:family_reference_nodes!people_razambe_id_fkey(canonical_name)",
  "taranaka:family_reference_nodes!people_taranaka_id_fkey(canonical_name)",
  "sampana:family_reference_nodes!people_sampana_id_fkey(canonical_name)",
].join(",");

function relationName(value: PersonRow["razambe"]): string {
  const relation = Array.isArray(value) ? value[0] : value;
  return relation?.canonical_name ?? "";
}

function asStringArray(value: unknown): string[] {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function mapPerson(row: PersonRow): CensusPerson {
  return {
    id: row.id,
    familyName: row.family_name,
    givenName: row.given_names ?? "",
    usageName: row.usage_name ?? "",
    alternateNames: asStringArray(row.alternate_names),
    sex: row.sex === "male" || row.sex === "female" ? row.sex : "",
    lifeStatus: row.life_status === "living" || row.life_status === "deceased" ? row.life_status : "unknown",
    deathDate: row.life_status === "deceased" ? row.death_date : null,
    deathYear: row.life_status === "deceased" ? row.death_year : null,
    birthDate: row.birth_date,
    birthYear: row.birth_year,
    birthPlace: row.birth_place ?? "",
    currentAddress: row.current_address ?? "",
    currentCity: row.city ?? "",
    currentRegion: row.region ?? "",
    currentCountry: row.country ?? "",
    razambeId: row.razambe_id,
    taranakaId: row.taranaka_id,
    sampanaId: row.sampana_id,
    razambeIdentificationStatus: row.razambe_identification_status === "known" || (!row.razambe_identification_status && row.razambe_id) ? "known" : "to_identify",
    taranakaIdentificationStatus: row.taranaka_identification_status === "known" || (!row.taranaka_identification_status && row.taranaka_id) ? "known" : "to_identify",
    paternalGrandfather: String(row.ancestry_evidence?.paternalGrandfather ?? ""),
    paternalGrandmother: String(row.ancestry_evidence?.paternalGrandmother ?? ""),
    maternalGrandfather: String(row.ancestry_evidence?.maternalGrandfather ?? ""),
    maternalGrandmother: String(row.ancestry_evidence?.maternalGrandmother ?? ""),
    originVillage: String(row.ancestry_evidence?.originVillage ?? ""),
    confirmingPerson: String(row.ancestry_evidence?.confirmingPerson ?? ""),
    ancestryPreferredContact: String(row.ancestry_evidence?.preferredContact ?? ""),
    ancestryPhone: String(row.ancestry_evidence?.phone ?? ""),
    ancestryWhatsapp: String(row.ancestry_evidence?.whatsapp ?? ""),
    ancestryEmail: String(row.ancestry_evidence?.email ?? ""),
    activityIds: asStringArray(row.activity_ids),
    activityDomainIds: asStringArray(row.activity_domain_ids),
    skillIds: asStringArray(row.skill_ids),
    shareableSkillIds: asStringArray(row.shareable_skill_ids),
    interestIds: asStringArray(row.interest_ids),
    status: row.census_status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    createdBy: row.created_by,
    updatedBy: row.updated_by,
    razambeName: relationName(row.razambe),
    taranakaName: relationName(row.taranaka),
    sampanaName: relationName(row.sampana),
  };
}

export function censusPersonDraftToRow(draft: CensusPersonDraft) {
  const skillIds = [...new Set(draft.skillIds)];
  return {
    family_name: draft.familyName.trim(),
    given_names: draft.givenName.trim() || null,
    usage_name: draft.usageName.trim() || null,
    alternate_names: [...new Set(draft.alternateNames.map((name) => name.trim()).filter(Boolean))],
    sex: draft.sex || null,
    life_status: draft.lifeStatus || "unknown",
    death_date: draft.lifeStatus === "deceased" ? draft.deathDate : null,
    death_year: draft.lifeStatus === "deceased" && !draft.deathDate ? draft.deathYear : null,
    birth_date: draft.birthDate,
    birth_year: draft.birthYear,
    birth_place: draft.birthPlace.trim() || null,
    current_address: draft.currentAddress.trim() || null,
    city: draft.currentCity || null,
    region: draft.currentRegion || null,
    country: draft.currentCountry || null,
    razambe_id: draft.razambeIdentificationStatus === "known" ? draft.razambeId : null,
    taranaka_id: draft.taranakaIdentificationStatus === "known" ? draft.taranakaId : null,
    sampana_id: draft.taranakaIdentificationStatus === "known" ? draft.sampanaId : null,
    razambe_identification_status: draft.razambeIdentificationStatus || null,
    taranaka_identification_status: draft.taranakaIdentificationStatus || null,
    ancestry_evidence: {
      paternalGrandfather: (draft.paternalGrandfather ?? "").trim(),
      paternalGrandmother: (draft.paternalGrandmother ?? "").trim(),
      maternalGrandfather: (draft.maternalGrandfather ?? "").trim(),
      maternalGrandmother: (draft.maternalGrandmother ?? "").trim(),
      originVillage: (draft.originVillage ?? "").trim(),
      confirmingPerson: (draft.confirmingPerson ?? "").trim(),
      preferredContact: (draft.ancestryPreferredContact ?? "").trim(),
      phone: (draft.ancestryPhone ?? "").trim(),
      whatsapp: (draft.ancestryWhatsapp ?? "").trim(),
      email: (draft.ancestryEmail ?? "").trim(),
    },
    activity_ids: [...new Set(draft.activityIds)],
    activity_domain_ids: [...new Set(draft.activityDomainIds)],
    skill_ids: skillIds,
    shareable_skill_ids: [...new Set(draft.shareableSkillIds)].filter((id) => skillIds.includes(id)),
    interest_ids: [...new Set(draft.interestIds)],
    census_status: draft.status,
  };
}

function throwDataError(operation: string, error: { message?: string } | null) {
  if (error) {
    console.error(`[PITIK'ORANA] Supabase ${operation} failed`, error.message ?? error);
    throw new Error(`census_${operation}_failed`);
  }
}

export class CensusPersonRepository {
  private readonly client: ReturnType<typeof getSupabaseClient>;

  constructor(client: ReturnType<typeof getSupabaseClient>) {
    this.client = client;
  }

  async createPerson(draft: CensusPersonDraft): Promise<CensusPerson> {
    const { data: id, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("save_census_person", {
        p_person_id: null,
        p_payload: censusPersonDraftToRow(draft),
      });
    throwDataError("create", error);
    const saved = await this.getPersonById(String(id));
    if (!saved) throw new Error("census_create_read_failed");
    return saved;
  }

  async updatePerson(id: string, draft: CensusPersonDraft): Promise<CensusPerson> {
    const { data: savedId, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("save_census_person", {
        p_person_id: id,
        p_payload: censusPersonDraftToRow(draft),
      });
    throwDataError("update", error);
    const saved = await this.getPersonById(String(savedId));
    if (!saved) throw new Error("census_update_read_failed");
    return saved;
  }

  async savePerson(draft: CensusPersonDraft): Promise<CensusPerson> {
    return draft.id ? this.updatePerson(draft.id, draft) : this.createPerson(draft);
  }

  async getPersonById(id: string): Promise<CensusPerson | null> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("people")
      .select(PERSON_SELECT)
      .eq("id", id)
      .is("deleted_at", null)
      .maybeSingle();
    throwDataError("read", error);
    return data ? mapPerson(data as unknown as PersonRow) : null;
  }

  async listPersons(): Promise<CensusPerson[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("people")
      .select(PERSON_SELECT)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false });
    throwDataError("list", error);
    return ((data ?? []) as unknown as PersonRow[]).map(mapPerson);
  }

  async getRecentPersons(limit = 8): Promise<CensusPerson[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("people")
      .select(PERSON_SELECT)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false })
      .limit(Math.max(1, Math.min(limit, 50)));
    throwDataError("recent", error);
    return ((data ?? []) as unknown as PersonRow[]).map(mapPerson);
  }

  async listIncompletePersons(): Promise<CensusPerson[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("people")
      .select(PERSON_SELECT)
      .is("deleted_at", null)
      .eq("census_status", "draft")
      .order("updated_at", { ascending: false });
    throwDataError("incomplete", error);
    return ((data ?? []) as unknown as PersonRow[]).map(mapPerson);
  }

  async listPersonsByReference(
    type: "Razambe" | "Taranaka" | "Sampana",
    referenceId: string,
  ): Promise<CensusPerson[]> {
    const column = type === "Razambe" ? "razambe_id" : type === "Taranaka" ? "taranaka_id" : "sampana_id";
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("people")
      .select(PERSON_SELECT)
      .is("deleted_at", null)
      .eq(column, referenceId)
      .order("updated_at", { ascending: false });
    throwDataError("reference_people", error);
    return ((data ?? []) as unknown as PersonRow[]).map(mapPerson);
  }

  async searchPersons(input: PeopleSearchInput): Promise<CensusPerson[]> {
    const query = [
      input.query,
      input.familyName,
      input.givenName,
      input.usageName,
      input.alternateName,
    ].map((value) => value?.trim()).filter(Boolean).join(" ");
    const hasFamilyFilter = Boolean(input.razambeId || input.taranakaId || input.sampanaId);
    const { data: matches, error } = hasFamilyFilter
      ? await this.client
        .schema(PITIKORANA_DB_SCHEMA)
        .rpc("search_family_people_ids", {
          p_query: query,
          p_birth_year: input.birthYear ?? null,
          p_razambe_id: input.razambeId ?? null,
          p_taranaka_id: input.taranakaId ?? null,
          p_sampana_id: input.sampanaId ?? null,
          p_limit: Math.max(1, Math.min(input.limit ?? 50, 100)),
        })
      : await this.client
        .schema(PITIKORANA_DB_SCHEMA)
        .rpc("search_census_people_ids", {
          p_query: query,
          p_birth_year: input.birthYear ?? null,
          p_limit: Math.max(1, Math.min(input.limit ?? 50, 100)),
        });
    throwDataError("search", error);
    const ids = ((matches ?? []) as Array<{ person_id: string }>).map((row) => row.person_id);
    if (ids.length === 0) return [];

    const { data, error: readError } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("people")
      .select(PERSON_SELECT)
      .in("id", ids)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false });
    throwDataError("search_read", readError);
    return ((data ?? []) as unknown as PersonRow[]).map(mapPerson);
  }

  async getPeopleStats(): Promise<PeopleStats> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("get_people_stats");
    throwDataError("stats", error);
    const row = ((data ?? []) as Array<{
      total_count: number | string;
      draft_count: number | string;
      submitted_count: number | string;
      validated_count: number | string;
    }>)[0];
    return {
      total: Number(row?.total_count ?? 0),
      draft: Number(row?.draft_count ?? 0),
      submitted: Number(row?.submitted_count ?? 0),
      validated: Number(row?.validated_count ?? 0),
    };
  }

  async listReferences(): Promise<CensusReference[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("family_reference_nodes")
      .select("id,parent_id,node_type,canonical_name,alternate_names,status")
      .in("node_type", ["razambe", "taranaka", "sampana"])
      .order("canonical_name", { ascending: true });
    throwDataError("references", error);
    return ((data ?? []) as unknown as ReferenceRow[]).map((row) => ({
      id: row.id,
      parentId: row.parent_id,
      type: row.node_type === "razambe" ? "Razambe" : row.node_type === "taranaka" ? "Taranaka" : "Sampana",
      name: row.canonical_name,
      aliases: row.alternate_names ?? [],
      status: row.status === "verified" ? "Voamarina" : "Mbola hohamarinina",
    }));
  }
}

let singleton: CensusPersonRepository | null = null;

export function getCensusPersonRepository(): CensusPersonRepository {
  if (!singleton) singleton = new CensusPersonRepository(getSupabaseClient());
  return singleton;
}

export const censusPersonMapping = {
  toRow: censusPersonDraftToRow,
  mapPerson,
};
