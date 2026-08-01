import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  joinSelection,
  reconcileShareableSkills,
  splitSelection,
} from "../src/lib/profile-selection.ts";
import {
  activityCategories,
  activityDomainCategories,
  flattenTaxonomy,
  interestCategories,
  skillCategories,
} from "../app/i18n-profile-taxonomy.ts";

test("une ou plusieurs activités utilisent des identifiants stables", () => {
  const activities = flattenTaxonomy(activityCategories("fr"));
  const teaching = activities.find((entry) => entry.label === "Enseignant");
  const trade = activities.find((entry) => entry.label === "Commerçant");
  assert.equal(teaching?.id, "activity.education.01");
  assert.equal(trade?.id, "activity.trade.01");
  assert.deepEqual(splitSelection(joinSelection([teaching.id, trade.id])), [teaching.id, trade.id]);
});

test("les domaines sont multiples, alphabétiques et traduits", () => {
  const french = flattenTaxonomy(activityDomainCategories("fr"));
  const malagasy = flattenTaxonomy(activityDomainCategories("mg"));
  assert.equal(french.length, 31);
  assert.equal(french[0].label, "Action sociale");
  assert.equal(french.find((entry) => entry.id === "domain.digital")?.label, "Informatique et numérique");
  assert.equal(malagasy.find((entry) => entry.id === "domain.digital")?.label, "Informatika sy nomerika");
});

test("les compétences partageables restent limitées aux compétences déclarées", () => {
  const skills = joinSelection(["skill.finance.01", "skill.digital.03", "skill.craft.13"]);
  const shareable = joinSelection(["skill.finance.01", "skill.digital.03", "skill.other.01"]);
  const result = reconcileShareableSkills(skills, shareable);
  assert.equal(result.value, "skill.finance.01|skill.digital.03");
  assert.equal(result.removed, true);
});

test("retirer une compétence retire son choix partageable associé", () => {
  const result = reconcileShareableSkills("skill.digital.03", "skill.finance.01|skill.digital.03");
  assert.deepEqual(splitSelection(result.value), ["skill.digital.03"]);
  assert.equal(result.removed, true);
});

test("les listes complètes contiennent Autre et les centres d’intérêt multiples", () => {
  const activities = flattenTaxonomy(activityCategories("fr"));
  const skills = flattenTaxonomy(skillCategories("fr"));
  const interests = flattenTaxonomy(interestCategories("fr"));
  assert.ok(activities.some((entry) => entry.id === "activity.other.specify"));
  assert.ok(skills.some((entry) => entry.id === "skill.other.specify"));
  assert.ok(interests.some((entry) => entry.id === "interest.other.specify"));
  assert.ok(interests.length >= 120);
});

test("le profil vide ne participe pas aux champs obligatoires ni au blocage de l’envoi", async () => {
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  const requiredExpression = app.match(/const missingRequired = ([\s\S]*?);\n  const missingConsents/)?.[1] ?? "";
  assert.doesNotMatch(requiredExpression, /currentActivity|activityDomain|skills|shareableSkills|interests|training|previousExperiences|diplomasLearning/);
  assert.match(app, /profileStatus: EntrySectionStatus[\s\S]*"optional_empty"/);
  assert.match(app, /disabled=\{props\.busy \|\| props\.submitted \|\| props\.missingRequired > 0\}/);
});

test("la situation professionnelle est absente de l’interface et des champs modifiables", async () => {
  const files = await Promise.all([
    readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/i18n.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/change-management.ts", import.meta.url), "utf8"),
  ]);
  const source = files.join("\n");
  assert.doesNotMatch(source, /Situation professionnelle|Toe-draharaha amin’ny asa|employmentSituation|employmentStatus/);
});
