import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  communityContributionDisplay,
  createFundraisingProject,
  demoConfirmedContributions,
  demoContributionDeclarations,
  demoFundraisingProjects,
  managementContributionDisplay,
  projectMetrics,
  updateFundraisingProject,
} from "../src/lib/fundraising.ts";

const root = new URL("../", import.meta.url);
const temple = demoFundraisingProjects.find((project) => project.id === "project-temple");
const sound = demoFundraisingProjects.find((project) => project.id === "project-sound");
const community = demoFundraisingProjects.find((project) => project.id === "project-community");

test("crée et modifie un projet sans supprimer les autres", () => {
  const created = createFundraisingProject(demoFundraisingProjects, {
    code: "TEST-LOCAL",
    titleMg: "Tetikasa fitsapana",
    titleFr: "Projet de test",
    descriptionMg: "",
    descriptionFr: "",
    targetAmount: null,
    startsOn: "",
    endsOn: "",
    status: "draft",
    displayOrder: 90,
    allowGeneralContributions: false,
  });
  assert.equal(created.length, demoFundraisingProjects.length + 1);
  const id = created.at(-1).id;
  const updated = updateFundraisingProject(created, id, { status: "active", targetAmount: 1_000_000 });
  assert.equal(updated.find((project) => project.id === id).status, "active");
  assert.equal(updated.find((project) => project.id === id).targetAmount, 1_000_000);
});

test("gère les projets avec objectif, sans objectif, actifs, clôturés et archivés", () => {
  assert.equal(sound.targetAmount, null);
  assert.equal(projectMetrics(sound, demoConfirmedContributions).progressPercent, null);
  assert.equal(temple.status, "active");
  assert.ok(["closed", "archived"].includes(
    updateFundraisingProject(demoFundraisingProjects, temple.id, { status: "closed" })
      .find((project) => project.id === temple.id).status,
  ));
  assert.equal(demoFundraisingProjects.find((project) => project.status === "archived").status, "archived");
});

test("le total inclut uniquement les contributions confirmées", () => {
  const metrics = projectMetrics(temple, demoConfirmedContributions);
  assert.equal(metrics.confirmedTotal, 4_850_000);
  assert.equal(metrics.contributionCount, 4);
  assert.equal(demoContributionDeclarations[0].amount, 900_000);
  assert.notEqual(metrics.confirmedTotal, 5_750_000);
});

test("le calcul couvre zéro contribution et le dépassement de l'objectif", () => {
  const empty = { ...temple, id: "project-empty" };
  assert.deepEqual(projectMetrics(empty, demoConfirmedContributions), {
    confirmedTotal: 0,
    remainingAmount: 20_000_000,
    progressPercent: 0,
    contributionCount: 0,
    distinctDonors: 0,
  });
  const exceeded = projectMetrics(community, demoConfirmedContributions);
  assert.equal(exceeded.confirmedTotal, 5_500_000);
  assert.equal(exceeded.progressPercent, 110);
  assert.equal(exceeded.remainingAmount, 0);
});

test("les quatre combinaisons de confidentialité sont indépendantes", () => {
  const contributions = demoConfirmedContributions.slice(0, 4);
  assert.deepEqual(contributions.map(({ donorNameVisible, amountVisible }) => [donorNameVisible, amountVisible]), [
    [true, true],
    [true, false],
    [false, true],
    [false, false],
  ]);
  const labels = { anonymous: "Donateur anonyme", hiddenAmount: "Montant non publié" };
  const displays = contributions.map((contribution) => communityContributionDisplay(contribution, labels));
  assert.deepEqual(displays, [
    { donor: "RAKOTOMALALA Jany", amount: "2 000 000 Ar" },
    { donor: "RAZAFIMANJATO Solo", amount: "Montant non publié" },
    { donor: "Donateur anonyme", amount: "1 000 000 Ar" },
    { donor: "Donateur anonyme", amount: "Montant non publié" },
  ]);
  assert.equal(projectMetrics(temple, contributions).confirmedTotal, 4_850_000);
});

test("la vue de gestion et le reçu conservent les informations réelles", () => {
  for (const contribution of demoConfirmedContributions.slice(0, 4)) {
    const internal = managementContributionDisplay(contribution);
    assert.equal(internal.donor, contribution.donorDisplayName);
    assert.match(internal.amount, /Ar$/);
    assert.equal(internal.paymentReference, contribution.paymentReference);
  }
  const withReceipt = demoConfirmedContributions.find((contribution) => contribution.receiptNumber);
  assert.equal(managementContributionDisplay(withReceipt).receiptNumber, withReceipt.receiptNumber);
});

test("la migration reste isolée, chiffrée, historisée et sans policy ouverte", async () => {
  const sql = await readFile(new URL("supabase/migrations/202607300001_cagnotte_projects_base.sql", root), "utf8");
  for (const table of ["contribution_payment_methods", "fundraising_projects", "contribution_declarations", "contributions"]) {
    assert.match(sql, new RegExp(`create table pitikorana\\.${table}`, "i"));
    assert.match(sql, new RegExp(`alter table pitikorana\\.${table} enable row level security`, "i"));
  }
  assert.doesNotMatch(sql, /\bcreate\s+table\s+public\./i);
  assert.doesNotMatch(sql, /\bcreate\s+(?:unique\s+)?index\s+pitikorana\./i);
  assert.doesNotMatch(sql, /\bcreate\s+policy\b/i);
  assert.doesNotMatch(sql, /\busing\s*\(\s*true\s*\)/i);
  assert.doesNotMatch(sql, /\bgrant\b[^;]*\bto\s+(?:public|anon|authenticated)\b/i);
  assert.match(sql, /donor_name_visible boolean not null default false/gi);
  assert.match(sql, /amount_visible boolean not null default false/gi);
  assert.match(sql, /amount numeric\(18,0\) not null check \(amount > 0\)/gi);
  assert.match(sql, /before delete on pitikorana\.contributions/i);
  assert.match(sql, /references pitikorana\.family_reference_nodes\(id\)/i);
});

test("les vues et traductions MG/FR sont centralisées sans paiement réel", async () => {
  const [ui, i18n] = await Promise.all([
    readFile(new URL("app/components/fundraising.tsx", root), "utf8"),
    readFile(new URL("app/i18n-fundraising.ts", root), "utf8"),
  ]);
  assert.match(i18n, /Projets/);
  assert.match(i18n, /Tetikasa/);
  assert.match(i18n, /Autorisez-vous l’affichage de votre nom parmi les contributeurs \?/);
  assert.match(i18n, /Autorisez-vous l’affichage du montant de votre contribution \?/);
  assert.match(ui, /communityContributionDisplay/);
  assert.match(ui, /managementContributionDisplay/);
  assert.doesNotMatch(`${ui}\n${i18n}`, /API\s+(?:MVola|Orange Money|Airtel Money)|webhook/i);
});
