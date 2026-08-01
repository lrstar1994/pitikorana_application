export type SearchablePerson = {
  name: string;
  familyName?: string;
  givenName?: string;
  usageName?: string;
  aliases?: string[];
  phone?: string;
};

export function normalizePersonSearch(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLocaleLowerCase()
    .trim()
    .replace(/\s+/g, " ");
}

export function matchesPersonSearch(person: SearchablePerson, query: string): boolean {
  const normalizedQuery = normalizePersonSearch(query);
  if (!normalizedQuery) return true;

  const searchableText = normalizePersonSearch([
    person.name,
    person.familyName,
    person.givenName,
    person.usageName,
    ...(person.aliases ?? []),
    person.phone,
  ].filter(Boolean).join(" "));

  return normalizedQuery.split(" ").every((token) => searchableText.includes(token));
}

export function searchPeople<T extends SearchablePerson>(people: T[], query: string): T[] {
  return people.filter((person) => matchesPersonSearch(person, query));
}
