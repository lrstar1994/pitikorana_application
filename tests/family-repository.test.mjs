import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import {
  FamilyRepository,
  entryValuesToFamilyPayload,
  familyBundleToEntryValues,
  mergePersistedFamilyValues,
} from "../src/lib/family-repository.ts";
import { entryValuesToCensusDraft } from "../src/lib/census-person-mapping.ts";
import { parseFamilyLinks, serializeFamilyLinks } from "../src/lib/family-links.ts";

const UUID = {
  person: "10000000-0000-4000-8000-000000000001",
  father: "10000000-0000-4000-8000-000000000002",
  mother: "10000000-0000-4000-8000-000000000003",
  spouse: "10000000-0000-4000-8000-000000000004",
  child: "10000000-0000-4000-8000-000000000005",
  sibling: "10000000-0000-4000-8000-000000000006",
  razambe: "20000000-0000-4000-8000-000000000001",
  taranaka: "20000000-0000-4000-8000-000000000002",
  sampana: "20000000-0000-4000-8000-000000000003",
};

const link = (overrides = {}) => ({
  id: "link-1",
  personId: UUID.child,
  source: "existing",
  familyName: "RAKOTO",
  givenName: "Lalao",
  sex: "female",
  birthYear: "2001",
  lifeStatus: "living",
  possibleDuplicate: false,
  ...overrides,
});

const encoded = (records) => serializeFamilyLinks(records);
const manyLinks = (count, prefix = "relative") => Array.from({ length: count }, (_, index) => link({
  id: `${prefix}-${index + 1}`,
  personId: `30000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`,
  familyName: index >= 3 ? "RASOAMANANA" : "RAVAOALISOA",
  givenName: `Personne ${index + 1}`,
}));

test("persiste la sélection Razambe", () => {
  assert.equal(entryValuesToFamilyPayload({ razambeIdentificationStatus: "known", razambe: UUID.razambe }).razambe_id, UUID.razambe);
});

test("persiste la cascade Taranaka", () => {
  assert.equal(entryValuesToFamilyPayload({ razambeIdentificationStatus: "known", taranakaIdentificationStatus: "known", razambe: UUID.razambe, taranaka: UUID.taranaka }).taranaka_id, UUID.taranaka);
});

test("persiste la cascade Sampana", () => {
  assert.equal(entryValuesToFamilyPayload({ taranakaIdentificationStatus: "known", sampana: UUID.sampana }).sampana_id, UUID.sampana);
});

test("mappe un père existant vers une relation parent", () => {
  const payload = entryValuesToFamilyPayload({ father: encoded([link({ personId: UUID.father })]) });
  assert.equal(payload.relationships[0].direction, "parent");
  assert.equal(payload.relationships[0].context.role, "father");
  assert.equal(payload.relationships[0].related_person_id, UUID.father);
});

test("prépare un père provisoire sans nom texte isolé", () => {
  const payload = entryValuesToFamilyPayload({ father: encoded([link({ personId: undefined, source: "provisional" })]) });
  assert.equal(payload.relationships[0].related_person_id, null);
  assert.equal(payload.relationships[0].provisional_person.family_name, "RAKOTO");
});

test("une personne provisoire décédée conserve une date exacte ou une année seule", () => {
  const exact = entryValuesToFamilyPayload({ father: encoded([link({
    personId: undefined,
    source: "provisional",
    lifeStatus: "dead",
    deathDate: "12/03/1998",
  })]) }).relationships[0].provisional_person;
  assert.equal(exact.death_date, "1998-03-12");
  assert.equal(exact.death_year, null);

  const yearOnly = entryValuesToFamilyPayload({ childrenForAttachment: encoded([link({
    personId: undefined,
    source: "provisional",
    lifeStatus: "dead",
    deathDate: "",
    deathYear: "1998",
  })]) }).relationships[0].provisional_person;
  assert.equal(yearOnly.death_date, null);
  assert.equal(yearOnly.death_year, 1998);
});

test("mappe une mère existante", () => {
  const payload = entryValuesToFamilyPayload({ mother: encoded([link({ personId: UUID.mother })]) });
  assert.equal(payload.relationships[0].context.role, "mother");
});

test("Sacha conserve l'UUID de Honimahery de la sélection au reload comme mère", () => {
  const honimahery = link({
    personId: UUID.mother,
    familyName: "RANDRIANARISON",
    givenName: "HONIMAHERY JOELLE",
    sex: "female",
  });
  const formState = encoded([honimahery]);
  assert.equal(parseFamilyLinks(formState)[0].personId, UUID.mother);

  const payload = entryValuesToFamilyPayload({ mother: formState });
  assert.equal(payload.relationships[0].direction, "parent");
  assert.equal(payload.relationships[0].context.role, "mother");
  assert.equal(payload.relationships[0].related_person_id, UUID.mother);
  assert.equal(payload.relationships[0].provisional_person, null);

  const reloaded = familyBundleToEntryValues({
    razambeId: null,
    taranakaId: null,
    sampanaId: null,
    father: [],
    mother: [honimahery],
    spouse: [],
    children: [],
    siblings: [],
    statuses: ["pending"],
  });
  assert.equal(parseFamilyLinks(reloaded.mother)[0].personId, UUID.mother);
  assert.equal(parseFamilyLinks(reloaded.mother)[0].givenName, "HONIMAHERY JOELLE");
});

test("mappe un conjoint existant", () => {
  const payload = entryValuesToFamilyPayload({ spouse: encoded([link({ personId: UUID.spouse })]) });
  assert.equal(payload.relationships[0].direction, "spouse");
  assert.equal(payload.relationships[0].related_person_id, UUID.spouse);
  assert.equal(payload.relationships[0].provisional_person, null);
});

test("mappe un enfant existant dans le sens enfant", () => {
  const payload = entryValuesToFamilyPayload({ childrenForAttachment: encoded([link()]) });
  assert.equal(payload.relationships[0].direction, "child");
  assert.equal(payload.relationships[0].related_person_id, UUID.child);
  assert.equal(payload.relationships[0].provisional_person, null);
});

test("Honimahery rattache Sacha comme enfant sans recréer sa fiche", () => {
  const sacha = link({
    personId: UUID.person,
    familyName: "RADERT",
    givenName: "Sacha",
    sex: "male",
  });
  const payload = entryValuesToFamilyPayload({ childrenForAttachment: encoded([sacha]) });
  assert.equal(payload.relationships[0].direction, "child");
  assert.equal(payload.relationships[0].related_person_id, UUID.person);
  assert.equal(payload.relationships[0].provisional_person, null);
});

test("prépare un enfant provisoire", () => {
  const payload = entryValuesToFamilyPayload({ childrenForAttachment: encoded([link({ personId: undefined, source: "provisional" })]) });
  assert.equal(payload.relationships[0].provisional_person.birth_year, 2001);
  assert.equal(payload.relationships[0].provisional_person.life_status, "living");
});

test("conserve plusieurs enfants", () => {
  const payload = entryValuesToFamilyPayload({
    childrenForAttachment: encoded([link(), link({ id: "link-2", personId: UUID.sibling })]),
  });
  assert.equal(payload.relationships.length, 2);
});

for (const siblingCount of [1, 3, 10]) {
  test(`conserve ${siblingCount} frère(s) ou sœur(s) dans le payload et au reload`, () => {
    const siblings = manyLinks(siblingCount, "sibling");
    const payload = entryValuesToFamilyPayload({ siblingsForAttachment: encoded(siblings) });
    assert.equal(payload.relationships.length, siblingCount);
    assert.deepEqual(
      payload.relationships.map((relationship) => relationship.related_person_id),
      siblings.map((sibling) => sibling.personId),
    );
    const reloaded = familyBundleToEntryValues({
      razambeId: null,
      taranakaId: null,
      sampanaId: null,
      father: [],
      mother: [],
      spouse: [],
      children: [],
      siblings,
      statuses: siblings.map(() => "pending"),
    });
    assert.equal(parseFamilyLinks(reloaded.siblingsForAttachment).length, siblingCount);
  });
}

test("conserve dix enfants dans le payload et au reload", () => {
  const children = manyLinks(10, "child");
  const payload = entryValuesToFamilyPayload({ childrenForAttachment: encoded(children) });
  assert.equal(payload.relationships.length, 10);
  assert.ok(payload.relationships.every((relationship) => relationship.direction === "child"));
  const reloaded = familyBundleToEntryValues({
    razambeId: null,
    taranakaId: null,
    sampanaId: null,
    father: [],
    mother: [],
    spouse: [],
    children,
    siblings: [],
    statuses: children.map(() => "pending"),
  });
  assert.equal(parseFamilyLinks(reloaded.childrenForAttachment).length, 10);
});

test("une ancienne autosauvegarde ne remplace pas dix frères et sœurs par les trois premiers", () => {
  const current = { siblingsForAttachment: encoded(manyLinks(10, "current-sibling")) };
  const stale = { siblingsForAttachment: encoded(manyLinks(3, "stale-sibling")) };
  const merged = mergePersistedFamilyValues(current, stale, 4, 5);
  assert.equal(parseFamilyLinks(merged.siblingsForAttachment).length, 10);
  assert.equal(merged, current);
});

test("la relecture distante remplace l'état seulement sans modification familiale plus récente", () => {
  const current = { siblingsForAttachment: encoded(manyLinks(10, "current-sibling")) };
  const persisted = { siblingsForAttachment: encoded(manyLinks(10, "persisted-sibling")) };
  const merged = mergePersistedFamilyValues(current, persisted, 5, 5);
  assert.equal(parseFamilyLinks(merged.siblingsForAttachment).length, 10);
  assert.equal(merged.siblingsForAttachment, persisted.siblingsForAttachment);
});

test("conserve la fratrie avec mêmes père et mère", () => {
  const payload = entryValuesToFamilyPayload({
    siblingsForAttachment: encoded([link({ personId: UUID.sibling, sharedParents: "both" })]),
  });
  assert.equal(payload.relationships[0].context.shared_parents, "both");
});

test("Jhon Annie rattache Honimahery comme sœur et conserve le choix des parents", () => {
  const honimahery = link({
    personId: UUID.mother,
    familyName: "RANDRIANARISON",
    givenName: "HONIMAHERY JOELLE",
    sex: "female",
    sharedParents: "both",
  });
  const payload = entryValuesToFamilyPayload({ siblingsForAttachment: encoded([honimahery]) });
  assert.equal(payload.relationships[0].direction, "sibling");
  assert.equal(payload.relationships[0].related_person_id, UUID.mother);
  assert.equal(payload.relationships[0].provisional_person, null);
  assert.equal(payload.relationships[0].context.shared_parents, "both");
});

test("conserve la demi-fratrie côté père", () => {
  const payload = entryValuesToFamilyPayload({
    siblingsForAttachment: encoded([link({ sharedParents: "father" })]),
  });
  assert.equal(payload.relationships[0].context.shared_parents, "father");
});

test("conserve la demi-fratrie côté mère", () => {
  const payload = entryValuesToFamilyPayload({
    siblingsForAttachment: encoded([link({ sharedParents: "mother" })]),
  });
  assert.equal(payload.relationships[0].context.shared_parents, "mother");
});

test("transmet le signalement de doublon à la fiche provisoire", () => {
  const payload = entryValuesToFamilyPayload({
    childrenForAttachment: encoded([link({ personId: undefined, possibleDuplicate: true })]),
  });
  assert.equal(payload.relationships[0].provisional_person.possible_duplicate, true);
});

test("transmet la source de la relation", () => {
  const payload = entryValuesToFamilyPayload({
    father: encoded([link({ sourceDescription: "Déclaration de la personne" })]),
  });
  assert.equal(payload.relationships[0].source, "Déclaration de la personne");
});

test("utilise la personne pouvant confirmer comme source minimale", () => {
  const payload = entryValuesToFamilyPayload({
    confirmingPerson: "RASOA Fara",
    father: encoded([link({ sourceDescription: "" })]),
  });
  assert.match(payload.relationships[0].source, /RASOA Fara/);
});

test("restaure les mêmes liens dans les deux modes", () => {
  const values = familyBundleToEntryValues({
    razambeId: UUID.razambe,
    taranakaId: UUID.taranaka,
    sampanaId: UUID.sampana,
    father: [link({ personId: UUID.father })],
    mother: [link({ personId: UUID.mother })],
    spouse: [link({ personId: UUID.spouse })],
    children: [link()],
    siblings: [link({ personId: UUID.sibling, sharedParents: "both" })],
    statuses: ["pending"],
  });
  assert.equal(parseFamilyLinks(values.father)[0].personId, UUID.father);
  assert.equal(parseFamilyLinks(values.mother)[0].personId, UUID.mother);
  assert.equal(parseFamilyLinks(values.spouse)[0].personId, UUID.spouse);
  assert.equal(parseFamilyLinks(values.childrenForAttachment)[0].personId, UUID.child);
  assert.equal(parseFamilyLinks(values.siblingsForAttachment)[0].personId, UUID.sibling);
  assert.equal(parseFamilyLinks(values.siblingsForAttachment)[0].sharedParents, "both");
});

test("une erreur Supabase conserve le payload existant et ne produit aucun faux succès", async () => {
  let capturedFamily = null;
  const client = {
    schema() { return this; },
    async rpc(name, parameters) {
      assert.equal(name, "save_census_person_family_bundle");
      capturedFamily = parameters.p_family;
      return { data: null, error: { message: "rls denied" } };
    },
  };
  const values = {
    familyName: "RADERT",
    givenName: "Sacha",
    mother: encoded([link({
      personId: UUID.mother,
      familyName: "RANDRIANARISON",
      givenName: "HONIMAHERY JOELLE",
      sex: "female",
    })]),
  };
  const draft = entryValuesToCensusDraft(values, "draft", UUID.person);

  await assert.rejects(
    new FamilyRepository(client).savePersonFamilyBundle(draft, [], [], values),
    /family_save_bundle_failed/,
  );
  assert.equal(capturedFamily.relationships[0].related_person_id, UUID.mother);
  assert.equal(parseFamilyLinks(values.mother)[0].personId, UUID.mother);
});

test("la migration crée les fiches provisoires comme brouillons à vérifier", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310002_family_relationships.sql", import.meta.url), "utf8");
  assert.match(sql, /is_provisional[\s\S]*'draft'[\s\S]*true/);
  assert.match(sql, /'pending_absent_person'/);
});

test("la RPC ne crée une fiche familiale que lorsque related_person_id est nul", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310002_family_relationships.sql", import.meta.url), "utf8");
  assert.match(
    sql,
    /v_related_id\s*:=\s*nullif\(v_relation\s*->>\s*'related_person_id',[\s\S]*?if v_related_id is null then[\s\S]*?create_provisional_family_person/,
  );
});

test("toute nouvelle relation est pending", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310002_family_relationships.sql", import.meta.url), "utf8");
  assert.match(sql, /insert into pitikorana\.person_relationships[\s\S]*'pending'/);
});

test("une relation vérifiée n'est pas écrasée", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310002_family_relationships.sql", import.meta.url), "utf8");
  assert.match(sql, /validation_status <> 'verified'/);
});

test("la sauvegarde personne contacts consentements famille est transactionnelle", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310002_family_relationships.sql", import.meta.url), "utf8");
  assert.match(sql, /save_census_person_family_bundle[\s\S]*save_census_person_bundle[\s\S]*save_person_family_links/);
});

test("la recherche Supabase accepte les filtres généalogiques", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310002_family_relationships.sql", import.meta.url), "utf8");
  assert.match(sql, /search_family_people_ids/);
  assert.match(sql, /p_razambe_id[\s\S]*p_taranaka_id[\s\S]*p_sampana_id/);
});

test("le correctif recherche les noms Razambe, Taranaka et Sampana sans contourner RLS", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/202607310010_expand_people_search_family_references.sql", import.meta.url),
    "utf8",
  );
  const manual = await readFile(
    new URL("../outputs/202607310010_expand_people_search_family_references_MANUAL_READY.sql", import.meta.url),
    "utf8",
  );
  assert.equal(manual, migration);
  assert.match(migration, /family_reference_nodes node/);
  assert.match(migration, /node\.id in \(person\.razambe_id, person\.taranaka_id, person\.sampana_id\)/);
  assert.match(migration, /person_family_nodes person_node[\s\S]*person_node\.archived_at is null/);
  assert.equal((migration.match(/security invoker/g) ?? []).length, 2);
  assert.doesNotMatch(migration, /security definer/i);
  assert.match(migration, /from PUBLIC, anon/);
  assert.match(migration, /to authenticated/);
});

test("recherche globale et familiale partagent normalisation, champs et rattachements", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/202607310010_expand_people_search_family_references.sql", import.meta.url),
    "utf8",
  );
  const functions = migration.split(/create or replace function pitikorana\.search_(?:census|family)_people_ids/).slice(1);
  assert.equal(functions.length, 2);
  for (const sql of functions) {
    assert.match(sql, /normalize_people_search\(p_query\)/);
    assert.match(sql, /person\.family_name/);
    assert.match(sql, /person\.given_names/);
    assert.match(sql, /person\.usage_name/);
    assert.match(sql, /person\.calling_name/);
    assert.match(sql, /person\.alternate_names/);
    assert.match(sql, /family_reference_nodes node/);
    assert.match(sql, /security invoker/);
  }
});

test("aucune limite ne tronque frères, sœurs ou enfants dans la chaîne familiale", async () => {
  const editor = await readFile(new URL("../app/components/family-link-editor.tsx", import.meta.url), "utf8");
  const repository = await readFile(new URL("../src/lib/family-repository.ts", import.meta.url), "utf8");
  const migration = await readFile(new URL("../supabase/migrations/202607310002_family_relationships.sql", import.meta.url), "utf8");
  const payloadSection = repository.match(/export function entryValuesToFamilyPayload[\s\S]*?export function familyBundleToEntryValues/)?.[0] ?? "";
  const loadSection = repository.match(/async loadFamilyBundle[\s\S]*?async savePersonFamilyBundle/)?.[0] ?? "";
  const saveSection = migration.match(/create or replace function pitikorana\.save_person_family_links[\s\S]*?create or replace function pitikorana\.save_census_person_family_bundle/)?.[0] ?? "";
  assert.doesNotMatch(editor, /records\.slice|results\.slice|max(?:imum)?Sibling|max(?:imum)?Child/i);
  assert.doesNotMatch(payloadSection, /\.slice\(|limit\s+/i);
  assert.doesNotMatch(loadSection, /\.slice\(|\.limit\(/i);
  assert.match(saveSection, /for v_relation in[\s\S]*jsonb_array_elements/);
  assert.doesNotMatch(saveSection, /exit when|array_length\([^)]*\)\s*>/i);
});

test("la recherche de rattachement utilise la source globale et conserve Honimahery incomplète", async () => {
  const calls = [];
  const honimahery = {
    id: UUID.mother,
    family_name: "RANDRIANARISON",
    given_names: "HONIMAHERY JOELLE",
    usage_name: null,
    alternate_names: [],
    sex: "female",
    birth_year: null,
    birth_date: null,
    life_status: "living",
    duplicate_status: "none",
    is_provisional: false,
    deleted_at: null,
    updated_at: "2026-07-31T12:00:00.000Z",
    razambe: null,
    taranaka: null,
    sampana: null,
  };
  const query = {
    select() { return this; },
    in(field, ids) {
      calls.push({ operation: "in", field, ids });
      return this;
    },
    is() { return this; },
    async order() { return { data: [honimahery], error: null }; },
  };
  const client = {
    schema(schema) {
      assert.equal(schema, "pitikorana");
      return this;
    },
    async rpc(name, parameters) {
      calls.push({ operation: "rpc", name, parameters });
      return { data: [{ person_id: honimahery.id }], error: null };
    },
    from(table) {
      assert.equal(table, "people");
      return query;
    },
  };

  const results = await new FamilyRepository(client).searchPeople({ query: "RANDRIANARISON" });

  assert.equal(calls[0].name, "search_census_people_ids");
  assert.equal(calls[0].parameters.p_query, "RANDRIANARISON");
  assert.equal(calls[0].parameters.p_limit, 50);
  assert.deepEqual(calls[1].ids, [honimahery.id]);
  assert.equal(results[0].familyName, "RANDRIANARISON");
  assert.equal(results[0].givenName, "HONIMAHERY JOELLE");
  assert.equal(results[0].sex, "female");
});

test("la recherche de rattachement ne lit que les identifiants autorisés par RLS", async () => {
  let peopleRead = false;
  const client = {
    schema() { return this; },
    async rpc() { return { data: [], error: null }; },
    from() {
      peopleRead = true;
      throw new Error("la table people ne doit pas être relue sans identifiant autorisé");
    },
  };

  assert.deepEqual(await new FamilyRepository(client).searchPeople({ query: "secret" }), []);
  assert.equal(peopleRead, false);
});

test("les modales de rattachement n'imposent plus le rattachement de la fiche courante", async () => {
  const source = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  const familyFields = source.match(/function FamilyFields[\s\S]*?function ProfileFields/)?.[0] ?? "";
  assert.match(familyFields, /getFamilyRepository\(\)\.searchPeople\(\{\s*query,\s*\}\)/);
  assert.doesNotMatch(familyFields, /razambeId:|taranakaId:|sampanaId:/);
});

test("la fratrie avec parents connus crée aussi des liens parent-enfant", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310002_family_relationships.sql", import.meta.url), "utf8");
  assert.match(sql, /shared_sibling_parents/);
});

test("le formulaire et le référentiel utilisent le repository Supabase", async () => {
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  assert.match(app, /getFamilyRepository\(\)\.savePersonFamilyBundle/);
  assert.match(app, /getFamilyRepository\(\)\.listReferenceNodes/);
  assert.match(app, /getFamilyRepository\(\)\.proposeReferenceNode/);
});

test("la sélection ferme la modal et la confirmation attend le succès distant", async () => {
  const editor = await readFile(new URL("../app/components/family-link-editor.tsx", import.meta.url), "utf8");
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  const translations = await readFile(new URL("../app/i18n.ts", import.meta.url), "utf8");
  assert.match(editor, /personId:\s*person\.id/);
  assert.match(editor, /saveRecords\(single \? \[nextRecord\][\s\S]*?close\(\)/);
  assert.match(app, /await getFamilyRepository\(\)\.savePersonFamilyBundle[\s\S]*?setFamilyLinkSaveState\("saved"\)/);
  assert.match(app, /catch \{[\s\S]*?setFamilyLinkSaveState\("error"\)/);
  assert.match(translations, /familyLinkSaved:\s*"Lien familial enregistré"/);
  assert.match(translations, /familyLinkSaveFailed:\s*"Impossible d’enregistrer le lien familial\. Le choix est conservé\."/);
});

test("les liens du formulaire ne recherchent plus dans les personnes démo", async () => {
  const editor = await readFile(new URL("../app/components/family-link-editor.tsx", import.meta.url), "utf8");
  assert.doesNotMatch(editor, /from "\.\.\/data"/);
  assert.match(editor, /searchPeople/);
});

test("la migration ne crée rien dans public et n'ouvre pas anon", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310002_family_relationships.sql", import.meta.url), "utf8");
  assert.doesNotMatch(sql, /create\s+(?:table|function|index)\s+public\./i);
  assert.doesNotMatch(sql, /using\s*\(\s*true\s*\)/i);
  assert.doesNotMatch(sql, /grant\s+.+\s+to\s+anon/i);
});

test("les RLS existantes gardent l'agent en pending et le validateur distinct", async () => {
  const rls = await readFile(new URL("../supabase/migrations/202607300002_auth_roles_rls.sql", import.meta.url), "utf8");
  assert.match(rls, /relationships_insert_agent[\s\S]*validation_status = 'pending'/);
  assert.match(rls, /relationships_update_validator[\s\S]*genealogy_validator/);
});

test("le RETURNING du lien suit bien l'INSERT et non l'appel de fonction", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310002_family_relationships.sql", import.meta.url), "utf8");
  assert.doesNotMatch(
    sql,
    /v_related_id\s*:=\s*pitikorana\.create_provisional_family_person\([^;]+\);\s*returning/i,
  );
  assert.match(
    sql,
    /insert into pitikorana\.person_relationships[\s\S]*?\)\s*returning\s+id\s+into\s+v_existing_id;/i,
  );
});
