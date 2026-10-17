import {
  CensusPersonRepository,
  censusPersonDraftToRow,
  type CensusPerson,
  type CensusPersonDraft,
} from "./census-person-repository.ts";
import {
  parseFamilyLinks,
  serializeFamilyLinks,
  type FamilyLinkRecord,
} from "./family-links.ts";
import {
  type PersonConsent,
  type PersonContact,
} from "./person-contact-repository.ts";
import type { NewReferenceInput } from "./reference-management.ts";
import type { ReferenceEditInput } from "./reference-management.ts";
import { getSupabaseClient, PITIKORANA_DB_SCHEMA } from "./supabase.ts";
import { parseDisplayDateToIso } from "./date-input.ts";

export type FamilyNodeType = "Razambe" | "Taranaka" | "Sampana";
export type FamilyNodeStatus = "Voamarina" | "Mbola hohamarinina";
export type RelationshipStatus = "verified" | "pending" | "conflict" | "insufficient_information";
export type DerivedSiblingKind = "full" | "paternal_half" | "maternal_half";
export type DerivedSiblingRecord = {
  personId: string;
  familyName: string;
  givenName: string;
  usageName: string;
  sex: "" | "male" | "female";
  kind: DerivedSiblingKind;
  status: "verified" | "pending";
  sharedFather: boolean;
  sharedMother: boolean;
};

export type FamilyReferenceRecord = {
  id: string;
  parentId: string | null;
  type: FamilyNodeType;
  name: string;
  aliases: string[];
  status: FamilyNodeStatus;
  attachedPeople: number;
  informationToVerify: number;
  source: string;
  confirmingPerson: string;
  note: string;
  sex: "" | "male" | "female";
  spouseName: string;
  spousePersonId: string | null;
  spouseOriginVillage: string;
};

export type FamilySearchCandidate = {
  id: string;
  familyName: string;
  givenName: string;
  usageName: string;
  aliases: string[];
  sex: "" | "male" | "female";
  birthYear: number | null;
  lifeStatus: "" | "living" | "deceased" | "unknown";
  deathDate: string | null;
  deathYear: number | null;
  razambeName: string;
  taranakaName: string;
  sampanaName: string;
  duplicatePossible: boolean;
  provisional: boolean;
};

export type FamilyBundle = {
  razambeId: string | null;
  taranakaId: string | null;
  sampanaId: string | null;
  father: FamilyLinkRecord[];
  mother: FamilyLinkRecord[];
  spouse: FamilyLinkRecord[];
  children: FamilyLinkRecord[];
  siblings: FamilyLinkRecord[];
  statuses: RelationshipStatus[];
};

export type FamilySearchInput = {
  query: string;
  birthYear?: number | null;
  razambeId?: string | null;
  taranakaId?: string | null;
  sampanaId?: string | null;
  limit?: number;
};

type EntryValues = Record<string, string>;

export function mergePersistedFamilyValues(
  current: EntryValues,
  persisted: EntryValues,
  savedVersion: number,
  currentVersion: number,
): EntryValues {
  return savedVersion === currentVersion ? { ...current, ...persisted } : current;
}

type ReferenceRow = {
  id: string;
  parent_id: string | null;
  node_type: "razambe" | "taranaka" | "sampana";
  canonical_name: string;
  alternate_names: string[] | null;
  status: "verified" | "pending" | "rejected" | "incomplete";
  source_note: string | null;
  confirming_person: string | null;
  proposal_note: string | null;
  sex: string | null;
  spouse_name: string | null;
  spouse_person_id: string | null;
  spouse_origin_village: string | null;
};

type RelationshipRow = {
  id: string;
  person_id: string;
  related_person_id: string;
  relationship_type: "parent" | "spouse" | "sibling" | "child" | "other_relative";
  validation_status: RelationshipStatus;
  relation_context: Record<string, unknown> | null;
};

type DerivedSiblingRow = {
  person_id: string;
  family_name: string;
  given_names: string | null;
  usage_name: string | null;
  sex: string | null;
  sibling_kind: DerivedSiblingKind;
  derived_status: "verified" | "pending";
  shared_father: boolean;
  shared_mother: boolean;
};

type CandidateRow = {
  id: string;
  family_name: string;
  given_names: string | null;
  usage_name: string | null;
  alternate_names: string[] | null;
  sex: string | null;
  birth_year: number | null;
  birth_date: string | null;
  life_status: string | null;
  death_date: string | null;
  death_year: number | null;
  duplicate_status: string | null;
  is_provisional: boolean | null;
  razambe?: { canonical_name?: string } | Array<{ canonical_name?: string }> | null;
  taranaka?: { canonical_name?: string } | Array<{ canonical_name?: string }> | null;
  sampana?: { canonical_name?: string } | Array<{ canonical_name?: string }> | null;
};

const CANDIDATE_SELECT = [
  "id",
  "family_name",
  "given_names",
  "usage_name",
  "alternate_names",
  "sex",
  "birth_year",
  "birth_date",
  "life_status",
  "death_date",
  "death_year",
  "duplicate_status",
  "is_provisional",
  "razambe:family_reference_nodes!people_razambe_id_fkey(canonical_name)",
  "taranaka:family_reference_nodes!people_taranaka_id_fkey(canonical_name)",
  "sampana:family_reference_nodes!people_sampana_id_fkey(canonical_name)",
].join(",");

function relationName(value: CandidateRow["razambe"]): string {
  const relation = Array.isArray(value) ? value[0] : value;
  return relation?.canonical_name ?? "";
}

function familyError(operation: string, error: { message?: string } | null) {
  if (!error) return;
  console.error(`[PITIK'ORANA] Supabase family ${operation} failed`, error.message ?? error);
  throw new Error(`family_${operation}_failed`);
}

function nodeType(value: ReferenceRow["node_type"]): FamilyNodeType {
  return value === "razambe" ? "Razambe" : value === "taranaka" ? "Taranaka" : "Sampana";
}

function mapCandidate(row: CandidateRow): FamilySearchCandidate {
  const dateYear = row.birth_date?.match(/^\d{4}/)?.[0];
  return {
    id: row.id,
    familyName: row.family_name,
    givenName: row.given_names ?? "",
    usageName: row.usage_name ?? "",
    aliases: row.alternate_names ?? [],
    sex: row.sex === "male" || row.sex === "female" ? row.sex : "",
    birthYear: row.birth_year ?? (dateYear ? Number(dateYear) : null),
    lifeStatus: row.life_status === "living" || row.life_status === "deceased" || row.life_status === "unknown"
      ? row.life_status
      : "",
    deathDate: row.life_status === "deceased" ? row.death_date : null,
    deathYear: row.life_status === "deceased" ? row.death_year : null,
    razambeName: relationName(row.razambe),
    taranakaName: relationName(row.taranaka),
    sampanaName: relationName(row.sampana),
    duplicatePossible: row.duplicate_status === "possible" || row.duplicate_status === "confirmed_merge_required",
    provisional: Boolean(row.is_provisional),
  };
}

function candidateToLink(candidate: FamilySearchCandidate, id: string): FamilyLinkRecord {
  return {
    id,
    personId: candidate.id,
    source: candidate.provisional ? "provisional" : "existing",
    familyName: candidate.familyName,
    givenName: candidate.givenName,
    sex: candidate.sex,
    birthYear: candidate.birthYear ? String(candidate.birthYear) : "",
    lifeStatus: candidate.lifeStatus === "deceased" ? "dead" : candidate.lifeStatus === "living" ? "living" : "",
    deathDate: candidate.lifeStatus === "deceased" ? candidate.deathDate ?? "" : "",
    deathYear: candidate.lifeStatus === "deceased" && !candidate.deathDate && candidate.deathYear ? String(candidate.deathYear) : "",
    possibleDuplicate: candidate.duplicatePossible,
  };
}

function contactPayload(contacts: PersonContact[]) {
  return contacts.map((contact) => ({
    contact_type: contact.type,
    value: contact.value,
    label: contact.label || null,
    preferred: contact.preferred,
    notification_preferred: contact.notificationPreferred,
    visibility: contact.visibility,
  }));
}

function consentPayload(consents: PersonConsent[]) {
  return consents.map((consent) => ({
    consent_type: consent.type,
    status: consent.status,
    visibility: consent.visibility,
  }));
}

function validUuid(value: string | undefined): string | null {
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value
    : null;
}

function familyDeathDate(value: string | undefined): string | null {
  return parseDisplayDateToIso(value ?? "");
}

function relationPayload(
  record: FamilyLinkRecord,
  direction: "parent" | "child" | "spouse" | "sibling",
  role: string,
  fallbackSource = "",
) {
  return {
    related_person_id: validUuid(record.personId),
    provisional_person: record.personId ? null : {
      family_name: record.familyName,
      given_names: record.givenName,
      sex: record.sex || null,
      birth_year: /^\d{4}$/.test(record.birthYear) ? Number(record.birthYear) : null,
      life_status: record.lifeStatus === "dead" ? "deceased" : record.lifeStatus || "unknown",
      death_date: record.lifeStatus === "dead" ? familyDeathDate(record.deathDate) : null,
      death_year: record.lifeStatus === "dead" && !familyDeathDate(record.deathDate) && /^\d{4}$/.test(record.deathYear ?? "") ? Number(record.deathYear) : null,
      possible_duplicate: record.possibleDuplicate,
    },
    direction,
    certainty: 50,
    source: record.sourceDescription?.trim() || fallbackSource.trim(),
    informant_person_id: validUuid(record.informantPersonId),
    context: {
      role,
      shared_parents: record.sharedParents || null,
      other_parent: record.otherParent || null,
    },
  };
}

export function entryValuesToFamilyPayload(values: EntryValues) {
  const fieldSource = values.confirmingPerson
    ? `Personne pouvant confirmer : ${values.confirmingPerson}`
    : "";
  return {
    razambe_id: values.razambeIdentificationStatus === "known" ? validUuid(values.razambe) : null,
    taranaka_id: values.taranakaIdentificationStatus === "known" ? validUuid(values.taranaka) : null,
    sampana_id: values.taranakaIdentificationStatus === "known" ? validUuid(values.sampana) : null,
    relationships: [
      ...parseFamilyLinks(values.father ?? "").map((record) => relationPayload(record, "parent", "father", fieldSource)),
      ...parseFamilyLinks(values.mother ?? "").map((record) => relationPayload(record, "parent", "mother", fieldSource)),
      ...parseFamilyLinks(values.spouse ?? "").map((record) => relationPayload(record, "spouse", "spouse", fieldSource)),
      ...parseFamilyLinks(values.childrenForAttachment ?? "").map((record) => relationPayload(record, "child", "child", fieldSource)),
      ...parseFamilyLinks(values.siblingsForAttachment ?? "").map((record) => relationPayload(record, "sibling", "sibling", fieldSource)),
    ],
  };
}

export function familyBundleToEntryValues(bundle: FamilyBundle): EntryValues {
  return {
    razambe: bundle.razambeId ?? "",
    taranaka: bundle.taranakaId ?? "",
    sampana: bundle.sampanaId ?? "",
    father: serializeFamilyLinks(bundle.father),
    mother: serializeFamilyLinks(bundle.mother),
    spouse: serializeFamilyLinks(bundle.spouse),
    childrenForAttachment: serializeFamilyLinks(bundle.children),
    siblingsForAttachment: serializeFamilyLinks(bundle.siblings),
  };
}

export class FamilyRepository {
  private readonly client: ReturnType<typeof getSupabaseClient>;
  private readonly people: CensusPersonRepository;

  constructor(client: ReturnType<typeof getSupabaseClient>) {
    this.client = client;
    this.people = new CensusPersonRepository(client);
  }

  async listReferenceNodes(): Promise<FamilyReferenceRecord[]> {
    const [{ data: nodes, error }, { data: links, error: linkError }] = await Promise.all([
      this.client
        .schema(PITIKORANA_DB_SCHEMA)
        .from("family_reference_nodes")
        .select("id,parent_id,node_type,canonical_name,alternate_names,status,source_note,confirming_person,proposal_note,sex,spouse_name,spouse_person_id,spouse_origin_village")
        .in("node_type", ["razambe", "taranaka", "sampana"])
        .order("canonical_name", { ascending: true }),
      this.client
        .schema(PITIKORANA_DB_SCHEMA)
        .from("person_family_nodes")
        .select("node_id,status")
        .is("archived_at", null),
    ]);
    familyError("list_reference_nodes", error);
    familyError("list_reference_links", linkError);
    const counts = new Map<string, { people: number; pending: number }>();
    for (const link of (links ?? []) as Array<{ node_id: string; status: string }>) {
      const count = counts.get(link.node_id) ?? { people: 0, pending: 0 };
      count.people += 1;
      if (link.status !== "verified") count.pending += 1;
      counts.set(link.node_id, count);
    }
    return ((nodes ?? []) as unknown as ReferenceRow[]).map((row) => ({
      id: row.id,
      parentId: row.parent_id,
      type: nodeType(row.node_type),
      name: row.canonical_name,
      aliases: row.alternate_names ?? [],
      status: row.status === "verified" ? "Voamarina" : "Mbola hohamarinina",
      attachedPeople: counts.get(row.id)?.people ?? 0,
      informationToVerify: (row.status === "verified" ? 0 : 1) + (counts.get(row.id)?.pending ?? 0),
      source: row.source_note ?? "",
      confirmingPerson: row.confirming_person ?? "",
      note: row.proposal_note ?? "",
      sex: row.sex === "male" || row.sex === "female" ? row.sex : "",
      spouseName: row.spouse_name ?? "",
      spousePersonId: row.spouse_person_id,
      spouseOriginVillage: row.spouse_origin_village ?? "",
    }));
  }

  async proposeReferenceNode(input: NewReferenceInput): Promise<string> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("propose_family_reference_node", {
        p_payload: {
          node_type: input.type.toLowerCase(),
          canonical_name: input.name,
          alternate_name: input.alias ?? "",
          parent_id: validUuid(input.parentId),
          source: input.source ?? "",
          confirming_person: input.confirmingPerson ?? "",
          note: input.note ?? "",
          sex: input.sex || null,
          spouse_name: input.spouseName ?? "",
          spouse_person_id: validUuid(input.spousePersonId),
          spouse_origin_village: input.spouseOriginVillage ?? "",
        },
      });
    familyError("propose_reference", error);
    return String(data);
  }

  async updatePendingReferenceNode(id: string, input: ReferenceEditInput): Promise<void> {
    const { data: current, error: readError } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("family_reference_nodes")
      .select("status")
      .eq("id", id)
      .single();
    familyError("read_reference_for_update", readError);
    if ((current as { status?: string } | null)?.status === "verified") {
      throw new Error("verified_reference_requires_correction");
    }
    const aliases = input.aliases.split("/").map((alias) => alias.trim()).filter(Boolean);
    const { error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("family_reference_nodes")
      .update({
        canonical_name: input.name.trim(),
        alternate_names: aliases,
        parent_id: validUuid(input.parentId),
        source_note: input.source?.trim() || null,
        confirming_person: input.confirmingPerson?.trim() || null,
        proposal_note: input.note?.trim() || null,
        updated_at: new Date().toISOString(),
      })
      .eq("id", id)
      .neq("status", "verified");
    familyError("update_reference", error);
  }

  async addReferenceAlias(id: string, alias: string): Promise<void> {
    const nodes = await this.listReferenceNodes();
    const node = nodes.find((item) => item.id === id);
    if (!node) throw new Error("family_reference_not_found");
    await this.updatePendingReferenceNode(id, {
      name: node.name,
      aliases: [...node.aliases, alias.trim()].filter(Boolean).join(" / "),
      parentId: node.parentId ?? undefined,
      source: node.source,
      confirmingPerson: node.confirmingPerson,
      note: node.note,
    });
  }

  async markReferencePending(id: string): Promise<void> {
    const { error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("family_reference_nodes")
      .update({ status: "pending", updated_at: new Date().toISOString() })
      .eq("id", id);
    familyError("mark_reference_pending", error);
  }

  async searchPeople(input: FamilySearchInput): Promise<FamilySearchCandidate[]> {
    const razambeId = validUuid(input.razambeId ?? undefined);
    const taranakaId = validUuid(input.taranakaId ?? undefined);
    const sampanaId = validUuid(input.sampanaId ?? undefined);
    const limit = Math.max(1, Math.min(input.limit ?? 50, 100));
    const hasFamilyFilter = Boolean(razambeId || taranakaId || sampanaId);
    const { data: matches, error } = hasFamilyFilter
      ? await this.client
        .schema(PITIKORANA_DB_SCHEMA)
        .rpc("search_family_people_ids", {
          p_query: input.query.trim(),
          p_birth_year: input.birthYear ?? null,
          p_razambe_id: razambeId,
          p_taranaka_id: taranakaId,
          p_sampana_id: sampanaId,
          p_limit: limit,
        })
      : await this.client
        .schema(PITIKORANA_DB_SCHEMA)
        .rpc("search_census_people_ids", {
          p_query: input.query.trim(),
          p_birth_year: input.birthYear ?? null,
          p_limit: limit,
        });
    familyError("search_people", error);
    const ids = ((matches ?? []) as Array<{ person_id: string }>).map((row) => row.person_id);
    if (ids.length === 0) return [];
    const { data, error: readError } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("people")
      .select(CANDIDATE_SELECT)
      .in("id", ids)
      .is("deleted_at", null)
      .order("updated_at", { ascending: false });
    familyError("search_people_read", readError);
    return ((data ?? []) as unknown as CandidateRow[]).map(mapCandidate);
  }

  async listDerivedSiblings(personId: string): Promise<DerivedSiblingRecord[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("list_derived_siblings", { p_person_id: personId });
    familyError("list_derived_siblings", error);
    return ((data ?? []) as DerivedSiblingRow[]).map((row) => ({
      personId: row.person_id,
      familyName: row.family_name,
      givenName: row.given_names ?? "",
      usageName: row.usage_name ?? "",
      sex: row.sex === "male" || row.sex === "female" ? row.sex : "",
      kind: row.sibling_kind,
      status: row.derived_status,
      sharedFather: row.shared_father,
      sharedMother: row.shared_mother,
    }));
  }

  async loadFamilyBundle(personId: string): Promise<FamilyBundle> {
    const [person, relationshipResult] = await Promise.all([
      this.people.getPersonById(personId),
      this.client
        .schema(PITIKORANA_DB_SCHEMA)
        .from("person_relationships")
        .select("id,person_id,related_person_id,relationship_type,validation_status,relation_context")
        .or(`person_id.eq.${personId},related_person_id.eq.${personId}`)
        .is("archived_at", null),
    ]);
    if (!person) throw new Error("family_person_not_found");
    familyError("load_relationships", relationshipResult.error);
    const relations = (relationshipResult.data ?? []) as RelationshipRow[];
    const relatedIds = [...new Set(relations.flatMap((row) => [row.person_id, row.related_person_id]).filter((id) => id !== personId))];
    let candidates: FamilySearchCandidate[] = [];
    if (relatedIds.length > 0) {
      const { data, error } = await this.client
        .schema(PITIKORANA_DB_SCHEMA)
        .from("people")
        .select(CANDIDATE_SELECT)
        .in("id", relatedIds)
        .is("deleted_at", null);
      familyError("load_related_people", error);
      candidates = ((data ?? []) as unknown as CandidateRow[]).map(mapCandidate);
    }
    const byId = new Map(candidates.map((candidate) => [candidate.id, candidate]));
    const result: FamilyBundle = {
      razambeId: person.razambeId,
      taranakaId: person.taranakaId,
      sampanaId: person.sampanaId,
      father: [],
      mother: [],
      spouse: [],
      children: [],
      siblings: [],
      statuses: relations.map((row) => row.validation_status),
    };
    for (const relation of relations) {
      const relatedId = relation.person_id === personId ? relation.related_person_id : relation.person_id;
      const candidate = byId.get(relatedId);
      if (!candidate) continue;
      const context = relation.relation_context ?? {};
      const role = typeof context.role === "string" ? context.role : "";
      const record = candidateToLink(candidate, `supabase-${relation.id}`);
      record.sharedParents = context.shared_parents === "both"
        || context.shared_parents === "father"
        || context.shared_parents === "mother"
        || context.shared_parents === "unknown"
        ? context.shared_parents
        : "";
      record.otherParent = typeof context.other_parent === "string" ? context.other_parent : "";
      if (relation.relationship_type === "parent") {
        if (relation.related_person_id === personId) {
          if (role === "mother") result.mother.push(record);
          else result.father.push(record);
        } else {
          result.children.push(record);
        }
      } else if (relation.relationship_type === "spouse") {
        result.spouse.push(record);
      } else if (relation.relationship_type === "sibling") {
        result.siblings.push(record);
      }
    }
    return result;
  }

  async savePersonFamilyBundle(
    draft: CensusPersonDraft,
    contacts: PersonContact[],
    consents: PersonConsent[],
    values: EntryValues,
  ): Promise<{ person: CensusPerson; family: FamilyBundle }> {
    const { data: personId, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("save_census_person_family_bundle", {
        p_person_id: draft.id ?? null,
        p_person: censusPersonDraftToRow(draft),
        p_contacts: contactPayload(contacts),
        p_consents: consentPayload(consents),
        p_family: entryValuesToFamilyPayload(values),
      });
    familyError("save_bundle", error);
    const id = String(personId);
    const [person, family] = await Promise.all([
      this.people.getPersonById(id),
      this.loadFamilyBundle(id),
    ]);
    if (!person) throw new Error("family_save_read_failed");
    return { person, family };
  }
}

let singleton: FamilyRepository | null = null;

export function getFamilyRepository(): FamilyRepository {
  if (!singleton) singleton = new FamilyRepository(getSupabaseClient());
  return singleton;
}

export const familyRepositoryMapping = {
  mapCandidate,
  entryValuesToFamilyPayload,
  familyBundleToEntryValues,
};
