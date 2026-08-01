import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const paths = {
  page: "../app/demande-inscription/page.tsx",
  component: "../app/components/public-registration.tsx",
  personForm: "../app/PitikApp.tsx",
  familyEditor: "../app/components/family-link-editor.tsx",
  repository: "../src/lib/public-registration-repository.ts",
  admin: "../app/components/public-registration-admin-detail.tsx",
  workspace: "../app/components/validation-workspace.tsx",
  messages: "../app/i18n-registration.ts",
  css: "../app/registration.css",
  discover: "../app/decouvrir/page.tsx",
  migration: "../supabase/migrations/202608010001_public_registration.sql",
  manual: "../outputs/202608010001_public_registration_MANUAL_READY.sql",
  diagnostic: "../outputs/SQL_DIAGNOSTIC_PUBLIC_REGISTRATION_SINGLE_RESULT.sql",
};

test("la route publique est créée et reliée depuis /decouvrir", async () => {
  const [page, discover] = await Promise.all([read(paths.page), read(paths.discover)]);
  assert.match(page, /PublicRegistration/);
  assert.match(discover, /href="\/demande-inscription"/);
  assert.doesNotMatch(page, /redirect\(|requireAuth|useAuth/);
});

test("la fiche publique réutilise directement le composant complet", async () => {
  const [component, personForm] = await Promise.all([read(paths.component), read(paths.personForm)]);
  assert.match(component, /import \{ PersonForm \} from "\.\.\/PitikApp"/);
  assert.match(component, /<PersonForm[\s\S]*context="public_registration"/);
  assert.doesNotMatch(component, /RelativeEditor|PublicRegistrationInput|registration-grid/);
  assert.match(personForm, /export function PersonForm/);
});

test("la fiche unique contient tous les blocs métier attendus", async () => {
  const personForm = await read(paths.personForm);
  for (const block of ["IdentityFields", "ContactFields", "FamilyFields", "ProfileFields", "SkillsFields", "NeedsFields", "PhotoFields", "VisibilityFields", "ConsentFields"]) {
    assert.match(personForm, new RegExp(`function ${block}`));
  }
  for (const field of ["alternateNames", "deathDate", "deathYear", "facebookUrl", "shareableSkills", "personNeeds", "photoVisibility"]) {
    assert.match(personForm, new RegExp(field));
  }
});

test("la recherche réutilise la normalisation et borne les résultats à cinq", async () => {
  const [repository, migration] = await Promise.all([read(paths.repository), read(paths.migration)]);
  assert.match(repository, /normalizePersonSearch/);
  assert.match(repository, /p_limit: 5/);
  assert.match(migration, /v_limit integer := greatest\(1, least\(coalesce\(p_limit, 5\), 5\)\)/);
  assert.match(migration, /limit v_limit/);
});

test("la recherche publique ne retourne aucun UUID de personne ni donnée privée", async () => {
  const migration = await read(paths.migration);
  const block = migration.slice(migration.indexOf("create or replace function pitikorana.search_public_registration_candidates"), migration.indexOf("create or replace function pitikorana.list_public_registration_references"));
  assert.match(block, /returns table \(\s*candidate_token uuid,\s*family_name text,\s*given_names text,\s*usage_name text/s);
  assert.doesNotMatch(block.slice(0, block.indexOf("language plpgsql")), /person_id|phone|email|address|photo|relationship/);
});

test("les jetons sont liés au client, à la requête et expirent", async () => {
  const [repository, migration] = await Promise.all([read(paths.repository), read(paths.migration)]);
  assert.match(repository, /clientToken: string = crypto\.randomUUID\(\)/);
  assert.match(migration, /token\.client_token = p_client_token/);
  assert.match(migration, /token\.normalized_query = v_search/);
  assert.match(migration, /interval '2 hours'/);
});

test("une recherche préalable est obligatoire même pour une nouvelle fiche", async () => {
  const [component, migration] = await Promise.all([read(paths.component), read(paths.migration)]);
  assert.match(component, /searched && candidates\.length === 0/);
  assert.match(migration, /event\.action = 'search'[\s\S]*event\.normalized_query = v_search/);
});

test("la recherche refuse les requêtes faibles et limite les appels", async () => {
  const migration = await read(paths.migration);
  assert.match(migration, /char_length\(v_query\) < 5/);
  assert.match(migration, /char_length\(token\) < 2/);
  assert.match(migration, /> 6 then/);
  assert.match(migration, /v_client_count >= 8 or v_global_count >= 30/);
  assert.match(migration, />= 40/);
  assert.match(migration, />= 300/);
});

test("la fiche complète est adaptée au payload public sans repository privé", async () => {
  const [personForm, repository] = await Promise.all([read(paths.personForm), read(paths.repository)]);
  assert.match(personForm, /entryValuesToPublicRegistration/);
  assert.match(personForm, /getPublicRegistrationRepository\(\)\.saveDraft\(input\)/);
  assert.match(personForm, /getPublicRegistrationRepository\(\)\.submit\(input\)/);
  assert.match(repository, /fullRecord: Record<string, string>/);
  assert.doesNotMatch(repository, /\.from\(|service_role|SUPABASE_SERVICE/);
});

test("Enregistrer la fiche utilise un brouillon réel privé", async () => {
  const [repository, migration] = await Promise.all([read(paths.repository), read(paths.migration)]);
  assert.match(repository, /save_public_registration_draft/);
  assert.match(migration, /create table if not exists pitikorana\.public_registration_drafts/);
  assert.match(migration, /create or replace function pitikorana\.save_public_registration_draft/);
  assert.match(migration, /on conflict \(request_id\) do update/);
  assert.match(migration, /delete from pitikorana\.public_registration_drafts[\s\S]*v_client_request_id/);
});

test("la soumission complète crée la validation pending", async () => {
  const migration = await read(paths.migration);
  for (const fragment of ["insert into pitikorana.people", "'pending_absent_person'", "insert into pitikorana.person_contacts", "'on_approved_request'", "insert into pitikorana.consent_records", "insert into pitikorana.validation_requests", "'public_registration'", "'pending'", "'fullRecord'"]) {
    assert.ok(migration.includes(fragment), fragment);
  }
});

test("une personne existante n’est jamais modifiée directement par anon", async () => {
  const migration = await read(paths.migration);
  const start = migration.indexOf("if p_existing_candidate_token is not null then");
  const block = migration.slice(start, migration.indexOf("else", start));
  assert.match(block, /public_registration_candidate_tokens/);
  assert.match(block, /into v_current_value/);
  assert.doesNotMatch(block, /update pitikorana\.people|update pitikorana\.person_contacts/);
});

test("chaque proche passe par la recherche opaque partagée", async () => {
  const [personForm, familyEditor, migration] = await Promise.all([read(paths.personForm), read(paths.familyEditor), read(paths.migration)]);
  assert.match(personForm, /getPublicRegistrationRepository\(\)\.searchPeople\(query\)/);
  assert.match(personForm, /existingCandidateToken: record\.source === "existing" \? record\.personId/);
  assert.match(familyEditor, /sourceDescription: draft\.sourceDescription\?\.trim\(\) \|\| search\.trim\(\)/);
  assert.match(familyEditor, /allowPrivateNavigation &&/);
  assert.match(migration, /event\.normalized_query = v_relative_query/);
});

test("les validations sont appliquées côté client et SQL avec erreurs génériques", async () => {
  const [repository, migration] = await Promise.all([read(paths.repository), read(paths.migration)]);
  for (const reason of ["identity_required", "parents_required", "consent_required"]) assert.match(repository, new RegExp(reason));
  assert.match(migration, /public_registration_request_invalid/);
  assert.match(migration, /jsonb_typeof\(coalesce\(p_payload -> 'fullRecord'/);
  assert.doesNotMatch(repository, /error\.message/);
});

test("l’idempotence couvre le double clic et les appels concurrents", async () => {
  const [personForm, migration] = await Promise.all([read(paths.personForm), read(paths.migration)]);
  assert.match(personForm, /submissionInFlightRef\.current/);
  assert.match(migration, /pg_advisory_xact_lock[\s\S]*v_client_request_id/);
  assert.match(migration, /return v_existing_request/);
  assert.match(migration, /validation_requests_public_registration_client_id_uidx/);
});

test("une confirmation n’apparaît qu’après le succès réel", async () => {
  const [component, personForm] = await Promise.all([read(paths.component), read(paths.personForm)]);
  assert.match(personForm, /const requestId = await getPublicRegistrationRepository\(\)\.submit\(input\);[\s\S]*publicRegistration\.onSubmitted\(requestId\)/);
  assert.match(personForm, /catch \{[\s\S]*setRemoteSaveState\("error"\);[\s\S]*return false/);
  assert.match(component, /onSubmitted: \(id\) => \{[\s\S]*setStage\("success"\)/);
});

test("le circuit administrateur affiche les valeurs actuelles et tous les blocs proposés", async () => {
  const [migration, admin, workspace] = await Promise.all([read(paths.migration), read(paths.admin), read(paths.workspace)]);
  assert.match(migration, /v_person_id, v_current_value,/);
  assert.match(migration, /'fullRecord', coalesce\(p_payload -> 'fullRecord'/);
  assert.match(workspace, /PublicRegistrationAdminDetail request={request}/);
  for (const field of ["identity", "contact", "family", "possibleDuplicates", "relationships", "consents", "fullRecord", "createdAt"]) assert.match(admin, new RegExp(field));
});

test("les demandes publiques et leur décision restent réservées au functional_admin", async () => {
  const migration = await read(paths.migration);
  assert.match(migration, /validation_requests_public_registration_admin_only[\s\S]*as restrictive[\s\S]*pitikorana\.is_functional_admin\(\)/);
  assert.match(migration, /when p_proposed_value -> 'meta' ->> 'origin' = 'public_registration'[\s\S]*then pitikorana\.is_functional_admin\(\)/);
});

test("les trois tables techniques sont privées et seuls quatre RPC sont publics", async () => {
  const migration = await read(paths.migration);
  for (const table of ["public_registration_rpc_events", "public_registration_candidate_tokens", "public_registration_drafts"]) assert.match(migration, new RegExp(`revoke all on table pitikorana\\.${table} from PUBLIC, anon, authenticated`));
  assert.equal(migration.match(/grant execute on function pitikorana\.(search_public_registration_candidates|list_public_registration_references|save_public_registration_draft|submit_public_registration_request)/g)?.length, 4);
  assert.doesNotMatch(migration, /grant (select|insert|update|delete|all).* to anon/i);
});

test("toutes les fonctions SECURITY DEFINER ont un search_path sûr", async () => {
  const migration = await read(paths.migration);
  assert.equal(migration.match(/set search_path = pg_catalog, pitikorana/gi)?.length, migration.match(/security definer/gi)?.length);
});

test("le diagnostic reste unique, lisible et en lecture seule", async () => {
  const diagnostic = await read(paths.diagnostic);
  assert.match(diagnostic, /^--[\s\S]*with expected_functions/);
  assert.equal(diagnostic.match(/\bselect jsonb_build_object\(/gi)?.length, 1);
  assert.doesNotMatch(diagnostic, /\b(insert|update|delete|alter|create|drop|grant|revoke|call)\b\s+(into|table|function|policy|on)?/i);
  for (const fragment of ["security_definer", "search_path", "anon_execute", "rls_enabled", "public_registration_admin_only", "failures", "ready"]) assert.ok(diagnostic.includes(fragment), fragment);
});

test("la migration et MANUAL_READY sont identiques et transactionnelles", async () => {
  const [migration, manual] = await Promise.all([read(paths.migration), read(paths.manual)]);
  assert.equal(manual, migration);
  assert.match(migration, /^--[\s\S]*\nbegin;/);
  assert.match(migration, /commit;\s*$/);
});

test("les libellés MG/FR et les trois formats responsive restent couverts", async () => {
  const [messages, css] = await Promise.all([read(paths.messages), read(paths.css)]);
  for (const key of ["title", "searchLabel", "submit", "successTitle", "successText"]) assert.equal(messages.match(new RegExp(`${key}:`, "g"))?.length, 2);
  assert.match(css, /overflow-x:hidden/);
  assert.match(css, /@media\(max-width:820px\)/);
  assert.match(css, /@media\(max-width:560px\)/);
  assert.match(css, /registration-complete-person-form/);
});