import type { CensusPerson, CensusPersonDraft, CensusRecordStatus } from "./census-person-repository";
import { formatIsoDateToDisplay, parseDisplayDateToIso } from "./date-input.ts";

type EntryValues = Record<string, string>;

function splitIds(value: string | undefined): string[] {
  return value?.split(",").map((item) => item.trim()).filter(Boolean) ?? [];
}

function validUuid(value: string | undefined): string | null {
  return value && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
    ? value
    : null;
}

function parseFrenchDate(value: string | undefined): string | null {
  return parseDisplayDateToIso(value ?? "");
}

function formatFrenchDate(value: string | null): string {
  return formatIsoDateToDisplay(value);
}

export function entryValuesToCensusDraft(
  values: EntryValues,
  status: CensusRecordStatus,
  id?: string,
): CensusPersonDraft {
  const birthYear = /^\d{4}$/.test(values.birthYear?.trim() ?? "")
    ? Number(values.birthYear)
    : null;
  const deceased = values.lifeStatus === "dead";
  const deathDate = deceased ? parseFrenchDate(values.deathDate) : null;
  const deathYear = deceased && !deathDate && /^\d{4}$/.test(values.deathYear?.trim() ?? "")
    ? Number(values.deathYear)
    : null;
  return {
    id,
    familyName: values.familyName ?? "",
    givenName: values.givenName ?? "",
    usageName: values.usageName ?? "",
    alternateNames: splitIds(values.alternateNames),
    sex: values.sex === "male" || values.sex === "female" ? values.sex : "",
    lifeStatus: values.lifeStatus === "living"
      ? "living"
      : values.lifeStatus === "dead"
        ? "deceased"
        : values.lifeStatus === "confirm"
          ? "unknown"
          : "",
    deathDate,
    deathYear,
    birthDate: parseFrenchDate(values.birthDate),
    birthYear,
    birthPlace: values.placeOfBirth ?? "",
    currentAddress: values.address ?? "",
    currentCity: values.city ?? "",
    currentRegion: values.region ?? "",
    currentCountry: values.country ?? "",
    razambeId: values.razambeIdentificationStatus === "known" ? validUuid(values.razambe) : null,
    taranakaId: values.taranakaIdentificationStatus === "known" ? validUuid(values.taranaka) : null,
    sampanaId: values.taranakaIdentificationStatus === "known" ? validUuid(values.sampana) : null,
    razambeIdentificationStatus: values.razambeIdentificationStatus === "known" ? "known" : values.razambeIdentificationStatus === "to_identify" ? "to_identify" : "",
    taranakaIdentificationStatus: values.taranakaIdentificationStatus === "known" ? "known" : values.taranakaIdentificationStatus === "to_identify" ? "to_identify" : "",
    paternalGrandfather: values.paternalGrandfather ?? "",
    paternalGrandmother: values.paternalGrandmother ?? "",
    maternalGrandfather: values.maternalGrandfather ?? "",
    maternalGrandmother: values.maternalGrandmother ?? "",
    originVillage: values.originVillage ?? "",
    confirmingPerson: values.confirmingPerson ?? "",
    ancestryPreferredContact: values.preferredContact ?? "",
    ancestryPhone: values.phone ?? "",
    ancestryWhatsapp: values.whatsapp ?? "",
    ancestryEmail: values.email ?? "",
    activityIds: splitIds(values.currentActivity),
    activityDomainIds: splitIds(values.activityDomain),
    skillIds: splitIds(values.skills),
    shareableSkillIds: splitIds(values.shareableSkills),
    interestIds: splitIds(values.interests),
    status,
  };
}

export function censusPersonToEntryValues(person: CensusPerson): EntryValues {
  return {
    familyName: person.familyName,
    givenName: person.givenName,
    usageName: person.usageName,
    alternateNames: person.alternateNames.join(", "),
    sex: person.sex,
    lifeStatus: person.lifeStatus === "deceased"
      ? "dead"
      : person.lifeStatus === "unknown"
        ? "confirm"
        : person.lifeStatus,
    deathDate: person.lifeStatus === "deceased" ? formatFrenchDate(person.deathDate) : "",
    deathYear: person.lifeStatus === "deceased" && !person.deathDate && person.deathYear
      ? String(person.deathYear)
      : "",
    birthDate: formatFrenchDate(person.birthDate),
    birthYear: person.birthYear ? String(person.birthYear) : "",
    placeOfBirth: person.birthPlace,
    address: person.currentAddress,
    city: person.currentCity,
    region: person.currentRegion,
    country: person.currentCountry,
    razambe: person.razambeId ?? "",
    taranaka: person.taranakaId ?? "",
    sampana: person.sampanaId ?? "",
    razambeIdentificationStatus: person.razambeIdentificationStatus,
    taranakaIdentificationStatus: person.taranakaIdentificationStatus,
    paternalGrandfather: person.paternalGrandfather,
    paternalGrandmother: person.paternalGrandmother,
    maternalGrandfather: person.maternalGrandfather,
    maternalGrandmother: person.maternalGrandmother,
    originVillage: person.originVillage,
    confirmingPerson: person.confirmingPerson,
    preferredContact: person.ancestryPreferredContact ?? "",
    phone: person.ancestryPhone ?? "",
    whatsapp: person.ancestryWhatsapp ?? "",
    email: person.ancestryEmail ?? "",
    currentActivity: person.activityIds.join(", "),
    activityDomain: person.activityDomainIds.join(", "),
    skills: person.skillIds.join(", "),
    shareableSkills: person.shareableSkillIds.join(", "),
    interests: person.interestIds.join(", "),
  };
}

export const censusPersonMappingHelpers = {
  splitIds,
  validUuid,
  parseFrenchDate,
  formatFrenchDate,
};
