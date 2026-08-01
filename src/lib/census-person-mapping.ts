import type { CensusPerson, CensusPersonDraft, CensusRecordStatus } from "./census-person-repository";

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
  if (!value) return null;
  const match = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value.trim());
  if (!match) return null;
  const [, day, month, year] = match;
  const date = new Date(`${year}-${month}-${day}T00:00:00Z`);
  if (
    Number.isNaN(date.valueOf())
    || date.getUTCFullYear() !== Number(year)
    || date.getUTCMonth() + 1 !== Number(month)
    || date.getUTCDate() !== Number(day)
  ) return null;
  return `${year}-${month}-${day}`;
}

function formatFrenchDate(value: string | null): string {
  if (!value) return "";
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  return match ? `${match[3]}/${match[2]}/${match[1]}` : "";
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
    razambeId: validUuid(values.razambe),
    taranakaId: validUuid(values.taranaka),
    sampanaId: validUuid(values.sampana),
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
