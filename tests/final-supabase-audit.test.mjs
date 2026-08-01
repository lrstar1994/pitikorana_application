import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (relativePath) => readFile(path.join(root, relativePath), "utf8");

async function sourceFiles(directory) {
  const entries = await readdir(path.join(root, directory), { withFileTypes: true });
  const nested = await Promise.all(entries.map(async (entry) => {
    const relative = path.join(directory, entry.name);
    if (entry.isDirectory()) return sourceFiles(relative);
    return /\.(?:ts|tsx)$/.test(entry.name) ? [relative] : [];
  }));
  return nested.flat();
}

function between(source, start, end) {
  const from = source.indexOf(start);
  assert.notEqual(from, -1, `début de segment absent: ${start}`);
  const to = source.indexOf(end, from + start.length);
  assert.notEqual(to, -1, `fin de segment absente: ${end}`);
  return source.slice(from, to);
}

test("aucune route active ne référence un identifiant demo-*", async () => {
  const app = await read("app/PitikApp.tsx");
  const activeSegments = [
    between(app, "function Dashboard(", "function CensusPersonTable("),
    between(app, "function PeopleDashboardData(", "function IncompletePeopleScreen("),
    between(app, "function IncompletePeopleScreen(", "function censusStatusLabel("),
    between(app, "function SearchScreen(", "function migrateEntryValues("),
    between(app, "function PersonForm(", "function GuidedPersonEntry("),
    between(app, "function PersistentPersonDetail(", "function DemoPersonDetail("),
    between(app, "function ReferenceScreen(", "function referenceHistoryLabel("),
    between(app, "function ReferenceActionDialog(", "function ValidationScreen("),
    app.slice(app.lastIndexOf("function ExportScreen(")),
  ].join("\n");
  assert.doesNotMatch(activeSegments, /\bdemo-[a-z0-9-]+\b/i);
  assert.doesNotMatch(activeSegments, /sourceDemo|export-demo/i);
});

test("aucun écran métier actif n’importe app/data.ts", async () => {
  const files = await sourceFiles("app");
  const sources = await Promise.all(files.filter((file) => file !== "app/data.ts").map(read));
  assert.doesNotMatch(sources.join("\n"), /(?:from|import\()\s*["'][^"']*(?:\/|\.\/)data["']/);
});

test("localStorage actif ne contient que des préférences UI", async () => {
  const app = await read("app/PitikApp.tsx");
  const support = await read("app/components/support.tsx");
  const active = between(app, "export default function PitikApp", "function DemoPersonDetail")
    + app.slice(app.indexOf("function ReferenceScreen("));
  const literals = [...`${active}\n${support}`.matchAll(/localStorage\.(?:getItem|setItem)\((["'][^"']+["'])/g)]
    .map((match) => match[1].slice(1, -1));
  assert.deepEqual([...new Set(literals)], ["pitik-language"]);
  assert.match(active, /localStorage\.setItem\(ENTRY_MODE_KEY/);
  assert.doesNotMatch(active, /localStorage.*(?:people|contact|consent|family|validation|need|photo|support)/i);
});

test("sessionStorage actif sert uniquement de garde de parcours et de tampon non envoyé", async () => {
  const app = await read("app/PitikApp.tsx");
  const activeBeforeLegacy = between(app, "export default function PitikApp", "function DemoPersonDetail");
  const activeAfterLegacy = between(app, "function ReferenceScreen(", "function ValidationScreenLegacy");
  const active = `${activeBeforeLegacy}\n${activeAfterLegacy}`;
  assert.match(active, /pitik-search-completed/);
  assert.match(active, /PERSON_DRAFT_KEY/);
  assert.match(app, /const PERSON_DRAFT_KEY = "pitik-person-unsent-draft"/);
  assert.match(active, /sessionStorage\.removeItem\(PERSON_DRAFT_KEY\)/);
  assert.doesNotMatch(active, /change-management-demo|reference-directory-demo|new-person-validation-status/);
});

test("la Cagnotte reste désactivée, absente des menus et gardée dans ses routes", async () => {
  const [flags, app, projects, projectDetail, projectAdmin] = await Promise.all([
    read("src/lib/feature-flags.ts"),
    read("app/PitikApp.tsx"),
    read("app/projets/page.tsx"),
    read("app/projets/[id]/page.tsx"),
    read("app/admin/projets/page.tsx"),
  ]);
  assert.match(flags, /cagnotte_enabled:\s*false/);
  assert.match(app, /CAGNOTTE_ENABLED \|\| item\.screen !== "projects"/);
  for (const route of [projects, projectDetail, projectAdmin]) {
    assert.match(route, /if \(!CAGNOTTE_ENABLED\) redirect\("\/"\)/);
  }
});

test("aucun repository actif ne fournit de fallback demo après erreur Supabase", async () => {
  const files = (await sourceFiles("src/lib")).filter((file) => /repository\.ts$/.test(file));
  const sources = await Promise.all(files.map(read));
  assert.doesNotMatch(sources.join("\n"), /demoFundraisingProjects|from\s+["'][^"']*app\/data|demo-\d+/i);
});

test("l’état sauvegardé suit une écriture distante confirmée", async () => {
  const app = await read("app/PitikApp.tsx");
  const persistence = between(app, "const persistRemote = useCallback", "useEffect(() => () =>");
  assert.ok(persistence.indexOf("await getFamilyRepository().savePersonFamilyBundle") < persistence.indexOf('setRemoteSaveState("saved")'));
  assert.ok(persistence.indexOf("await getPersonNeedsRepository().savePersonNeeds") < persistence.indexOf('setRemoteSaveState("saved")'));
  assert.ok(persistence.indexOf('setRemoteSaveState("saved")') < persistence.indexOf("succeeded = true"));
});

test("toutes les routes privées passent par la garde Auth et les rôles", async () => {
  const app = await read("app/PitikApp.tsx");
  assert.match(app, /protectedAreaForScreen\(screen\)/);
  assert.match(app, /auth\.status === "authenticated" && canAccessArea/);
  assert.match(app, /needsAuthentication[\s\S]*router\.replace\("\/connexion"\)/);
  assert.match(app, /screen === "supportAdmin"[\s\S]*return "functional_admin"/);
});

test("/aide reste publique", async () => {
  const route = await read("app/aide/page.tsx");
  assert.match(route, /SupportPublicPage/);
  assert.doesNotMatch(route, /PitikApp|redirect|Auth/);
});

test("/admin/aide reste protégée functional_admin", async () => {
  const [route, app] = await Promise.all([
    read("app/admin/aide/page.tsx"),
    read("app/PitikApp.tsx"),
  ]);
  assert.match(route, /screen="supportAdmin"/);
  assert.match(app, /if \(screen === "supportAdmin"\) return "functional_admin"/);
});

test("les photos utilisent le bucket privé et des URL signées", async () => {
  const [repository, migration] = await Promise.all([
    read("src/lib/profile-photo-repository.ts"),
    read("supabase/migrations/202607310006_profile_photo_storage.sql"),
  ]);
  assert.match(repository, /PROFILE_PHOTO_BUCKET = "pitikorana-private"/);
  assert.match(repository, /createSignedUrl/);
  assert.doesNotMatch(repository, /getPublicUrl/);
  assert.match(migration, /insert into storage\.buckets[\s\S]*'pitikorana-private',[\s\S]*'pitikorana-private',[\s\S]*false,/i);
});

test("aucun secret service_role n’est présent côté navigateur", async () => {
  const files = [
    ...(await sourceFiles("app")).filter((file) => !/^app[\\/]api[\\/]/.test(file)),
    ...await sourceFiles("src"),
  ];
  const sources = await Promise.all(files.map(read));
  assert.doesNotMatch(sources.join("\n"), /service[_-]?role|sb_secret|supabase_service/i);
  const serverRoute = await read("app/api/auth/complete-password-change/route.ts");
  assert.match(serverRoute, /process\.env\.SUPABASE_SERVICE_ROLE_KEY/);
  assert.doesNotMatch(serverRoute, /NEXT_PUBLIC_SUPABASE_SERVICE/);
});

test("les repositories PITIK’ORANA ne ciblent jamais le schéma public", async () => {
  const files = (await sourceFiles("src/lib")).filter((file) => /repository\.ts$/.test(file));
  const sources = await Promise.all(files.map(read));
  assert.doesNotMatch(sources.join("\n"), /\.schema\(\s*["']public["']\s*\)/);
  assert.match(await read("src/lib/supabase.ts"), /PITIKORANA_DB_SCHEMA = "pitikorana"/);
});

test("les compteurs visibles de l’export sont calculés depuis Supabase", async () => {
  const app = await read("app/PitikApp.tsx");
  const exportScreen = app.slice(app.lastIndexOf("function ExportScreen("));
  assert.match(exportScreen, /getCensusPersonRepository\(\)\.listPersons\(\)/);
  assert.match(exportScreen, /records\.filter/);
  assert.match(exportScreen, /records\.length/);
  assert.doesNotMatch(exportScreen, />78%<|>5\s*\{t\.recordCount\}|31\/07\/2026|export-demo/);
});

test("les routes prototype ne sont accessibles depuis aucun menu actif", async () => {
  const app = await read("app/PitikApp.tsx");
  const navigation = between(app, "const allNavItems", "function isScreenActive");
  assert.doesNotMatch(navigation, /demo|prototype/i);
  assert.match(navigation, /CAGNOTTE_ENABLED \|\| item\.screen !== "projects"/);
});

test("les modules métier actifs rechargent tous leurs données depuis leurs repositories Supabase", async () => {
  const [app, validation, community, needs, support] = await Promise.all([
    read("app/PitikApp.tsx"),
    read("app/components/validation-workspace.tsx"),
    read("app/components/community-functions.tsx"),
    read("app/components/person-needs.tsx"),
    read("app/components/support.tsx"),
  ]);
  assert.match(app, /getCensusPersonRepository/);
  assert.match(app, /getPersonContactRepository/);
  assert.match(app, /getFamilyRepository/);
  assert.match(app, /getProfilePhotoRepository/);
  assert.match(validation, /getValidationRepository/);
  assert.match(community, /getCommunityFunctionsRepository/);
  assert.match(needs, /getPersonNeedsRepository/);
  assert.match(support, /getSupportRepository/);
});

test("le diagnostic final produit un seul résultat et reste strictement en lecture seule", async () => {
  const sql = await read("outputs/SQL_DIAGNOSTIC_FINAL_PITIKORANA_SINGLE_RESULT.sql");
  const withoutComments = sql.replace(/--.*$/gm, "");
  assert.equal((withoutComments.match(/;/g) ?? []).length, 1);
  assert.match(sql, /TABLE_RLS/);
  assert.match(sql, /SECURITY_DEFINER/);
  assert.match(sql, /pitikorana-private/);
  assert.match(sql, /CAGNOTTE_TABLE/);
  assert.doesNotMatch(withoutComments, /\b(?:insert|update|delete|alter|drop|create|grant|revoke|truncate)\s+(?:into\s+|table\s+|policy\s+|function\s+|on\s+)?/i);
});
