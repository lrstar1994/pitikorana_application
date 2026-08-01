import assert from "node:assert/strict";
import { readFile, stat } from "node:fs/promises";
import test from "node:test";

const pagePath = new URL("../app/decouvrir/page.tsx", import.meta.url);
const appPath = new URL("../app/PitikApp.tsx", import.meta.url);
const i18nPath = new URL("../app/i18n.ts", import.meta.url);
const cssPath = new URL("../app/globals.css", import.meta.url);
const officialAssetPath = new URL("../public/fjkm-falimanjaka-banner.jpg", import.meta.url);
const brandAssetPath = new URL("../public/pitikorana-brand-banner.jpg", import.meta.url);
const familyAssetPath = new URL("../public/pitikorana-family-portrait.png", import.meta.url);

test("la route /decouvrir est publique et reliée depuis /connexion", async () => {
  const [page, app] = await Promise.all([readFile(pagePath, "utf8"), readFile(appPath, "utf8")]);
  assert.match(page, /^"use client";/);
  assert.match(app, /href="\/decouvrir"/);
  assert.match(page, /href="\/connexion"/);
  assert.doesNotMatch(page, /auth|supabase|redirect\(/i);
});

test("la page expose exactement les cinq fonctionnalités disponibles demandées", async () => {
  const page = await readFile(pagePath, "utf8");
  const availableBlock = page.slice(page.indexOf("const availableFeatures"), page.indexOf("const upcomingFeatures"));
  assert.equal(availableBlock.match(/description:/g)?.length, 5);
  for (const key of ["loginFeatureGenealogy", "loginFeatureNews", "loginFeatureSkills", "loginFeatureProjects", "loginFeatureParticipation"]) {
    assert.match(availableBlock, new RegExp(key));
  }
  assert.doesNotMatch(page, /Cagnotte/);
});

test("les compteurs et Razambe restent sans donnée inventée", async () => {
  const [page, i18n] = await Promise.all([readFile(pagePath, "utf8"), readFile(i18nPath, "utf8")]);
  assert.match(page, /t\.discoverUpdating/);
  assert.match(page, /t\.discoverRazambeUnavailable/);
  assert.match(i18n, /En cours de mise à jour/);
  assert.match(i18n, /La liste sera prochainement disponible\./);
  assert.doesNotMatch(page, /\.from\(|fetch\(|usePeople|Razambe Andri|1256|1 256/);
});

test("le contenu public est bilingue et le bouton d’inscription reste préparé", async () => {
  const [page, i18n] = await Promise.all([readFile(pagePath, "utf8"), readFile(i18nPath, "utf8")]);
  for (const key of ["discoverTitle", "discoverIntroduction", "discoverAvailableTitle", "discoverUpcomingTitle", "discoverCommunityTitle", "discoverRazambeTitle", "discoverSignupTitle", "discoverSignupButton", "discoverSignupNotice"]) {
    assert.equal(i18n.match(new RegExp(`${key}:`, "g"))?.length, 2, `${key} doit exister en MG et FR`);
  }
  assert.match(page, /className="discover-signup-button" href="\/demande-inscription"/);
  assert.doesNotMatch(page, /aria-disabled="true"/);
});

test("les assets officiels et le responsive desktop tablette mobile sont présents", async () => {
  const [page, css, officialAsset, brandAsset, familyAsset] = await Promise.all([
    readFile(pagePath, "utf8"),
    readFile(cssPath, "utf8"),
    stat(officialAssetPath),
    stat(brandAssetPath),
    stat(familyAssetPath),
  ]);
  assert.match(page, /fjkm-falimanjaka-banner\.jpg/);
  assert.match(page, /pitikorana-brand-banner\.jpg/);
  assert.match(page, /pitikorana-family-portrait\.png/);
  assert.ok(officialAsset.size > 100_000);
  assert.ok(brandAsset.size > 50_000);
  assert.ok(familyAsset.size > 100_000);
  assert.match(css, /@media \(max-width: 980px\)[\s\S]*?\.discover-feature-grid \{ grid-template-columns: repeat\(2/);
  assert.match(css, /@media \(max-width: 560px\)[\s\S]*?\.discover-feature-grid, \.discover-upcoming-grid, \.discover-counter-grid \{ grid-template-columns: 1fr;/);
  assert.match(css, /\.discover-page \{[^}]*overflow-x: hidden;/);
});