import type { LegacyPersonFixture as Person } from "./domain-types";

export type GenderValue = "" | "male" | "female";
export type FamilyLinkKind = "father" | "mother" | "spouse" | "child" | "sibling";
export type SharedParentsValue = "" | "both" | "father" | "mother" | "unknown";

export type FamilyLinkRecord = {
  id: string;
  personId?: string;
  source: "existing" | "provisional";
  familyName: string;
  givenName: string;
  sex: GenderValue;
  birthYear: string;
  otherParent?: string;
  lifeStatus?: "" | "living" | "dead";
  deathDate?: string;
  deathYear?: string;
  sharedParents?: SharedParentsValue;
  sourceDescription?: string;
  informantPersonId?: string;
  possibleDuplicate: boolean;
};

export function normalizeGenderValue(value: unknown): GenderValue {
  if (value === "male" || value === "Lahy" || value === "Homme") return "male";
  if (value === "female" || value === "Vavy" || value === "Femme") return "female";
  return "";
}

export function isEligibleForFamilyLink(kind: FamilyLinkKind, sex: GenderValue): boolean {
  if (kind === "mother") return sex !== "male";
  if (kind === "father") return sex !== "female";
  return true;
}

export function normalizeFamilySearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

function searchablePerson(person: Person): string {
  return normalizeFamilySearch([
    person.familyName,
    person.givenName,
    person.usageName,
    ...person.aliases,
    person.taranaka,
    person.sampana,
    person.parents,
    person.spouse,
    person.birth,
  ].join(" "));
}

export function searchFamilyCandidates(people: Person[], query: string): Person[] {
  const normalized = normalizeFamilySearch(query);
  if (!normalized) return [];
  const tokens = normalized.split(" ").filter(Boolean);
  return people.filter((person) => {
    const haystack = searchablePerson(person);
    return tokens.every((token) => haystack.includes(token));
  });
}

export function duplicateCandidates(
  people: Person[],
  input: Pick<FamilyLinkRecord, "familyName" | "givenName" | "birthYear">,
): { exact: Person[]; possible: Person[] } {
  const fullName = normalizeFamilySearch(`${input.familyName} ${input.givenName}`);
  if (!fullName) return { exact: [], possible: [] };
  const reverseName = normalizeFamilySearch(`${input.givenName} ${input.familyName}`);
  const birthYear = input.birthYear.trim();
  const nameMatches = people.filter((person) => {
    const candidate = searchablePerson(person);
    return candidate.includes(fullName) || candidate.includes(reverseName);
  });
  const exact = nameMatches.filter((person) => {
    const personName = normalizeFamilySearch(`${person.familyName} ${person.givenName}`);
    const sameName = personName === fullName || personName === reverseName;
    const sameYear = !birthYear || person.birth.includes(birthYear);
    return sameName && sameYear;
  });
  return { exact, possible: nameMatches.filter((person) => !exact.includes(person)) };
}

export function parseFamilyLinks(value: string): FamilyLinkRecord[] {
  if (!value) return [];
  try {
    const parsed = JSON.parse(value) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed.flatMap((entry): FamilyLinkRecord[] => {
      if (!entry || typeof entry !== "object") return [];
      const record = entry as Partial<FamilyLinkRecord>;
      if (!record.id || !record.familyName) return [];
      return [{
        id: record.id,
        personId: record.personId,
        source: record.source === "existing" ? "existing" : "provisional",
        familyName: record.familyName,
        givenName: record.givenName ?? "",
        sex: normalizeGenderValue(record.sex),
        birthYear: record.birthYear ?? "",
        otherParent: record.otherParent ?? "",
        lifeStatus: record.lifeStatus === "living" || record.lifeStatus === "dead" ? record.lifeStatus : "",
        deathDate: record.lifeStatus === "dead" ? record.deathDate ?? "" : "",
        deathYear: record.lifeStatus === "dead" && !record.deathDate ? record.deathYear ?? "" : "",
        sharedParents: ["both", "father", "mother", "unknown"].includes(record.sharedParents ?? "")
          ? record.sharedParents
          : "",
        sourceDescription: record.sourceDescription ?? "",
        informantPersonId: record.informantPersonId ?? "",
        possibleDuplicate: Boolean(record.possibleDuplicate),
      }];
    });
  } catch {
    return [{
      id: "legacy-family-link",
      source: "provisional",
      familyName: value.trim(),
      givenName: "",
      sex: "",
      birthYear: "",
      possibleDuplicate: false,
    }];
  }
}

export function serializeFamilyLinks(records: FamilyLinkRecord[]): string {
  return records.length ? JSON.stringify(records) : "";
}
