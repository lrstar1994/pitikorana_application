import {
  CensusPersonRepository,
  censusPersonDraftToRow,
  type CensusPerson,
  type CensusPersonDraft,
} from "./census-person-repository.ts";
import { getSupabaseClient, PITIKORANA_DB_SCHEMA } from "./supabase.ts";

export type ContactType = "phone" | "whatsapp" | "email" | "facebook";
export type ContactVisibility = "taranaka" | "validated_members" | "on_approved_request";
export type ConsentStatus = "granted" | "pending_absent_person" | "refused" | "deceased";

export type PersonContact = {
  id?: string;
  personId?: string;
  type: ContactType;
  value: string;
  label: string;
  preferred: boolean;
  notificationPreferred: boolean;
  visibility: ContactVisibility;
};

export type PersonConsent = {
  id?: string;
  personId?: string;
  type: string;
  status: ConsentStatus;
  granted: boolean | null;
  visibility: string | null;
  obtainedAt?: string;
  revokedAt?: string | null;
};

export type PersonContactBundle = {
  person: CensusPerson;
  contacts: PersonContact[];
  consents: PersonConsent[];
};

type ContactRow = {
  id: string;
  person_id: string;
  contact_type: ContactType;
  value: string;
  label: string | null;
  preferred: boolean;
  notification_preferred: boolean;
  visibility: ContactVisibility;
};

type ConsentRow = {
  id: string;
  person_id: string;
  consent_type: string;
  status: ConsentStatus;
  granted: boolean | null;
  visibility: string | null;
  obtained_at: string;
  revoked_at: string | null;
};

type EntryValues = Record<string, string>;

const CONSENT_FIELDS = [
  ["censusConsent", "census_registration"],
  ["confirmInformation", "information_confirmation"],
  ["genealogyConsent", "member_genealogy"],
  ["photoStorageConsent", "photo_storage"],
  ["notificationConsent", "notifications"],
  ["publicAuthorization", "public_authorization"],
  ["accountLinkConsent", "account_invitation"],
] as const;

function dataError(operation: string, error: { message?: string } | null) {
  if (!error) return;
  console.error(`[PITIK'ORANA] Supabase ${operation} failed`, error.message ?? error);
  throw new Error(`person_contacts_${operation}_failed`);
}

function splitContactValues(value: string | undefined, type: ContactType): string[] {
  if (!value?.trim()) return [];
  const separator = type === "email" ? /[\n,;]+/ : /[\n;]+/;
  return [...new Set(value.split(separator).map((item) => item.trim()).filter(Boolean))];
}

function normalizeVisibility(value: string | undefined): ContactVisibility {
  if (value === "taranaka") return "taranaka";
  if (value === "validated_members" || value === "validated") return "validated_members";
  return "on_approved_request";
}

function contactRows(
  type: ContactType,
  values: string[],
  visibility: ContactVisibility,
  preferredType: string,
  notificationType: string,
  label = "",
): PersonContact[] {
  return values.map((value, index) => ({
    type,
    value,
    label,
    preferred: preferredType === type && index === 0,
    notificationPreferred: notificationType === type && index === 0,
    visibility,
  }));
}

export function entryValuesToPersonContacts(values: EntryValues): PersonContact[] {
  const preferred = values.preferredContact ?? "";
  const notifications = values.notifications === "sms" ? "phone" : values.notifications ?? "";
  return [
    ...contactRows(
      "phone",
      splitContactValues(values.phone, "phone"),
      normalizeVisibility(values.phoneVisibility),
      preferred,
      notifications,
    ),
    ...contactRows(
      "whatsapp",
      splitContactValues(values.whatsapp, "whatsapp"),
      normalizeVisibility(values.whatsappVisibility),
      preferred,
      notifications,
    ),
    ...contactRows(
      "email",
      splitContactValues(values.email, "email"),
      normalizeVisibility(values.emailVisibility),
      preferred,
      notifications,
    ),
    ...contactRows(
      "facebook",
      splitContactValues(values.facebookName, "facebook"),
      normalizeVisibility(values.facebookVisibility),
      preferred,
      notifications,
      "profile_name",
    ),
    ...contactRows(
      "facebook",
      splitContactValues(values.facebookUrl, "facebook"),
      normalizeVisibility(values.facebookVisibility),
      preferred === "facebook" && !values.facebookName?.trim() ? preferred : "",
      notifications === "facebook" && !values.facebookName?.trim() ? notifications : "",
      "profile_url",
    ),
  ];
}

function consentStatus(value: string | undefined, lifeStatus: string | undefined): ConsentStatus {
  if (lifeStatus === "dead") return "deceased";
  if (value === "yes") return "granted";
  if (value === "no") return "refused";
  return "pending_absent_person";
}

export function entryValuesToPersonConsents(values: EntryValues): PersonConsent[] {
  return CONSENT_FIELDS.map(([field, type]) => {
    const status = consentStatus(values[field], values.lifeStatus);
    return {
      type,
      status,
      granted: status === "granted" ? true : status === "refused" ? false : null,
      visibility: type === "public_authorization" ? "public_specific_consent" : null,
    };
  });
}

export function contactsAndConsentsToEntryValues(
  contacts: PersonContact[],
  consents: PersonConsent[],
): EntryValues {
  const values: EntryValues = {};
  const contactValue = (type: ContactType, label = "") => contacts
    .filter((contact) => contact.type === type && (!label || contact.label === label))
    .map((contact) => contact.value)
    .join(type === "email" ? ", " : "\n");
  values.phone = contactValue("phone");
  values.whatsapp = contactValue("whatsapp");
  values.email = contactValue("email");
  values.facebookName = contactValue("facebook", "profile_name");
  values.facebookUrl = contactValue("facebook", "profile_url");

  for (const type of ["phone", "whatsapp", "email", "facebook"] as const) {
    const first = contacts.find((contact) => contact.type === type);
    values[`${type}Visibility`] = first?.visibility ?? "";
  }
  values.preferredContact = contacts.find((contact) => contact.preferred)?.type ?? "";
  values.notifications = contacts.find((contact) => contact.notificationPreferred)?.type ?? "";

  for (const [field, type] of CONSENT_FIELDS) {
    const consent = consents.find((item) => item.type === type);
    values[field] = consent?.status === "granted"
      ? "yes"
      : consent?.status === "refused"
        ? "no"
        : consent ? "confirm" : "";
  }
  return values;
}

function mapContact(row: ContactRow): PersonContact {
  return {
    id: row.id,
    personId: row.person_id,
    type: row.contact_type,
    value: row.value,
    label: row.label ?? "",
    preferred: row.preferred,
    notificationPreferred: row.notification_preferred,
    visibility: row.visibility,
  };
}

function mapConsent(row: ConsentRow): PersonConsent {
  return {
    id: row.id,
    personId: row.person_id,
    type: row.consent_type,
    status: row.status,
    granted: row.granted,
    visibility: row.visibility,
    obtainedAt: row.obtained_at,
    revokedAt: row.revoked_at,
  };
}

export class PersonContactRepository {
  private readonly client: ReturnType<typeof getSupabaseClient>;
  private readonly people: CensusPersonRepository;

  constructor(client: ReturnType<typeof getSupabaseClient>) {
    this.client = client;
    this.people = new CensusPersonRepository(client);
  }

  async listPersonContacts(personId: string): Promise<PersonContact[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("person_contacts")
      .select("id,person_id,contact_type,value,label,preferred,notification_preferred,visibility")
      .eq("person_id", personId)
      .is("archived_at", null)
      .order("created_at", { ascending: true });
    dataError("list_contacts", error);
    return ((data ?? []) as ContactRow[]).map(mapContact);
  }

  async listPersonConsents(personId: string): Promise<PersonConsent[]> {
    const { data, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .from("consent_records")
      .select("id,person_id,consent_type,status,granted,visibility,obtained_at,revoked_at")
      .eq("person_id", personId)
      .is("revoked_at", null)
      .order("obtained_at", { ascending: false });
    dataError("list_consents", error);
    return ((data ?? []) as ConsentRow[]).map(mapConsent);
  }

  async loadPersonBundle(personId: string): Promise<PersonContactBundle | null> {
    const [person, contacts, consents] = await Promise.all([
      this.people.getPersonById(personId),
      this.listPersonContacts(personId),
      this.listPersonConsents(personId),
    ]);
    return person ? { person, contacts, consents } : null;
  }

  async savePersonBundle(
    draft: CensusPersonDraft,
    contacts: PersonContact[],
    consents: PersonConsent[],
  ): Promise<PersonContactBundle> {
    const { data: personId, error } = await this.client
      .schema(PITIKORANA_DB_SCHEMA)
      .rpc("save_census_person_bundle", {
        p_person_id: draft.id ?? null,
        p_person: censusPersonDraftToRow(draft),
        p_contacts: contacts.map((contact) => ({
          contact_type: contact.type,
          value: contact.value,
          label: contact.label || null,
          preferred: contact.preferred,
          notification_preferred: contact.notificationPreferred,
          visibility: contact.visibility,
        })),
        p_consents: consents.map((consent) => ({
          consent_type: consent.type,
          status: consent.status,
          visibility: consent.visibility,
        })),
      });
    dataError("save_bundle", error);
    const saved = await this.loadPersonBundle(String(personId));
    if (!saved) throw new Error("person_contacts_save_read_failed");
    return saved;
  }
}

let singleton: PersonContactRepository | null = null;

export function getPersonContactRepository(): PersonContactRepository {
  if (!singleton) singleton = new PersonContactRepository(getSupabaseClient());
  return singleton;
}
