import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { censusPersonToEntryValues, entryValuesToCensusDraft } from "../src/lib/census-person-mapping.ts";
import { PublicRegistrationValidationError, validatePublicRegistration, validatePublicRegistrationDraft } from "../src/lib/public-registration-repository.ts";

const read = (path) => readFile(new URL(path, import.meta.url), "utf8");
const root = "../";
const paths = {
  form: `${root}app/PitikApp.tsx`, messages: `${root}app/i18n.ts`, mapping: `${root}src/lib/census-person-mapping.ts`,
  census: `${root}src/lib/census-person-repository.ts`, family: `${root}src/lib/family-repository.ts`,
  publicRepository: `${root}src/lib/public-registration-repository.ts`, admin: `${root}app/components/public-registration-admin-detail.tsx`,
  migration: `${root}supabase/migrations/202608010004_ancestry_identification_status.sql`,
  manual: `${root}outputs/202608010004_ancestry_identification_status_MANUAL_READY.sql`,
  diagnostic: `${root}outputs/SQL_DIAGNOSTIC_ANCESTRY_IDENTIFICATION_STATUS_SINGLE_RESULT.sql`,
};

const publicInput = (overrides = {}) => ({
  clientRequestId: "10000000-0000-4000-8000-000000000001", searchQuery: "Rakoto Jean", existingCandidateToken: null,
  familyName: "RAKOTO", givenNames: "Jean", usageName: "", sex: "male", birthDate: "", birthYear: "1990",
  birthPlace: "Falimanjaka", lifeStatus: "living", phone: "034 00 000 00", email: "jean@example.test",
  currentAddress: "", preferredContact: "sms", razambeId: "", taranakaId: "", sampanaId: "",
  razambeIdentificationStatus: "to_identify", taranakaIdentificationStatus: "to_identify",
  proposedRazambeName: "", proposedTaranakaName: "",
  relatives: [
    { kind: "father", query: "Rakoto Paul", existingCandidateToken: null, provisionalName: "RAKOTO Paul" },
    { kind: "mother", query: "Rasoa Marie", existingCandidateToken: null, provisionalName: "RASOA Marie" },
  ],
  consentVerification: true, consentFamilyLinks: true, consentReservedAccess: true,
  fullRecord: { paternalGrandfather: "Rakoto Be", originVillage: "Falimanjaka", confirmingPerson: "Rasoa" }, website: "", ...overrides,
});

test("Razambe connu et Taranaka à identifier sont indépendants", () => {
  const razambe = "20000000-0000-4000-8000-000000000001";
  const draft = entryValuesToCensusDraft({ razambeIdentificationStatus: "known", taranakaIdentificationStatus: "to_identify", razambe, taranaka: "20000000-0000-4000-8000-000000000002", sampana: "20000000-0000-4000-8000-000000000003" }, "draft");
  assert.equal(draft.razambeId, razambe);
  assert.equal(draft.taranakaId, null);
  assert.equal(draft.sampanaId, null);
  assert.equal(draft.razambeIdentificationStatus, "known");
  assert.equal(draft.taranakaIdentificationStatus, "to_identify");
});

test("Razambe et Taranaka à identifier n'inventent aucune référence", () => {
  const draft = entryValuesToCensusDraft({ razambeIdentificationStatus: "to_identify", taranakaIdentificationStatus: "to_identify", razambe: "ancien", taranaka: "ancien", sampana: "ancien" }, "draft");
  assert.equal(draft.razambeId, null);
  assert.equal(draft.taranakaId, null);
  assert.equal(draft.sampanaId, null);
});

test("les deux statuts et les indices survivent à la sauvegarde et relecture", () => {
  const values = censusPersonToEntryValues({
    id: "person-1", familyName: "RAKOTO", givenName: "Jean", usageName: "", alternateNames: [], sex: "male", lifeStatus: "living",
    deathDate: null, deathYear: null, birthDate: null, birthYear: null, birthPlace: "", currentAddress: "", currentCity: "", currentRegion: "", currentCountry: "",
    razambeId: "r1", taranakaId: null, sampanaId: null, razambeIdentificationStatus: "known", taranakaIdentificationStatus: "to_identify",
    paternalGrandfather: "Rakoto Be", paternalGrandmother: "", maternalGrandfather: "", maternalGrandmother: "", originVillage: "Falimanjaka", confirmingPerson: "Rasoa",
    ancestryPreferredContact: "whatsapp", ancestryPhone: "", ancestryWhatsapp: "0340000000", ancestryEmail: "",
    activityIds: [], activityDomainIds: [], skillIds: [], shareableSkillIds: [], interestIds: [], status: "draft", createdAt: "", updatedAt: "", createdBy: null, updatedBy: null,
    razambeName: "R1", taranakaName: "", sampanaName: "",
  });
  assert.equal(values.razambeIdentificationStatus, "known");
  assert.equal(values.taranakaIdentificationStatus, "to_identify");
  assert.equal(values.paternalGrandfather, "Rakoto Be");
  assert.equal(values.originVillage, "Falimanjaka");
  assert.equal(values.preferredContact, "whatsapp");
  assert.equal(values.whatsapp, "0340000000");
});

test("une proposition publique de Razambe reste dans le payload", () => {
  const result = validatePublicRegistration(publicInput({ razambeIdentificationStatus: "known", proposedRazambeName: "Razambe proposé" }));
  assert.equal(result.razambeId, "");
  assert.equal(result.proposedRazambeName, "Razambe proposé");
});

test("une proposition publique de Taranaka reste dans le payload", () => {
  const result = validatePublicRegistration(publicInput({ taranakaIdentificationStatus: "known", proposedTaranakaName: "Taranaka proposé" }));
  assert.equal(result.taranakaId, "");
  assert.equal(result.proposedTaranakaName, "Taranaka proposé");
});

test("une référence déclarée connue exige une sélection ou une proposition", () => {
  assert.throws(() => validatePublicRegistration(publicInput({ razambeIdentificationStatus: "known" })), (error) => error instanceof PublicRegistrationValidationError && error.reason === "family_required");
  assert.throws(() => validatePublicRegistration(publicInput({ taranakaIdentificationStatus: "known" })), (error) => error instanceof PublicRegistrationValidationError && error.reason === "family_required");
});

test("le brouillon public normalise séparément les références inconnues", () => {
  const draft = validatePublicRegistrationDraft(publicInput({ razambeId: "r", taranakaId: "t", sampanaId: "s", proposedRazambeName: "x", proposedTaranakaName: "y" }));
  assert.equal(draft.razambeId, ""); assert.equal(draft.taranakaId, ""); assert.equal(draft.sampanaId, "");
  assert.equal(draft.proposedRazambeName, ""); assert.equal(draft.proposedTaranakaName, "");
});

test("le formulaire affiche et exige deux choix séparés", async () => {
  const [form, messages] = await Promise.all([read(paths.form), read(paths.messages)]);
  for (const key of ["razambeIdentificationStatus", "taranakaIdentificationStatus", "proposedRazambeName", "proposedTaranakaName"]) assert.ok(form.includes(key), key);
  assert.match(form, /name="razambe-identification"/);
  assert.match(form, /name="taranaka-identification"/);
  assert.match(form, /const ancestryRequiredFields = \[/);
  for (const key of ["razambeIdentificationQuestion", "taranakaIdentificationQuestion", "identificationToIdentify"]) assert.equal(messages.match(new RegExp(`${key}:`, "g"))?.length, 2);
});

test("le contexte public ne passe jamais par proposeReferenceNode", async () => {
  const form = await read(paths.form);
  const start = form.indexOf("if (isPublicRegistration) {", form.indexOf("const addNewReference"));
  const end = form.indexOf("    try {", start);
  const publicBranch = form.slice(start, end);
  assert.match(publicBranch, /proposedRazambeName/);
  assert.match(publicBranch, /proposedTaranakaName/);
  assert.match(publicBranch, /return;/);
  assert.doesNotMatch(publicBranch, /proposeReferenceNode/);
});

test("le payload privé et le stockage conservent statuts et indices", async () => {
  const [mapping, census, family] = await Promise.all([read(paths.mapping), read(paths.census), read(paths.family)]);
  for (const field of ["razambeIdentificationStatus", "taranakaIdentificationStatus", "paternalGrandfather", "maternalGrandmother", "originVillage", "confirmingPerson", "ancestryPreferredContact", "ancestryWhatsapp"]) assert.ok(mapping.includes(field) || census.includes(field), field);
  assert.match(census, /razambe_identification_status/);
  assert.match(census, /taranaka_identification_status/);
  assert.match(family, /values\.razambeIdentificationStatus === "known"/);
  assert.match(family, /values\.taranakaIdentificationStatus === "known"/);
});

test("l'administration affiche séparément statuts, propositions et indices", async () => {
  const admin = await read(paths.admin);
  for (const field of ["razambeIdentificationStatus", "taranakaIdentificationStatus", "proposedRazambeName", "proposedTaranakaName", "paternalGrandfather", "originVillage", "confirmingPerson", "preferredContact"]) assert.ok(admin.includes(field), field);
});

test("la migration 004 est indépendante, idempotente et n'insère aucun référentiel public", async () => {
  const [migration, manual, diagnostic] = await Promise.all([read(paths.migration), read(paths.manual), read(paths.diagnostic)]);
  assert.equal(manual, migration);
  assert.match(migration, /add column if not exists razambe_identification_status/);
  assert.match(migration, /add column if not exists taranaka_identification_status/);
  assert.doesNotMatch(migration, /insert into pitikorana\.family_reference_nodes/i);
  assert.match(migration, /proposedRazambeName/);
  assert.match(migration, /proposedTaranakaName/);
  assert.match(migration, /^--[\s\S]*\nbegin;/);
  assert.match(migration, /commit;\s*$/);
  assert.equal(diagnostic.match(/\bselect jsonb_build_object\(/gi)?.length, 1);
});
