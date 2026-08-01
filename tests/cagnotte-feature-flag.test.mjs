import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { CAGNOTTE_ENABLED, featureFlags } from "../src/lib/feature-flags.ts";

const root = new URL("../", import.meta.url);

test("le feature flag central désactive temporairement la Cagnotte", () => {
  assert.equal(featureFlags.cagnotte_enabled, false);
  assert.equal(CAGNOTTE_ENABLED, false);
});

test("le menu principal et mobile filtrent l’entrée Projets", async () => {
  const app = await readFile(new URL("app/PitikApp.tsx", root), "utf8");
  assert.match(app, /allNavItems\.filter\(\(item\) =>\s*CAGNOTTE_ENABLED \|\| item\.screen !== "projects"\)/);
  assert.doesNotMatch(
    app.match(/const bottomNavItems[\s\S]*?\);/)?.[0] ?? "",
    /"projects"/,
  );
});

test("aucune carte Cagnotte n’est rendue quand le flag est désactivé", async () => {
  const app = await readFile(new URL("app/PitikApp.tsx", root), "utf8");
  for (const screen of ["projects", "projectDetail", "projectAdmin"]) {
    assert.match(
      app,
      new RegExp(`CAGNOTTE_ENABLED && screen === "${screen}" && <Fundraising`),
    );
  }
});

test("les trois routes directes redirigent vers l’accueil", async () => {
  const routes = [
    "app/projets/page.tsx",
    "app/projets/[id]/page.tsx",
    "app/admin/projets/page.tsx",
  ];
  for (const route of routes) {
    const source = await readFile(new URL(route, root), "utf8");
    assert.match(source, /if \(!CAGNOTTE_ENABLED\) redirect\("\/"\)/);
    assert.match(source, /from "next\/navigation"/);
  }
});

test("PitikApp bloque aussi un écran Cagnotte rendu hors des routes normales", async () => {
  const app = await readFile(new URL("app/PitikApp.tsx", root), "utf8");
  assert.match(app, /if \(!CAGNOTTE_ENABLED && isCagnotteScreen\)[\s\S]*router\.replace\("\/"\)/);
  assert.match(app, /if \(!CAGNOTTE_ENABLED && isCagnotteScreen\) \{\s*return null;/);
});

test("un rôle financier seul n’est plus redirigé vers la gestion des projets", async () => {
  const access = await readFile(new URL("src/lib/access-control.ts", root), "utf8");
  assert.doesNotMatch(access, /\/admin\/projets/);
  assert.match(access, /roles\.includes\("fundraising_manager"\)[\s\S]*return "\/razambe-taranaka-sampana"/);
});

test("les tables, migrations, repositories et composants Cagnotte restent présents", async () => {
  const files = [
    "supabase/migrations/202607300001_cagnotte_projects_base.sql",
    "src/lib/fundraising.ts",
    "app/components/fundraising.tsx",
    "app/i18n-fundraising.ts",
  ];
  for (const file of files) {
    const source = await readFile(new URL(file, root), "utf8");
    assert.ok(source.length > 0, `${file} doit rester disponible`);
  }
});

test("le patch temporaire ne supprime aucune donnée ou table Cagnotte", async () => {
  const flag = await readFile(new URL("src/lib/feature-flags.ts", root), "utf8");
  assert.doesNotMatch(flag, /\b(drop|delete|truncate)\b/i);
  assert.match(flag, /Module Cagnotte temporairement désactivé\. À reprendre dans un lot ultérieur\./);
});

test("la réactivation ne nécessite que le changement du flag central", async () => {
  const [flag, app, projectsRoute] = await Promise.all([
    readFile(new URL("src/lib/feature-flags.ts", root), "utf8"),
    readFile(new URL("app/PitikApp.tsx", root), "utf8"),
    readFile(new URL("app/projets/page.tsx", root), "utf8"),
  ]);
  assert.equal((flag.match(/cagnotte_enabled:/g) ?? []).length, 1);
  assert.match(app, /CAGNOTTE_ENABLED/);
  assert.match(projectsRoute, /CAGNOTTE_ENABLED/);
});
