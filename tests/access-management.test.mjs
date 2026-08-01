import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  defaultRouteForRoles,
  maskContact,
  parseLoginIdentifier,
  passwordRuleErrors,
} from "../src/lib/access-control.ts";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");

test("les destinations évitent /fanisana comme écran intermédiaire", () => {
  assert.equal(defaultRouteForRoles(["functional_admin"]), "/admin");
  assert.equal(defaultRouteForRoles(["census_agent"]), "/fanisana/hikaroka");
  assert.equal(defaultRouteForRoles(["genealogy_validator"]), "/fanamarinana");
  assert.equal(defaultRouteForRoles(["member"]), "/razambe-taranaka-sampana");
});

test("la connexion accepte et normalise les identifiants autorisés", () => {
  assert.deepEqual(parseLoginIdentifier(" Membre@Exemple.mg "), { kind: "email", value: "membre@exemple.mg" });
  assert.deepEqual(parseLoginIdentifier("034 12 345 67"), { kind: "phone", value: "+261341234567" });
  assert.deepEqual(parseLoginIdentifier("261 34 123 45 67"), { kind: "phone", value: "+261341234567" });
  assert.deepEqual(parseLoginIdentifier("+261 34 123 45 67"), { kind: "phone", value: "+261341234567" });
});

test("les numéros incomplets ou ambigus sont refusés", () => {
  for (const value of ["034123", "341234567", "+33 6 12 34 56 78", "membre"]) {
    assert.equal(parseLoginIdentifier(value), null);
  }
});

test("les règles de mot de passe sont identiques côté client et serveur", async () => {
  assert.deepEqual(passwordRuleErrors("Court1"), ["length"]);
  assert.deepEqual(passwordRuleErrors("motdepasse1"), ["uppercase"]);
  assert.deepEqual(passwordRuleErrors("MotDePasse1"), []);
  const route = await read("../app/api/auth/complete-password-change/route.ts");
  assert.match(route, /passwordRuleErrors\(body\.password\)/);
});

test("le masquage ne révèle pas le contact complet", () => {
  assert.equal(maskContact("membre@example.mg").includes("membre"), false);
  assert.match(maskContact("+261341234567"), /4567$/);
  assert.equal(maskContact("+261341234567").includes("34123"), false);
});

test("Supabase Auth choisit email ou phone sans message d’existence", async () => {
  const auth = await read("../src/lib/auth.ts");
  assert.match(auth, /identifier\.kind === "email"[\s\S]*\{ email: identifier\.value, password \}[\s\S]*\{ phone: identifier\.value, password \}/);
  assert.match(auth, /errorCode: error\.code === "invalid_credentials" \? "invalid_credentials" : "sign_in_failed"/);
  assert.doesNotMatch(auth, /user_not_found|email_not_found|phone_not_found/);
});

test("les cinq états d’accès sont traités avant tout écran privé", async () => {
  const [app, auth] = await Promise.all([read("../app/PitikApp.tsx"), read("../src/lib/auth.ts")]);
  for (const status of ["authenticated", "pending", "inactive", "unauthorized", "anonymous"]) {
    assert.ok(`${app}\n${auth}`.includes(status), status);
  }
  assert.match(app, /auth\.profile\?\.mustChangePassword[\s\S]*\/changer-mot-de-passe/);
  assert.match(app, /auth\.status === "pending"[\s\S]*\/attente-validation/);
});

test("l’écran privé reste protégé par rôle et le SQL bloque les statuts non prêts", async () => {
  const [app, migration] = await Promise.all([
    read("../app/PitikApp.tsx"),
    read("../supabase/migrations/202608010002_access_management.sql"),
  ]);
  assert.match(app, /canAccessArea\(auth\.roles, protectedArea\)/);
  assert.match(migration, /profile\.access_status = 'active'[\s\S]*not profile\.must_change_password/);
  assert.match(migration, /assignment\.profile_id = pitikorana\.current_profile_id\(\)/);
});

test("le changement obligatoire utilise un endpoint serveur et aucune clé admin cliente", async () => {
  const [client, route, example] = await Promise.all([
    read("../src/lib/auth.ts"),
    read("../app/api/auth/complete-password-change/route.ts"),
    read("../.env.example"),
  ]);
  assert.match(client, /fetch\("\/api\/auth\/complete-password-change"/);
  assert.doesNotMatch(client, /SERVICE_ROLE/);
  assert.match(route, /process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
  assert.match(route, /userClient\.auth\.updateUser\(\{ password: body\.password \}\)/);
  assert.match(route, /must_change_password: false/);
  assert.match(example, /^SUPABASE_SERVICE_ROLE_KEY=$/m);
  assert.doesNotMatch(example, /NEXT_PUBLIC_SUPABASE_SERVICE/);
  assert.doesNotMatch(route, /console\.|audit.*password|insert.*password/is);
});

test("la récupération e-mail reste neutre et revient sur la bonne route", async () => {
  const [pages, hook] = await Promise.all([
    read("../app/components/access-pages.tsx"),
    read("../app/hooks/use-auth-session.ts"),
  ]);
  assert.match(pages, /Si un compte correspond à ces informations, les instructions de récupération seront envoyées\./);
  assert.match(hook, /\/reinitialiser-mot-de-passe/);
  assert.match(pages, /await auth\.resetPassword\(email\.trim\(\)\)[\s\S]*setFeedback\(t\.neutralEmail\)/);
});

test("la récupération sans e-mail réutilise le support existant", async () => {
  const pages = await read("../app/components/access-pages.tsx");
  assert.match(pages, /getSupportRepository\(\)\.submitPublicRequest/);
  assert.match(pages, /subject: "connection_problem"/);
  assert.match(pages, /RECUPERATION_SANS_EMAIL/);
  assert.doesNotMatch(pages, /sendSms|sendWhatsApp|temporaryPassword/);
});

test("l’attente ne contient aucun menu privé ni donnée d’un autre membre", async () => {
  const pages = await read("../app/components/access-pages.tsx");
  const waiting = pages.slice(pages.indexOf("export function PendingAccessPage"), pages.indexOf("export function AccessManagementPanel"));
  assert.match(waiting, /maskContact/);
  assert.match(waiting, /href="\/decouvrir"/);
  assert.match(waiting, /auth\.signOut\(\)/);
  assert.doesNotMatch(waiting, /\/fanisana|validation_requests|person_contacts/);
});

test("l’administration identifie comptes, rôles et demandes validées sans mot de passe", async () => {
  const [repository, pages] = await Promise.all([
    read("../src/lib/access-repository.ts"),
    read("../app/components/access-pages.tsx"),
  ]);
  assert.match(repository, /validation_requests/);
  assert.match(repository, /request_type", "public_registration"/);
  assert.match(repository, /user_role_assignments/);
  assert.match(pages, /AccessManagementPanel/);
  assert.doesNotMatch(repository, /encrypted_password|password_hash|temporary_password|password_value/i);
});

test("la migration est séparée, transactionnelle et sans droit anon", async () => {
  const [migration, manual] = await Promise.all([
    read("../supabase/migrations/202608010002_access_management.sql"),
    read("../outputs/202608010002_access_management_MANUAL_READY.sql"),
  ]);
  assert.equal(migration, manual);
  assert.match(migration, /^--[\s\S]*\nbegin;/);
  assert.match(migration, /commit;\s*$/);
  assert.doesNotMatch(migration, /grant .* to anon/i);
  assert.doesNotMatch(migration, /alter table public\.|create table public\./i);
  assert.equal(migration.match(/set search_path = pg_catalog, pitikorana/gi)?.length, migration.match(/security definer/gi)?.length);
});

test("le diagnostic d’accès reste une lecture unique avant/après", async () => {
  const diagnostic = await read("../outputs/SQL_DIAGNOSTIC_ACCESS_MANAGEMENT_SINGLE_RESULT.sql");
  assert.equal(diagnostic.match(/^select jsonb_pretty\(/gm)?.length, 1);
  assert.doesNotMatch(diagnostic, /\b(insert|update|delete|alter|create|drop|grant|revoke|call)\b\s+(into|table|function|policy|on)?/i);
  for (const expected of ["profile_columns", "functions", "function_grants", "profiles_rls", "profiles_policies", "anon_direct_table_privileges"]) {
    assert.ok(diagnostic.includes(expected), expected);
  }
});

test("les routes et textes MG/FR couvrent les nouveaux parcours", async () => {
  const [pages, css] = await Promise.all([
    read("../app/components/access-pages.tsx"),
    read("../app/access.css"),
  ]);
  for (const route of ["changer-mot-de-passe", "mot-de-passe-oublie", "reinitialiser-mot-de-passe", "attente-validation"]) {
    const source = await read(`../app/${route}/page.tsx`);
    assert.match(source, /Page/);
  }
  assert.match(pages, /fr: \{/);
  assert.match(pages, /mg: \{/);
  assert.match(css, /@media \(max-width: 820px\)/);
  assert.match(css, /@media \(max-width: 520px\)/);
});
