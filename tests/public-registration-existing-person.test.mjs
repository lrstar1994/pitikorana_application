import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const paths = {
  component: "../app/components/public-registration.tsx",
  form: "../app/PitikApp.tsx",
  repository: "../src/lib/public-registration-repository.ts",
  messages: "../app/i18n-registration.ts",
  admin: "../app/components/public-registration-admin-detail.tsx",
  migration: "../supabase/migrations/202608010001_public_registration.sql",
  loadMigration: "../supabase/migrations/202608010003_public_registration_candidate_load.sql",
  manual: "../outputs/202608010003_public_registration_candidate_load_MANUAL_READY.sql",
  diagnostic: "../outputs/SQL_DIAGNOSTIC_PUBLIC_REGISTRATION_CANDIDATE_LOAD_SINGLE_RESULT.sql",
};

test("les libellés expliquent clairement les deux actions en français", async () => {
  const messages = await read(paths.messages);
  assert.match(messages, /openExisting: "Ouvrir et vérifier ma fiche"/);
  assert.match(messages, /createNew: "Créer une nouvelle fiche"/);
  assert.doesNotMatch(messages, /thisIsMe:/);
});

test("les deux actions ont une traduction malgache distincte", async () => {
  const messages = await read(paths.messages);
  assert.match(messages, /openExisting: "Hanokatra sy hanamarina ny fisiko"/);
  assert.match(messages, /createNew: "Hamorona fisy vaovao"/);
});

test("une recherche sans résultat propose la création d’une nouvelle fiche", async () => {
  const component = await read(paths.component);
  assert.match(component, /searched && candidates\.length === 0[\s\S]*t\.noResult/);
  assert.match(component, /onClick=\{beginNew\}[\s\S]*t\.createNew/);
});

test("la création efface toute ancienne sélection avant d’ouvrir PersonForm", async () => {
  const component = await read(paths.component);
  const beginNew = component.slice(component.indexOf("const beginNew"), component.indexOf("return <main"));
  assert.match(beginNew, /setSelectedCandidate\(undefined\)/);
  assert.match(beginNew, /setCandidateDetails\(undefined\)/);
  assert.match(beginNew, /setStage\("form"\)/);
});

test("une fiche trouvée est chargée avant l’ouverture du formulaire", async () => {
  const component = await read(paths.component);
  const beginExisting = component.slice(component.indexOf("const beginExisting"), component.indexOf("const beginNew"));
  assert.match(beginExisting, /await getPublicRegistrationRepository\(\)\.loadCandidate\(candidate\.candidateToken, query\)/);
  assert.ok(beginExisting.indexOf("loadCandidate") < beginExisting.indexOf('setStage("form")'));
  assert.match(beginExisting, /candidateLoadError/);
});

test("le chargement réutilise le jeton opaque, le client et la recherche", async () => {
  const [repository, migration] = await Promise.all([read(paths.repository), read(paths.loadMigration)]);
  assert.match(repository, /p_candidate_token: candidateToken/);
  assert.match(repository, /p_client_token: this\.clientToken/);
  assert.match(repository, /p_search_query: searchQuery/);
  assert.match(migration, /token\.token = p_candidate_token/);
  assert.match(migration, /token\.client_token = p_client_token/);
  assert.match(migration, /token\.normalized_query = v_query/);
  assert.match(migration, /token\.expires_at >= now\(\)/);
});

test("la RPC ne renvoie que les trois champs d’identité déjà publics", async () => {
  const migration = await read(paths.loadMigration);
  const payload = migration.slice(migration.indexOf("select jsonb_build_object"), migration.indexOf("into v_result"));
  for (const field of ["family_name", "given_names", "usage_name"]) assert.match(payload, new RegExp(field));
  for (const field of ["person_id", "phone", "email", "address", "photo", "relationship", "razambe_id", "taranaka_id", "sampana_id", "skills", "needs"]) {
    assert.doesNotMatch(payload, new RegExp(field));
  }
});

test("l’identifiant interne n’est jamais exposé au navigateur", async () => {
  const [repository, migration] = await Promise.all([read(paths.repository), read(paths.loadMigration)]);
  assert.doesNotMatch(repository, /personId.*PublicPersonCandidateDetails/);
  assert.doesNotMatch(migration.slice(migration.indexOf("return v_result"), migration.indexOf("end;", migration.indexOf("return v_result"))), /person_id/);
});

test("PersonForm reçoit les valeurs canoniques chargées et se réinitialise entre deux choix", async () => {
  const [component, form] = await Promise.all([read(paths.component), read(paths.form)]);
  assert.match(component, /key=\{selectedCandidate\?\.candidateToken \?\? "new"\}/);
  assert.match(component, /candidateDetails,/);
  assert.match(form, /context\?\.candidateDetails\?\.familyName/);
  assert.match(form, /context\?\.candidateDetails\?\.givenName/);
  assert.match(form, /context\?\.candidateDetails\?\.usageName/);
});

test("changer la recherche supprime immédiatement les anciens résultats", async () => {
  const component = await read(paths.component);
  assert.match(component, /setQuery\(event\.target\.value\); setCandidates\(\[\]\); setSearched\(false\); setError\(""\)/);
});

test("une fiche existante ne crée ni ne modifie une ligne people", async () => {
  const migration = await read(paths.migration);
  const start = migration.indexOf("if p_existing_candidate_token is not null then");
  const existing = migration.slice(start, migration.indexOf("else", start));
  assert.match(existing, /into v_person_id/);
  assert.doesNotMatch(existing, /(insert into|update)\s+pitikorana\.people/i);
  assert.match(migration.slice(migration.indexOf("else", start)), /insert into pitikorana\.people/);
});

test("les changements restent dans proposed_value pour comparaison administrative", async () => {
  const [migration, admin] = await Promise.all([read(paths.migration), read(paths.admin)]);
  assert.match(migration, /v_person_id, v_current_value,/);
  assert.match(migration, /'fullRecord', coalesce\(p_payload -> 'fullRecord'/);
  assert.match(admin, /request\.currentValue/);
  assert.match(admin, /Valeurs actuelles/);
  assert.match(admin, /Valeurs proposées/);
  assert.match(admin, /request\.targetType === "person"/);
});

test("la nouvelle RPC a des droits minimaux et un search_path sécurisé", async () => {
  const migration = await read(paths.loadMigration);
  assert.match(migration, /security definer\s+set search_path = pg_catalog, pitikorana/i);
  assert.match(migration, /revoke all on function[\s\S]*from PUBLIC, anon, authenticated/);
  assert.match(migration, /grant execute on function[\s\S]*to anon, authenticated/);
  assert.doesNotMatch(migration, /grant (select|insert|update|delete|all) on table/i);
});

test("la migration locale, MANUAL_READY et le diagnostic restent vérifiables", async () => {
  const [migration, manual, diagnostic] = await Promise.all([
    read(paths.loadMigration), read(paths.manual), read(paths.diagnostic),
  ]);
  assert.equal(manual, migration);
  assert.match(migration, /^--[\s\S]*\nbegin;/);
  assert.match(migration, /commit;\s*$/);
  assert.equal(diagnostic.match(/\bselect jsonb_build_object\(/gi)?.length, 1);
  assert.match(diagnostic, /public_payload_policy/);
  assert.match(diagnostic, /forbidden_public_payload/);
});