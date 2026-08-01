import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { people } from "../app/data.ts";
import {
  duplicateCandidates,
  isEligibleForFamilyLink,
  normalizeGenderValue,
  parseFamilyLinks,
  searchFamilyCandidates,
  serializeFamilyLinks,
} from "../src/lib/family-links.ts";

const child = {
  id: "child-1",
  source: "provisional",
  familyName: "RASOA",
  givenName: "Fara",
  sex: "female",
  birthYear: "1990",
  otherParent: "RAKOTO Solo",
  lifeStatus: "living",
  possibleDuplicate: false,
};

test("conserve plusieurs enfants dans le même brouillon partagé", () => {
  const value = serializeFamilyLinks([
    child,
    { ...child, id: "child-2", familyName: "RAKOTO", givenName: "Lalao" },
  ]);
  const records = parseFamilyLinks(value);
  assert.equal(records.length, 2);
  assert.equal(records[1].givenName, "Lalao");
});

test("conserve les parents communs d’un frère ou d’une sœur", () => {
  const value = serializeFamilyLinks([{ ...child, id: "sibling-1", sharedParents: "both" }]);
  assert.equal(parseFamilyLinks(value)[0].sharedParents, "both");
});

test("conserve les cas de demi-fratrie côté père et côté mère", () => {
  const value = serializeFamilyLinks([
    { ...child, id: "sibling-father", sharedParents: "father" },
    { ...child, id: "sibling-mother", sharedParents: "mother" },
  ]);
  assert.deepEqual(parseFamilyLinks(value).map((record) => record.sharedParents), ["father", "mother"]);
});

test("retire une personne du formulaire sans modifier les autres", () => {
  const records = [child, { ...child, id: "child-2" }];
  const next = records.filter((record) => record.id !== "child-1");
  assert.deepEqual(parseFamilyLinks(serializeFamilyLinks(next)).map((record) => record.id), ["child-2"]);
});

test("recherche une personne par nom, prénom, autre nom, structure, parents ou année", () => {
  for (const query of ["Honoré", "honore", "Dada Honoré", "HONORÉ sy Fara", "RAZAFY Lalao", "1942"]) {
    assert.ok(searchFamilyCandidates(people, query).some((person) => person.id === "demo-004"), query);
  }
});

test("détecte une fiche identique avant une création provisoire", () => {
  const result = duplicateCandidates(people, { familyName: "RAKOTO", givenName: "Honore", birthYear: "1942" });
  assert.equal(result.exact[0]?.id, "demo-004");
});

test("lit les anciennes valeurs de sexe comme non renseignées", () => {
  for (const value of ["unknown", "to_confirm", "pending", "À confirmer", "Mbola hohamarinina", null]) {
    assert.equal(normalizeGenderValue(value), "");
  }
  assert.equal(normalizeGenderValue("Lahy"), "male");
  assert.equal(normalizeGenderValue("Vavy"), "female");
});

test("propose Honimahery comme mère et exclut un homme de ce rôle", () => {
  assert.equal(isEligibleForFamilyLink("mother", "female"), true);
  assert.equal(isEligibleForFamilyLink("mother", "male"), false);
  assert.equal(isEligibleForFamilyLink("mother", ""), true);
});

test("propose un homme comme père sans exclure une fiche au sexe non renseigné", () => {
  assert.equal(isEligibleForFamilyLink("father", "male"), true);
  assert.equal(isEligibleForFamilyLink("father", "female"), false);
  assert.equal(isEligibleForFamilyLink("father", ""), true);
});

test("un homme rattaché comme Razambe reste éligible comme père et comme frère", () => {
  assert.equal(isEligibleForFamilyLink("father", "male"), true);
  assert.equal(isEligibleForFamilyLink("sibling", "male"), true);
});

test("les deux modes réutilisent le même composant et les mêmes clés familiales", async () => {
  const source = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  assert.equal((source.match(/<FamilyFields \{\.\.\.props\} \/>/g) ?? []).length, 2);
  assert.match(source, /value=\{values\.childrenForAttachment \?\? ""\}/);
  assert.match(source, /value=\{values\.siblingsForAttachment \?\? ""\}/);
});

test("les liens facultatifs ne font pas partie des champs obligatoires", async () => {
  const source = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  const identityRequired = source.match(/const identityRequired = \[([^\]]+)\]/)?.[1] ?? "";
  assert.doesNotMatch(identityRequired, /childrenForAttachment|siblingsForAttachment|placeOfBirth/);
});

test("aucun sélecteur de sexe ne propose l’ancienne option à confirmer", async () => {
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  const component = await readFile(new URL("../app/components/family-link-editor.tsx", import.meta.url), "utf8");
  const translations = await readFile(new URL("../app/i18n.ts", import.meta.url), "utf8");
  assert.doesNotMatch(`${app}\n${component}\n${translations}`, /sexUnknown/);
  const sexSelectors = app.match(/<SelectField label=\{t\.sex\}[^\n]+/g) ?? [];
  assert.ok(sexSelectors.length > 0);
  assert.ok(sexSelectors.every((selector) => !selector.includes("option.confirm")));
  assert.doesNotMatch(component, /value="confirm"/);
});

test("le lieu de naissance et le domicile actuel utilisent des clés distinctes", async () => {
  const source = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  const translations = await readFile(new URL("../app/i18n.ts", import.meta.url), "utf8");
  assert.match(source, /"placeOfBirth"/);
  assert.match(source, /"address"/);
  assert.match(translations, /placeOfBirth: "Lieu de naissance"/);
  assert.match(translations, /addressDistrict: "Adresse \/ quartier \/ fokontany du domicile actuel"/);
});
