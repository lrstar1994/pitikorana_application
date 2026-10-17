import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CensusPersonRepository } from "../src/lib/census-person-repository.ts";
import {
  censusPersonToEntryValues,
  entryValuesToCensusDraft,
} from "../src/lib/census-person-mapping.ts";

function createFakeSupabase() {
  const people = [];
  const references = [
    {
      id: "20000000-0000-0000-0000-000000000001",
      parent_id: null,
      node_type: "razambe",
      canonical_name: "RAZAMBE TEST",
      alternate_names: [],
      status: "verified",
    },
    {
      id: "20000000-0000-0000-0000-000000000002",
      parent_id: null,
      node_type: "razambe",
      canonical_name: "RASOAMANANA",
      alternate_names: ["Rasoamanana Razambe"],
      status: "verified",
    },
  ];
  let sequence = 0;
  let profileId = "10000000-0000-4000-8000-000000000001";
  let authorized = true;

  const joined = (row) => ({
    ...row,
    razambe: row.razambe_id
      ? { canonical_name: references.find((reference) => reference.id === row.razambe_id)?.canonical_name ?? "" }
      : null,
    taranaka: null,
    sampana: null,
  });

  const normalize = (value) => String(value ?? "")
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();

  function queryPeople() {
    const filters = [];
    let orderField = null;
    let ascending = true;
    let rowLimit = null;
    const evaluate = () => {
      let rows = people.filter((row) => filters.every((filter) => filter(row)));
      if (orderField) {
        rows = [...rows].sort((left, right) => {
          const result = String(left[orderField] ?? "").localeCompare(String(right[orderField] ?? ""));
          return ascending ? result : -result;
        });
      }
      if (rowLimit !== null) rows = rows.slice(0, rowLimit);
      return rows.map(joined);
    };
    return {
      eq(field, value) {
        filters.push((row) => row[field] === value);
        return this;
      },
      in(field, values) {
        filters.push((row) => values.includes(row[field]));
        return this;
      },
      is(field, value) {
        filters.push((row) => row[field] === value || (value === null && row[field] == null));
        return this;
      },
      order(field, options = {}) {
        orderField = field;
        ascending = options.ascending !== false;
        return this;
      },
      limit(value) {
        rowLimit = value;
        return this;
      },
      async maybeSingle() {
        return { data: evaluate()[0] ?? null, error: null };
      },
      then(resolve) {
        return Promise.resolve({ data: evaluate(), error: null }).then(resolve);
      },
    };
  }

  const api = {
    people,
    setProfileId(value) {
      profileId = value;
    },
    setAuthorized(value) {
      authorized = value;
    },
    schema(schemaName) {
      assert.equal(schemaName, "pitikorana");
      return this;
    },
    async rpc(name, parameters = {}) {
      if (name === "save_census_person") {
        if (!authorized) return { data: null, error: { message: "person_not_authorized" } };
        const now = new Date(2026, 6, 29, 12, sequence++).toISOString();
        if (parameters.p_person_id) {
          const index = people.findIndex((person) => person.id === parameters.p_person_id);
          if (index < 0) return { data: null, error: { message: "person_not_found" } };
          people[index] = {
            ...people[index],
            ...parameters.p_payload,
            created_by: people[index].created_by,
            updated_by: profileId,
            updated_at: now,
          };
          return { data: people[index].id, error: null };
        }
        const id = `30000000-0000-4000-8000-${String(sequence).padStart(12, "0")}`;
        people.push({
          id,
          ...parameters.p_payload,
          created_by: profileId,
          updated_by: profileId,
          created_at: now,
          updated_at: now,
          deleted_at: null,
        });
        return { data: id, error: null };
      }
      if (name === "search_census_people_ids") {
        const tokens = normalize(parameters.p_query).split(/\s+/).filter(Boolean);
        const matches = people
          .filter((person) => person.deleted_at == null)
          .filter((person) => parameters.p_birth_year == null
            || person.birth_year === parameters.p_birth_year
            || person.birth_date?.startsWith(`${parameters.p_birth_year}-`))
          .filter((person) => {
            const haystack = normalize([
              person.family_name,
              person.given_names,
              person.usage_name,
              ...(person.alternate_names ?? []),
              ...references
                .filter((reference) => [person.razambe_id, person.taranaka_id, person.sampana_id].includes(reference.id))
                .flatMap((reference) => [reference.canonical_name, ...(reference.alternate_names ?? [])]),
            ].join(" "));
            return tokens.every((token) => haystack.includes(token));
          })
          .sort((left, right) => right.updated_at.localeCompare(left.updated_at))
          .slice(0, parameters.p_limit);
        return { data: matches.map((person) => ({ person_id: person.id })), error: null };
      }
      if (name === "get_people_stats") {
        const active = people.filter((person) => person.deleted_at == null);
        return {
          data: [{
            total_count: active.length,
            draft_count: active.filter((person) => person.census_status === "draft").length,
            submitted_count: active.filter((person) => person.census_status === "submitted").length,
            validated_count: active.filter((person) => person.census_status === "validated").length,
          }],
          error: null,
        };
      }
      throw new Error(`Unexpected RPC ${name}`);
    },
    from(table) {
      if (table === "family_reference_nodes") {
        return {
          select() {
            return {
              in() {
                return {
                  async order() {
                    return { data: references, error: null };
                  },
                };
              },
            };
          },
        };
      }
      assert.equal(table, "people");
      return {
        select() {
          return queryPeople();
        },
      };
    },
  };
  return api;
}

const formValues = {
  familyName: "RAKOTO",
  givenName: "Honoré",
  sex: "male",
  lifeStatus: "living",
  birthDate: "12/05/1985",
  birthYear: "1985",
  placeOfBirth: "Falimanjaka",
  address: "Fokontany Test",
  city: "falimanjaka",
  region: "analamanga",
  country: "madagascar",
  razambeIdentificationStatus: "known",
  taranakaIdentificationStatus: "to_identify",
  razambe: "20000000-0000-0000-0000-000000000001",
  currentActivity: "activity.education.01, activity.trade.01",
  activityDomain: "domain.education, domain.trade",
  skills: "skill.education.01, skill.digital.03",
  shareableSkills: "skill.digital.03",
  interests: "interest.spiritual.01, interest.community.01",
};

test("crée, relit puis met à jour la même fiche sans doublon", async () => {
  const fake = createFakeSupabase();
  const repository = new CensusPersonRepository(fake);
  const created = await repository.createPerson(entryValuesToCensusDraft(formValues, "draft"));

  assert.match(created.id, /^[0-9a-f-]{36}$/);
  assert.equal(fake.people.length, 1);
  assert.equal(created.razambeName, "RAZAMBE TEST");
  assert.equal(created.createdBy, "10000000-0000-4000-8000-000000000001");
  assert.equal(created.updatedBy, created.createdBy);

  fake.setProfileId("10000000-0000-4000-8000-000000000002");
  const updated = await repository.updatePerson(created.id, {
    ...entryValuesToCensusDraft({ ...formValues, givenName: "Honoré Modifié" }, "submitted"),
    id: created.id,
  });
  assert.equal(updated.id, created.id);
  assert.equal(updated.givenName, "Honoré Modifié");
  assert.equal(updated.status, "submitted");
  assert.equal(fake.people.length, 1);
  assert.equal(updated.createdBy, "10000000-0000-4000-8000-000000000001");
  assert.equal(updated.updatedBy, "10000000-0000-4000-8000-000000000002");

  const reloaded = await repository.getPersonById(created.id);
  assert.equal(reloaded?.givenName, "Honoré Modifié");
  assert.equal((await repository.listPersons()).length, 1);
});

test("conserve les identifiants stables multiples et limite les compétences partageables", async () => {
  const fake = createFakeSupabase();
  const repository = new CensusPersonRepository(fake);
  const draft = entryValuesToCensusDraft({
    ...formValues,
    shareableSkills: "skill.digital.03, skill.not-declared",
  }, "draft");
  const saved = await repository.createPerson(draft);

  assert.deepEqual(saved.activityIds, ["activity.education.01", "activity.trade.01"]);
  assert.deepEqual(saved.activityDomainIds, ["domain.education", "domain.trade"]);
  assert.deepEqual(saved.skillIds, ["skill.education.01", "skill.digital.03"]);
  assert.deepEqual(saved.shareableSkillIds, ["skill.digital.03"]);
  assert.equal(saved.interestIds.length, 2);
});

test("la date complète et l’année restent distinctes et le formulaire est restaurable", async () => {
  const fake = createFakeSupabase();
  const repository = new CensusPersonRepository(fake);
  const withDate = await repository.createPerson(entryValuesToCensusDraft(formValues, "draft"));
  const restored = censusPersonToEntryValues(withDate);
  assert.equal(restored.birthDate, "12/05/1985");
  assert.equal(restored.birthYear, "1985");
  assert.equal(restored.placeOfBirth, "Falimanjaka");

  const yearOnly = entryValuesToCensusDraft({
    ...formValues,
    birthDate: "",
    birthYear: "1942",
    placeOfBirth: "",
  }, "draft");
  assert.equal(yearOnly.birthDate, null);
  assert.equal(yearOnly.birthYear, 1942);
  assert.equal(yearOnly.birthPlace, "");
});

test("gère le décès avec date exacte, année seule ou date inconnue sans date fabriquée", async () => {
  const fake = createFakeSupabase();
  const repository = new CensusPersonRepository(fake);

  const exact = await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    lifeStatus: "dead",
    deathDate: "12/03/1998",
    deathYear: "",
  }, "draft"));
  assert.equal(exact.lifeStatus, "deceased");
  assert.equal(exact.deathDate, "1998-03-12");
  assert.equal(exact.deathYear, null);
  assert.equal(censusPersonToEntryValues(exact).deathDate, "12/03/1998");

  const yearOnly = await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    familyName: "RASOA YEAR",
    lifeStatus: "dead",
    deathDate: "",
    deathYear: "1998",
  }, "draft"));
  assert.equal(yearOnly.deathDate, null);
  assert.equal(yearOnly.deathYear, 1998);

  const unknown = await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    familyName: "RASOA UNKNOWN",
    lifeStatus: "dead",
    deathDate: "",
    deathYear: "",
  }, "draft"));
  assert.equal(unknown.deathDate, null);
  assert.equal(unknown.deathYear, null);
  assert.notEqual(censusPersonToEntryValues(unknown).deathDate, "01/01/1998");
});

test("nettoie les informations de décès au passage décédé vers vivant et les conserve au reload", async () => {
  const fake = createFakeSupabase();
  const repository = new CensusPersonRepository(fake);
  const deceased = await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    lifeStatus: "dead",
    deathYear: "2004",
  }, "draft"));
  assert.equal((await repository.getPersonById(deceased.id))?.deathYear, 2004);

  const living = await repository.updatePerson(deceased.id, entryValuesToCensusDraft({
    ...censusPersonToEntryValues(deceased),
    lifeStatus: "living",
    deathDate: "12/03/2004",
    deathYear: "2004",
  }, "draft", deceased.id));
  assert.equal(living.lifeStatus, "living");
  assert.equal(living.deathDate, null);
  assert.equal(living.deathYear, null);
});

test("une personne décédée reste trouvable par la recherche Supabase", async () => {
  const fake = createFakeSupabase();
  const repository = new CensusPersonRepository(fake);
  await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    familyName: "RANDRIANARISON",
    givenName: "HONIMAHERY JOELLE",
    lifeStatus: "dead",
  }, "draft"));
  const matches = await repository.searchPersons({ query: "honimahery" });
  assert.equal(matches.length, 1);
  assert.equal(matches[0].lifeStatus, "deceased");
});

test("la migration décès et MANUAL_READY sont identiques et sécurisent les invariants", async () => {
  const source = await readFile(new URL("../supabase/migrations/202607310011_person_death_date_year.sql", import.meta.url), "utf8");
  const manual = await readFile(new URL("../outputs/202607310011_person_death_date_year_MANUAL_READY.sql", import.meta.url), "utf8");
  const diagnostic = await readFile(new URL("../outputs/SQL_DIAGNOSTIC_PERSON_DEATH_DATE_YEAR.sql", import.meta.url), "utf8");
  assert.equal(source, manual);
  assert.match(source, /add column if not exists death_year integer/i);
  assert.match(source, /death_date_or_year_only/);
  assert.match(source, /death_date = case when v_life_status = 'deceased' then v_death_date else null end/);
  assert.match(source, /security definer[\s\S]*set search_path = pg_catalog, pitikorana/i);
  assert.doesNotMatch(source, /\bpublic\./i);
  assert.match(diagnostic, /^with checks/i);
  assert.doesNotMatch(diagnostic, /(^|\n)\s*(insert|update|delete|alter|create|drop|grant|revoke)\b/im);
});

test("le formulaire, la fiche et le parcours provisoire exposent la date de décès en FR et MG", async () => {
  const [app, familyEditor, i18n, validationI18n] = await Promise.all([
    readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/family-link-editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/i18n.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/i18n-validation.ts", import.meta.url), "utf8"),
  ]);
  assert.match(app, /values\.lifeStatus === "dead"/);
  assert.match(app, /setValue\("deathDate", ""\)/);
  assert.match(app, /person\.deathYear \?\? t\.deathDateUnknown/);
  assert.match(familyEditor, /draft\.lifeStatus === "dead"/);
  assert.match(i18n, /deathDate: "Date de décès"/);
  assert.match(i18n, /deathDate: "Daty nahafatesana"/);
  assert.match(validationI18n, /fieldDeathYear/);
  assert.doesNotMatch(`${app}\n${familyEditor}`, /01\/01\/\$?\{?year/i);
});

test("la migration garde l’accès anonyme désactivé par défaut", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/202607290003_census_persistence_patch1.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /alter table pitikorana\.people/);
  assert.match(migration, /enable row level security/);
  assert.match(migration, /shareable_skill_ids <@ skill_ids/);
  assert.match(migration, /people_set_updated_at/);
  assert.doesNotMatch(migration, /\bpublic\./i);
  assert.doesNotMatch(migration, /\bto anon\b/i);
  assert.doesNotMatch(migration, /using\s*\(\s*true\s*\)/i);
});

test("une erreur réseau remonte comme échec et ne produit pas de faux enregistrement", async () => {
  const failingClient = {
    schema(schemaName) {
      assert.equal(schemaName, "pitikorana");
      return this;
    },
    async rpc() {
      return { data: null, error: { message: "network unavailable" } };
    },
  };
  const repository = new CensusPersonRepository(failingClient);
  await assert.rejects(
    repository.createPerson(entryValuesToCensusDraft(formValues, "draft")),
    /census_create_failed/,
  );
});

test("l’interface utilise le repository et ne disperse pas les appels Supabase", async () => {
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  assert.match(app, /getCensusPersonRepository/);
  assert.doesNotMatch(app, /\.from\(["']people["']\)/);
  assert.match(app, /personIdRef\.current/);
  assert.match(app, /databaseSaveFailed/);
});

test("toutes les migrations isolent les objets applicatifs hors de public", async () => {
  const files = [
    "202607260001_pitikorana_pilot.sql",
    "202607270002_change_management.sql",
    "202607290003_census_persistence_patch1.sql",
  ];

  for (const file of files) {
    const sql = await readFile(
      new URL(`../supabase/migrations/${file}`, import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(sql, /\bpublic\./i, `${file} ne doit pas cibler public`);
    assert.doesNotMatch(sql, /storage\.buckets/i, `${file} ne doit pas modifier Storage`);
    assert.doesNotMatch(sql, /create\s+extension/i, `${file} ne doit pas modifier extensions`);
    assert.doesNotMatch(sql, /using\s*\(\s*true\s*\)/i, `${file} ne doit pas ouvrir une politique permissive`);
  }

  const client = await readFile(new URL("../src/lib/supabase.ts", import.meta.url), "utf8");
  const repository = await readFile(new URL("../src/lib/census-person-repository.ts", import.meta.url), "utf8");
  assert.match(client, /schema:\s*PITIKORANA_DB_SCHEMA/);
  assert.match(repository, /\.schema\(PITIKORANA_DB_SCHEMA\)/);
});

test("les index SQL ont un nom non qualifié et ciblent une table pitikorana", async () => {
  const files = [
    "202607260001_pitikorana_pilot.sql",
    "202607270002_change_management.sql",
    "202607290003_census_persistence_patch1.sql",
  ];
  let indexCount = 0;

  for (const file of files) {
    const sql = await readFile(
      new URL(`../supabase/migrations/${file}`, import.meta.url),
      "utf8",
    );
    assert.doesNotMatch(sql, /create\s+(?:unique\s+)?index\s+pitikorana\./i);
    const indexes = sql.match(/create\s+(?:unique\s+)?index\s+\w+\s+on\s+pitikorana\.\w+/gi) ?? [];
    indexCount += indexes.length;
  }

  assert.equal(indexCount, 14);
});

test("le sexe SQL est nullable et limité à male ou female", async () => {
  const migration = await readFile(
    new URL("../supabase/migrations/202607260001_pitikorana_pilot.sql", import.meta.url),
    "utf8",
  );
  assert.match(migration, /sex text check \(sex in \('male','female'\)\)/);
  assert.doesNotMatch(migration, /sex[^\n]*unknown/i);
  assert.doesNotMatch(migration, /sex\s+text\s+not\s+null/i);
});

test("les scripts manuels séparent diagnostic et migration", async () => {
  const diagnostic = await readFile(
    new URL("../outputs/SQL_DIAGNOSTIC_PITIKORANA.sql", import.meta.url),
    "utf8",
  );
  const manual = await readFile(
    new URL("../outputs/202607260001_pitikorana_pilot_MANUAL_READY.sql", import.meta.url),
    "utf8",
  );

  assert.doesNotMatch(diagnostic, /\b(drop|delete|alter|insert|update|create|grant|revoke|truncate)\b/i);
  assert.match(diagnostic, /pg_catalog\.pg_indexes/);
  assert.match(diagnostic, /relrowsecurity/);
  assert.doesNotMatch(manual, /\bpublic\./i);
  assert.doesNotMatch(manual, /storage\.buckets/i);
  assert.doesNotMatch(manual, /create\s+(?:unique\s+)?index\s+pitikorana\./i);
  assert.match(manual, /sex text check \(sex in \('male','female'\)\)/);
});

test("recherche, listes récentes, brouillons et statistiques utilisent Supabase", async () => {
  const fake = createFakeSupabase();
  const repository = new CensusPersonRepository(fake);
  const honore = await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    familyName: "RAKOTO",
    givenName: "Honoré",
    usageName: "Noro",
  }, "draft"));
  await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    familyName: "RASOA",
    givenName: "Fara",
    birthDate: "",
    birthYear: "1991",
  }, "submitted"));

  assert.deepEqual((await repository.searchPersons({ givenName: "honore" })).map((person) => person.id), [honore.id]);
  assert.deepEqual((await repository.searchPersons({ familyName: "Honoré Rakoto" })).map((person) => person.id), [honore.id]);
  assert.deepEqual((await repository.searchPersons({ usageName: "nor" })).map((person) => person.id), [honore.id]);
  assert.equal((await repository.getRecentPersons(1)).length, 1);
  assert.deepEqual((await repository.listIncompletePersons()).map((person) => person.id), [honore.id]);
  assert.deepEqual(await repository.getPeopleStats(), { total: 2, draft: 1, submitted: 1, validated: 0 });
});

test("la recherche globale trouve Honimahery même avec une fiche incomplète", async () => {
  const fake = createFakeSupabase();
  const repository = new CensusPersonRepository(fake);
  const honimahery = await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    familyName: "RANDRIANARISON",
    givenName: "HONIMAHERY JOELLE",
    usageName: "Hony",
    sex: "female",
  }, "draft"));

  assert.deepEqual(
    (await repository.searchPersons({ givenName: "hony" })).map((person) => person.id),
    [honimahery.id],
  );
});

test("la recherche globale trouve une personne rattachée au Razambe Rasoamanana", async () => {
  const fake = createFakeSupabase();
  const repository = new CensusPersonRepository(fake);
  const razambePerson = await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    familyName: "ANDRIAMBELO",
    givenName: "Personne de référence",
    razambe: "20000000-0000-0000-0000-000000000002",
  }, "draft"));

  assert.deepEqual(
    (await repository.searchPersons({ familyName: "rasoamanana" })).map((person) => person.id),
    [razambePerson.id],
  );
});

test("la recherche globale est indépendante du champ nom, prénom, usage ou alias", async () => {
  const fake = createFakeSupabase();
  const repository = new CensusPersonRepository(fake);
  const inFamilyName = await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    familyName: "HONIMAHERY",
    givenName: "RANDRIANARISON JOELLE",
  }, "draft"));
  const inGivenName = await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    familyName: "RANDRIANARISON",
    givenName: "HONIMAHERY JOELLE",
  }, "draft"));
  const inUsageName = await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    familyName: "RANDRIA",
    givenName: "Joelle",
    usageName: "Honimahery",
  }, "draft"));
  const inAlias = await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    familyName: "RANDRIA",
    givenName: "Joelle Alias",
    alternateNames: "Honimahery",
  }, "draft"));

  const expectedIds = [inFamilyName.id, inGivenName.id, inUsageName.id, inAlias.id].sort();
  for (const query of ["HONIMAHERY", "Honimahery", "honimahery", "hOnImAhErY"]) {
    assert.deepEqual(
      (await repository.searchPersons({ query })).map((person) => person.id).sort(),
      expectedIds,
    );
  }
});

test("la recherche globale tolère accents, espaces et ordre des mots", async () => {
  const fake = createFakeSupabase();
  const repository = new CensusPersonRepository(fake);
  const person = await repository.createPerson(entryValuesToCensusDraft({
    ...formValues,
    familyName: "RANDRIANARISÓN",
    givenName: "HONIMAHÉRY JOELLE",
  }, "draft"));

  for (const query of [
    "randrianarison honimahery",
    "HONIMAHÉRY RANDRIANARISÓN",
    "  Honimahery    Randrianarison  ",
  ]) {
    assert.deepEqual((await repository.searchPersons({ query })).map((result) => result.id), [person.id]);
  }
});

test("normalize_people_search normalise sans modifier les colonnes stockées", async () => {
  const sql = await readFile(
    new URL("../supabase/migrations/202607300003_people_source_unique.sql", import.meta.url),
    "utf8",
  );
  const normalizationFunction = sql.match(
    /create or replace function pitikorana\.normalize_people_search[\s\S]*?\$\$;/,
  )?.[0] ?? "";
  assert.match(sql, /normalize_people_search[\s\S]*lower\(coalesce\(p_value/);
  assert.match(sql, /translate\([\s\S]*àáâäãåçèéêëìíîïñòóôöõùúûüýÿ/);
  assert.doesNotMatch(normalizationFunction, /\b(?:insert|update|delete|merge)\b/i);
});

test("l'écran global expose un champ de recherche unique sans préférence de colonne", async () => {
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  const searchScreen = app.match(/function SearchScreen[\s\S]*?type EntryValues/)?.[0] ?? "";
  assert.match(searchScreen, /personSearchTerms/);
  assert.match(searchScreen, /searchPersons\(\{\s*query:\s*personQuery/);
  assert.doesNotMatch(searchScreen, /familyNameQuery|givenNameQuery|usageNameQuery|alternateNameQuery/);
});

test("un utilisateur non autorisé ne peut pas créer de fiche", async () => {
  const fake = createFakeSupabase();
  fake.setAuthorized(false);
  const repository = new CensusPersonRepository(fake);
  await assert.rejects(
    repository.createPerson(entryValuesToCensusDraft(formValues, "draft")),
    /census_create_failed/,
  );
  assert.equal(fake.people.length, 0);
});

test("les écrans people migrés n'utilisent plus les chemins demo-*", async () => {
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  assert.match(app, /getRecentPersons\(8\)/);
  assert.match(app, /listIncompletePersons\(\)/);
  assert.match(app, /searchPersons\(\{/);
  assert.doesNotMatch(app, /showDemoBanner|from\s+["']\.\/data["']/);
  assert.doesNotMatch(app, /router\.push\(`\/fanisana\/olona\/demo-/);
});

test("l'état sauvegardé dépend d'une écriture distante réussie", async () => {
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  assert.match(app, /remoteSaveState === "saved"/);
  assert.match(app, /setRemoteSaveState\("error"\)/);
});

test("la RPC dérive les auteurs du profil authentifié sans affaiblir les RLS", async () => {
  const sql = await readFile(
    new URL("../supabase/migrations/202607300003_people_source_unique.sql", import.meta.url),
    "utf8",
  );
  assert.match(sql, /v_profile_id := pitikorana\.current_profile_id\(\)/);
  assert.match(sql, /created_by,\s*updated_by[\s\S]*v_profile_id,\s*v_profile_id/);
  assert.match(sql, /updated_by = v_profile_id/);
  assert.doesNotMatch(sql, /created_by\s*=/);
  assert.match(sql, /revoke insert, update on pitikorana\.people from authenticated/);
  assert.doesNotMatch(sql, /using\s*\(\s*true\s*\)/i);
  assert.doesNotMatch(sql, /\bto anon\b/i);
  assert.doesNotMatch(sql, /\bpublic\./i);
});
