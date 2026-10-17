import { normalizePersonSearch } from "./person-search.ts";
import { getSupabaseClient } from "./supabase.ts";

export type PublicPersonCandidate = {
  candidateToken: string;
  familyName: string;
  givenNames: string;
  usageName: string;
};
export type PublicPersonCandidateDetails = {
  familyName: string;
  givenName: string;
  usageName: string;
};

export type PublicFamilyReference = {
  id: string;
  parentId: string | null;
  type: "razambe" | "taranaka" | "sampana";
  name: string;
};

export type PublicRelative = {
  kind: "father" | "mother" | "spouse" | "sibling" | "child";
  query: string;
  existingCandidateToken: string | null;
  provisionalName: string;
};

export type PublicRegistrationInput = {
  clientRequestId: string;
  searchQuery: string;
  existingCandidateToken: string | null;
  familyName: string;
  givenNames: string;
  usageName: string;
  sex: "male" | "female" | "";
  birthDate: string;
  birthYear: string;
  birthPlace: string;
  lifeStatus: "living" | "deceased" | "";
  phone: string;
  email: string;
  currentAddress: string;
  preferredContact: "sms" | "whatsapp" | "email";
  razambeId: string;
  taranakaId: string;
  sampanaId: string;
  razambeIdentificationStatus: "" | "known" | "to_identify";
  taranakaIdentificationStatus: "" | "known" | "to_identify";
  proposedRazambeName: string;
  proposedTaranakaName: string;
  relatives: PublicRelative[];
  consentVerification: boolean;
  consentFamilyLinks: boolean;
  consentReservedAccess: boolean;
  fullRecord: Record<string, string>;
  website?: string;
};

type CandidateRow = {
  candidate_token: string;
  family_name: string;
  given_names: string | null;
  usage_name: string | null;
};

type CandidateDetailsRow = {
  family_name?: string | null;
  given_names?: string | null;
  usage_name?: string | null;
};

type ReferenceRow = {
  id: string;
  parent_id: string | null;
  node_type: PublicFamilyReference["type"];
  canonical_name: string;
};

export type PublicRegistrationValidationReason =
  | "search_required"
  | "identity_required"
  | "sex_required"
  | "birth_required"
  | "birth_place_required"
  | "life_status_required"
  | "contact_required"
  | "preferred_contact_missing"
  | "ancestry_required"
  | "family_required"
  | "parents_required"
  | "consent_required"
  | "unsafe_text"
  | "bot_detected";

export class PublicRegistrationValidationError extends Error {
  readonly reason: PublicRegistrationValidationReason;

  constructor(reason: PublicRegistrationValidationReason) {
    super(`public_registration_${reason}`);
    this.name = "PublicRegistrationValidationError";
    this.reason = reason;
  }
}

function line(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

function cleanRelative(relative: PublicRelative): PublicRelative {
  return {
    ...relative,
    query: line(relative.query),
    provisionalName: line(relative.provisionalName),
  };
}

export function validatePublicRegistrationDraft(input: PublicRegistrationInput): PublicRegistrationInput {
  const cleaned: PublicRegistrationInput = {
    ...input,
    searchQuery: line(input.searchQuery),
    familyName: line(input.familyName),
    givenNames: line(input.givenNames),
    usageName: line(input.usageName),
    birthPlace: line(input.birthPlace),
    phone: line(input.phone),
    email: line(input.email).toLowerCase(),
    currentAddress: line(input.currentAddress),
    relatives: input.relatives.map(cleanRelative),
    proposedRazambeName: line(input.proposedRazambeName),
    proposedTaranakaName: line(input.proposedTaranakaName),
    fullRecord: Object.fromEntries(Object.entries(input.fullRecord ?? {}).map(([key, value]) => [key, typeof value === "string" ? value : ""])),
    website: line(input.website ?? ""),
  };
  if (cleaned.website) throw new PublicRegistrationValidationError("bot_detected");
  if (normalizePersonSearch(cleaned.searchQuery).length < 5) throw new PublicRegistrationValidationError("search_required");
  if (cleaned.razambeIdentificationStatus === "to_identify") {
    cleaned.razambeId = "";
    cleaned.proposedRazambeName = "";
  }
  if (cleaned.taranakaIdentificationStatus === "to_identify") {
    cleaned.taranakaId = "";
    cleaned.sampanaId = "";
    cleaned.proposedTaranakaName = "";
  }
  const text = [cleaned.familyName, cleaned.givenNames, cleaned.usageName, cleaned.birthPlace, cleaned.phone, cleaned.email, cleaned.currentAddress, cleaned.proposedRazambeName, cleaned.proposedTaranakaName, ...Object.values(cleaned.fullRecord)];
  if (text.some((value) => /[<>]/.test(value))) throw new PublicRegistrationValidationError("unsafe_text");
  return cleaned;
}

export function validatePublicRegistration(input: PublicRegistrationInput): PublicRegistrationInput {
  const cleaned: PublicRegistrationInput = {
    ...input,
    searchQuery: line(input.searchQuery),
    familyName: line(input.familyName),
    givenNames: line(input.givenNames),
    usageName: line(input.usageName),
    birthPlace: line(input.birthPlace),
    phone: line(input.phone),
    email: line(input.email).toLowerCase(),
    currentAddress: line(input.currentAddress),
    relatives: input.relatives.map(cleanRelative),
    proposedRazambeName: line(input.proposedRazambeName),
    proposedTaranakaName: line(input.proposedTaranakaName),
    website: line(input.website ?? ""),
  };
  if (cleaned.website) throw new PublicRegistrationValidationError("bot_detected");
  if (normalizePersonSearch(cleaned.searchQuery).length < 5) {
    throw new PublicRegistrationValidationError("search_required");
  }
  if (!cleaned.familyName || !cleaned.givenNames) {
    throw new PublicRegistrationValidationError("identity_required");
  }
  if (!cleaned.sex) throw new PublicRegistrationValidationError("sex_required");
  if (!cleaned.birthDate && !/^\d{4}$/.test(cleaned.birthYear)) {
    throw new PublicRegistrationValidationError("birth_required");
  }
  if (!cleaned.birthPlace) throw new PublicRegistrationValidationError("birth_place_required");
  if (!cleaned.lifeStatus) throw new PublicRegistrationValidationError("life_status_required");
  if (!cleaned.phone || !cleaned.email) throw new PublicRegistrationValidationError("contact_required");
  if (cleaned.preferredContact === "email" ? !cleaned.email : !cleaned.phone) {
    throw new PublicRegistrationValidationError("preferred_contact_missing");
  }
  if (cleaned.razambeIdentificationStatus !== "known" && cleaned.razambeIdentificationStatus !== "to_identify") {
    throw new PublicRegistrationValidationError("ancestry_required");
  }
  if (cleaned.taranakaIdentificationStatus !== "known" && cleaned.taranakaIdentificationStatus !== "to_identify") {
    throw new PublicRegistrationValidationError("ancestry_required");
  }
  if (cleaned.razambeIdentificationStatus === "known" && !cleaned.razambeId && !cleaned.proposedRazambeName) {
    throw new PublicRegistrationValidationError("family_required");
  }
  if (cleaned.taranakaIdentificationStatus === "known" && !cleaned.taranakaId && !cleaned.proposedTaranakaName) {
    throw new PublicRegistrationValidationError("family_required");
  }
  const father = cleaned.relatives.find((item) => item.kind === "father");
  const mother = cleaned.relatives.find((item) => item.kind === "mother");
  if (![father, mother].every((item) =>
    item
    && normalizePersonSearch(item.query).length >= 5
    && (item.existingCandidateToken || item.provisionalName)
  )) {
    throw new PublicRegistrationValidationError("parents_required");
  }
  if (cleaned.relatives.some((item) =>
    (item.existingCandidateToken || item.provisionalName)
    && normalizePersonSearch(item.query).length < 5
  )) {
    throw new PublicRegistrationValidationError("search_required");
  }
  if (!cleaned.consentVerification || !cleaned.consentFamilyLinks || !cleaned.consentReservedAccess) {
    throw new PublicRegistrationValidationError("consent_required");
  }
  const text = [
    cleaned.familyName, cleaned.givenNames, cleaned.usageName, cleaned.birthPlace,
    cleaned.phone, cleaned.email, cleaned.currentAddress,
    ...cleaned.relatives.flatMap((relative) => [relative.query, relative.provisionalName]),
    cleaned.proposedRazambeName, cleaned.proposedTaranakaName,
    ...Object.values(cleaned.fullRecord ?? {}),
  ];
  if (text.some((value) => /[<>]/.test(value))) {
    throw new PublicRegistrationValidationError("unsafe_text");
  }
  return cleaned;
}

export class PublicRegistrationRepository {
  private readonly client: ReturnType<typeof getSupabaseClient>;
  private readonly clientToken: string;

  constructor(
    client: ReturnType<typeof getSupabaseClient> = getSupabaseClient(),
    clientToken: string = crypto.randomUUID(),
  ) {
    this.client = client;
    this.clientToken = clientToken;
  }

  async searchPeople(query: string): Promise<PublicPersonCandidate[]> {
    const normalized = normalizePersonSearch(query);
    if (normalized.length < 5) return [];
    const { data, error } = await this.client.rpc("search_public_registration_candidates", {
      p_query: query,
      p_client_token: this.clientToken,
      p_limit: 5,
    });
    if (error) throw new Error("public_registration_search_failed");
    return ((data ?? []) as CandidateRow[]).map((row) => ({
      candidateToken: row.candidate_token,
      familyName: row.family_name,
      givenNames: row.given_names ?? "",
      usageName: row.usage_name ?? "",
    }));
  }

  async loadCandidate(candidateToken: string, searchQuery: string): Promise<PublicPersonCandidateDetails> {
    const normalized = normalizePersonSearch(searchQuery);
    if (normalized.length < 5 || !candidateToken) throw new Error("public_registration_candidate_invalid");
    const { data, error } = await this.client.rpc("load_public_registration_candidate", {
      p_candidate_token: candidateToken,
      p_client_token: this.clientToken,
      p_search_query: searchQuery,
    });
    if (error || !data || typeof data !== "object" || Array.isArray(data)) {
      throw new Error("public_registration_candidate_load_failed");
    }
    const row = data as CandidateDetailsRow;
    return {
      familyName: row.family_name ?? "",
      givenName: row.given_names ?? "",
      usageName: row.usage_name ?? "",
    };
  }

  async listFamilyReferences(): Promise<PublicFamilyReference[]> {
    const { data, error } = await this.client.rpc("list_public_registration_references");
    if (error) throw new Error("public_registration_references_failed");
    return ((data ?? []) as ReferenceRow[]).map((row) => ({
      id: row.id,
      parentId: row.parent_id,
      type: row.node_type,
      name: row.canonical_name,
    }));
  }

  async saveDraft(input: PublicRegistrationInput): Promise<string> {
    const validated = validatePublicRegistrationDraft(input);
    const { website, searchQuery, existingCandidateToken, ...payload } = validated;
    const { data, error } = await this.client.rpc("save_public_registration_draft", {
      p_search_query: searchQuery,
      p_client_token: this.clientToken,
      p_existing_candidate_token: existingCandidateToken,
      p_payload: payload,
      p_website: website ?? "",
    });
    if (error) throw new Error("public_registration_draft_failed");
    if (typeof data !== "string") throw new Error("public_registration_draft_missing_id");
    return data;
  }

  async submit(input: PublicRegistrationInput): Promise<string> {
    const validated = validatePublicRegistration(input);
    const { website, searchQuery, existingCandidateToken, ...payload } = validated;
    const { data, error } = await this.client.rpc("submit_public_registration_request", {
      p_search_query: searchQuery,
      p_client_token: this.clientToken,
      p_existing_candidate_token: existingCandidateToken,
      p_payload: payload,
      p_website: website ?? "",
    });
    if (error) throw new Error("public_registration_submit_failed");
    if (typeof data !== "string") throw new Error("public_registration_submit_missing_id");
    return data;
  }
}

let singleton: PublicRegistrationRepository | null = null;

export function getPublicRegistrationRepository(): PublicRegistrationRepository {
  if (!singleton) singleton = new PublicRegistrationRepository();
  return singleton;
}
