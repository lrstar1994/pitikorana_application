import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import test from "node:test";

const appPath = new URL("../app/PitikApp.tsx", import.meta.url);
const i18nPath = new URL("../app/i18n.ts", import.meta.url);
const cssPath = new URL("../app/globals.css", import.meta.url);
const identityAssetPath = new URL("../public/fjkm-falimanjaka-identity.png", import.meta.url);
const familyAssetPath = new URL("../public/pitikorana-family-community.png", import.meta.url);
const brandAssetPath = new URL("../public/pitikorana-brand-banner.jpg", import.meta.url);

function loginSource(appSource) {
  return appSource.slice(appSource.indexOf("function Login("), appSource.indexOf("function Dashboard("));
}

test("la page de connexion conserve la chaîne Supabase Auth existante", async () => {
  const login = loginSource(await readFile(appPath, "utf8"));

  assert.match(login, /auth\.signIn\(email\.trim\(\), password\)/);
  assert.match(login, /defaultRouteForRoles\(next\.roles\)/);
  assert.match(login, /href="\/mot-de-passe-oublie"/);
  assert.match(login, /next\.errorCode === "invalid_credentials"/);
  assert.match(login, /href="\/aide"/);
  assert.match(login, /login-parish-name/);
  assert.match(login, /t\.appSubtitle/);
  assert.doesNotMatch(login, /t\.loginHelp/);
  assert.doesNotMatch(login, /login-fjkm-mark/);
  assert.match(login, /src="\/pitikorana-brand-banner\.jpg"/);
  assert.doesNotMatch(login, /login-brand-emblem/);
  assert.match(login, /t\.loginVisitorPrompt/);
  assert.match(login, /t\.loginVisitorDiscover/);
  assert.match(login, /href="\/decouvrir"/);
});

test("la vitrine affiche uniquement les cinq fonctions demandées", async () => {
  const login = loginSource(await readFile(appPath, "utf8"));
  const expectedKeys = [
    "loginFeatureGenealogy",
    "loginFeatureNews",
    "loginFeatureSkills",
    "loginFeatureProjects",
    "loginFeatureParticipation",
  ];

  for (const key of expectedKeys) assert.match(login, new RegExp(`t\\.${key}`));
  assert.doesNotMatch(login, /Cagnotte|Fandaharana|Trombinoscope/);
});

test("les textes institutionnels et d’accessibilité existent en MG et FR", async () => {
  const i18n = await readFile(i18nPath, "utf8");
  const keys = [
    "loginChurchName",
    "loginWelcome",
    "loginVerseOne",
    "loginVerseTwo",
    "loginPrivacy",
    "loginCommunityGrowth",
    "loginAuthManaged",
    "loginShowPassword",
    "loginHidePassword",
    "loginTempleAlt",
    "loginFamilyAlt",
    "loginVisitorPrompt",
    "loginVisitorDiscover",
  ];

  for (const key of keys) {
    assert.equal(i18n.match(new RegExp(`${key}:`, "g"))?.length, 2, `${key} doit exister en MG et FR`);
  }
  assert.match(i18n, /Vos informations familiales sont protégées\./);
  assert.match(i18n, /Voaaro ny mombamomba ny fianakavianao\./);
  assert.match(i18n, /Bienvenue dans l’espace des TARANAKA de FALIMANJAKA/);
  assert.match(i18n, /Tongasoa eto amin’ny sehatry ny TARANAKA ao FALIMANJAKA/);
});

test("le responsive privilégie la connexion et les assets sont disponibles", async () => {
  const [css, identityAsset, familyAsset, brandAsset] = await Promise.all([
    readFile(cssPath, "utf8"),
    stat(identityAssetPath),
    stat(familyAssetPath),
    stat(brandAssetPath),
  ]);

  assert.match(css, /grid-template-columns:\s*minmax\(0, 59fr\) minmax\(380px, 41fr\)/);
  assert.match(css, /@media \(max-width: 900px\)[\s\S]*?\.login-panel \{ order: -1;/);
  assert.match(css, /@media \(max-width: 680px\)[\s\S]*?\.login-panel \{ min-height: 100dvh;/);
  assert.match(css, /object-fit: contain; object-position: center top;/);
  assert.doesNotMatch(css, /\.login-fjkm-mark/);
  assert.ok(identityAsset.size > 100_000);
  assert.ok(familyAsset.size > 100_000);
  assert.ok(brandAsset.size > 50_000);
  assert.match(css, /\.login-brand-hero[^}]*background:\s*#002887;/);
});
