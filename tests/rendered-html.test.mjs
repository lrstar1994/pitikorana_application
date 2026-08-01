import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const root = new URL("../", import.meta.url);

test("le pilote contient toutes les routes attendues", async () => {
  const routes = [
    "app/connexion/page.tsx",
    "app/fanisana/page.tsx",
    "app/fanisana/hikaroka/page.tsx",
    "app/fanisana/vaovao/page.tsx",
    "app/fanisana/olona/[id]/page.tsx",
    "app/fanisana/tsy-feno/page.tsx",
    "app/razambe-taranaka-sampana/page.tsx",
    "app/fanamarinana/page.tsx",
    "app/admin/page.tsx",
    "app/projets/page.tsx",
    "app/projets/[id]/page.tsx",
    "app/admin/projets/page.tsx",
    "app/export/page.tsx",
  ];

  for (const route of routes) {
    const source = await readFile(new URL(route, root), "utf8");
    assert.match(source, /PitikApp|redirect/);
  }
});

test("les règles métier sensibles sont présentes", async () => {
  const [app, i18n, generation, migration] = await Promise.all([
    readFile(new URL("app/PitikApp.tsx", root), "utf8"),
    readFile(new URL("app/i18n.ts", root), "utf8"),
    readFile(new URL("src/lib/generation.ts", root), "utf8"),
    readFile(new URL("supabase/migrations/202607260001_pitikorana_pilot.sql", root), "utf8"),
  ]);

  assert.match(app, /pitik-search-completed/);
  assert.match(i18n, /Miandry ny faneken’ilay olona/);
  assert.match(generation, /return 1/);
  assert.match(migration, /enable row level security/i);
  assert.match(migration, /audit_logs/);
});

test("l’interface utilise exclusivement les traductions MG et FR", async () => {
  const [app, i18n, layout, data] = await Promise.all([
    readFile(new URL("app/PitikApp.tsx", root), "utf8"),
    readFile(new URL("app/i18n.ts", root), "utf8"),
    readFile(new URL("app/layout.tsx", root), "utf8"),
    readFile(new URL("app/data.ts", root), "utf8"),
  ]);

  assert.match(i18n, /Fanisana eny an-toerana/);
  assert.match(i18n, /Collecte sur le terrain/);
  assert.match(i18n, /Voatahiry farany : \[heure\]/);
  assert.match(i18n, /Fisy feno/);
  assert.match(i18n, /Fisy tsy feno/);
  assert.match(i18n, /Fahavitan’ny fisy/);
  assert.match(i18n, /Fisy mety hitovy/);
  assert.doesNotMatch(i18n.slice(0, i18n.indexOf("  fr: {")), /fiche|ho an’ny fanisana voalohany/i);
  assert.match(app, /searchInput/);
  assert.match(app, /getCensusPersonRepository\(\)\.searchPersons/);
  assert.match(app, /pendingOnly/);
  assert.match(app, /submitProposal/);
  assert.match(app, /row-action-menu/);
  assert.match(i18n, /Hanampy zana-drafitra/);
  assert.match(i18n, /Ajouter un sous-élément/);
  assert.match(i18n, /Hanitsy ny fisy/);
  assert.match(i18n, /Modifier la fiche/);
  assert.match(i18n, /Handefa ny fangatahana fanitsiana/);
  assert.match(i18n, /Envoyer la demande de correction/);
  assert.match(app, /CorrectionRequestPanel/);
  assert.match(app, /CorrectionValidationPanel/);
  assert.match(i18n, /Fetin’ny Taranaka — Falimanjaka/);
  assert.match(i18n, /Fête des Taranaka — Falimanjaka/);
  assert.match(layout, /lang="mg"/);
  assert.match(layout, /translate="no"/);
  assert.doesNotMatch(app, />\s*(Collecte sur le terrain|Fanisana eny an-toerana)\s*</);

  const forbidden = /PAON|Comtes locaux|Certification|Ascendance\s*\/\s*Lignée\s*\/\s*Branche|Un jeu de trônes|Shawn O.?Neill|Mardi de la Laine|ascension de Rajon|Seigneur de la Vie|Festival générationnel|Happy/i;
  assert.doesNotMatch(`${app}\n${i18n}\n${data}`, forbidden);
});

test("la migration locale structure les demandes sensibles et leur audit", async () => {
  const migration = await readFile(new URL("supabase/migrations/202607270002_change_management.sql", root), "utf8");
  assert.match(migration, /create table pitikorana\.change_requests/i);
  assert.match(migration, /create table pitikorana\.change_request_items/i);
  assert.match(migration, /relationship_id uuid references pitikorana\.person_relationships/i);
  assert.match(migration, /proposed_person_id uuid references pitikorana\.people/i);
  assert.match(migration, /create table pitikorana\.validation_decisions/i);
  assert.match(migration, /create table pitikorana\.file_attachments/i);
  assert.match(migration, /audit_change_request_decision/i);
  assert.doesNotMatch(migration, /\bpublic\./i);
});

test("le nouveau formulaire est structuré, autosauvegardé et soumis à validation", async () => {
  const [app, i18n] = await Promise.all([
    readFile(new URL("app/PitikApp.tsx", root), "utf8"),
    readFile(new URL("app/i18n.ts", root), "utf8"),
  ]);
  assert.match(app, /PERSON_DRAFT_KEY/);
  assert.match(app, /setTimeout\(\(\) =>/);
  assert.match(app, /pending_validation/);
  assert.match(app, /pitik-new-person-validation-status/);
  assert.match(app, /draft-new-person/);
  assert.match(app, /decideRecord/);
  assert.match(app, /ReferenceProposalDialog/);
  assert.match(app, /newReferenceOption/);
  assert.match(app, /birthDatePlaceholder/);
  assert.match(i18n, /JJ\/MM\/AAAA/);
  assert.match(i18n, /Ou année seulement si la date exacte est inconnue/);
  assert.match(i18n, /Quel est votre lien avec Falimanjaka \?/);
  assert.match(i18n, /Enregistrer la fiche/);
  assert.match(i18n, /Terminer et envoyer pour validation/);
  assert.match(i18n, /Homme/);
  assert.match(i18n, /Femme/);
  assert.match(i18n, /Mbola velona/);
  assert.match(i18n, /Efa nodimandry/);
});

test("le menu du référentiel expose toutes les actions fonctionnelles", async () => {
  const [app, i18n, management] = await Promise.all([
    readFile(new URL("app/PitikApp.tsx", root), "utf8"),
    readFile(new URL("app/i18n.ts", root), "utf8"),
    readFile(new URL("src/lib/reference-management.ts", root), "utf8"),
  ]);
  for (const action of ["view", "edit", "alias", "child", "pending", "people", "history"]) {
    assert.match(app, new RegExp(`onAction\\(\"${action}\"`));
  }
  assert.match(i18n, /Marquer à vérifier/);
  assert.match(i18n, /Historique/);
  assert.match(management, /correction_requested/);
  assert.match(management, /parent_changed/);
  assert.match(management, /status_changed/);
});
