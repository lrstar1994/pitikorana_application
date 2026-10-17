import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  formatDateInput,
  formatIsoDateToDisplay,
  isValidDisplayDate,
  normalizeStoredDateToIso,
  parseDisplayDateToIso,
} from "../src/lib/date-input.ts";
import {
  censusPersonToEntryValues,
  entryValuesToCensusDraft,
} from "../src/lib/census-person-mapping.ts";

test("ajoute automatiquement les separateurs pendant la frappe", () => {
  assert.equal(formatDateInput("1"), "1");
  assert.equal(formatDateInput("12"), "12");
  assert.equal(formatDateInput("120"), "12/0");
  assert.equal(formatDateInput("1208"), "12/08");
  assert.equal(formatDateInput("12082"), "12/08/2");
  assert.equal(formatDateInput("12082026"), "12/08/2026");
});

test("accepte le collage formate ou compose de huit chiffres", () => {
  assert.equal(formatDateInput("12/08/2026"), "12/08/2026");
  assert.equal(formatDateInput("12082026"), "12/08/2026");
  assert.equal(formatDateInput("12a08b2026xyz"), "12/08/2026");
  assert.equal(formatDateInput("120820261234"), "12/08/2026");
});

test("la suppression et la correction conservent une valeur partielle naturelle", () => {
  assert.equal(formatDateInput("12/08/202"), "12/08/202");
  assert.equal(formatDateInput("12/08/20"), "12/08/20");
  assert.equal(formatDateInput("12/0"), "12/0");
  assert.equal(formatDateInput("12"), "12");
});

test("refuse les dates calendaires impossibles", () => {
  assert.equal(isValidDisplayDate("31/02/2026"), false);
  assert.equal(isValidDisplayDate("32/01/2026"), false);
  assert.equal(isValidDisplayDate("00/01/2026"), false);
  assert.equal(isValidDisplayDate("12/13/2026"), false);
});

test("respecte les annees bissextiles", () => {
  assert.equal(isValidDisplayDate("29/02/2024"), true);
  assert.equal(isValidDisplayDate("29/02/2025"), false);
  assert.equal(isValidDisplayDate("29/02/2000"), true);
  assert.equal(isValidDisplayDate("29/02/1900"), false);
});

test("convertit strictement affichage et stockage ISO", () => {
  assert.equal(parseDisplayDateToIso("12/08/2026"), "2026-08-12");
  assert.equal(parseDisplayDateToIso("31/02/2026"), null);
  assert.equal(formatIsoDateToDisplay("2026-08-12"), "12/08/2026");
  assert.equal(formatIsoDateToDisplay("2026-08-12T00:00:00.000Z"), "12/08/2026");
  assert.equal(normalizeStoredDateToIso("12/08/2026"), "2026-08-12");
  assert.equal(normalizeStoredDateToIso("2026-08-12"), "2026-08-12");
});

test("la sauvegarde met les dates en ISO et la relecture les remet en JJ/MM/AAAA", () => {
  const draft = entryValuesToCensusDraft({
    familyName: "TEST",
    givenName: "Date",
    lifeStatus: "dead",
    birthDate: "12/08/2026",
    birthYear: "",
    deathDate: "29/02/2024",
    deathYear: "",
  }, "draft");
  assert.equal(draft.birthDate, "2026-08-12");
  assert.equal(draft.deathDate, "2024-02-29");
  const restored = censusPersonToEntryValues({
    id: "00000000-0000-4000-8000-000000000001",
    familyName: "TEST", givenName: "Date", usageName: "", alternateNames: [], sex: "",
    lifeStatus: "deceased", deathDate: draft.deathDate, deathYear: null,
    birthDate: draft.birthDate, birthYear: null, birthPlace: "",
    currentAddress: "", currentCity: "", currentRegion: "", currentCountry: "",
    razambeId: null, taranakaId: null, sampanaId: null, razambeIdentificationStatus: "to_identify", taranakaIdentificationStatus: "to_identify",
    paternalGrandfather: "", paternalGrandmother: "", maternalGrandfather: "", maternalGrandmother: "",
    originVillage: "", confirmingPerson: "", activityIds: [], activityDomainIds: [], skillIds: [],
    shareableSkillIds: [], interestIds: [], status: "draft", duplicateStatus: "none",
    source: "field_declaration", isProvisional: false, createdAt: "2026-08-01T00:00:00Z",
    updatedAt: "2026-08-01T00:00:00Z", razambeName: "", taranakaName: "", sampanaName: "",
  });
  assert.equal(restored.birthDate, "12/08/2026");
  assert.equal(restored.deathDate, "29/02/2024");
});

test("les champs annee seule restent des champs AAAA independants", async () => {
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  const editor = await readFile(new URL("../app/components/family-link-editor.tsx", import.meta.url), "utf8");
  assert.match(app, /deathYear[\s\S]{0,300}maxLength=\{4\}[\s\S]{0,80}placeholder="AAAA"/);
  assert.match(app, /birthYear[\s\S]{0,180}maxLength=\{4\}[\s\S]{0,80}placeholder="AAAA"/);
  assert.match(editor, /deathYear[\s\S]{0,220}maxLength=\{4\}[\s\S]{0,80}placeholder="AAAA"/);
});

test("toutes les saisies actives de date complete utilisent le composant partage", async () => {
  const files = await Promise.all([
    "../app/PitikApp.tsx",
    "../app/components/family-link-editor.tsx",
    "../app/components/community-functions.tsx",
    "../app/components/fundraising.tsx",
    "../app/components/validation-workspace.tsx",
  ].map((path) => readFile(new URL(path, import.meta.url), "utf8")));
  assert.equal(files.some((source) => /type="date"/.test(source)), false);
  assert.match(files[0], /fullRecord: publicFullRecordWithIsoDates\(values\)/);
  assert.match(files[0], /deathDate: publicDateToIso\(relative\.deathDate/);
  for (const source of files) assert.match(source, /DateInput/);
  const component = await readFile(new URL("../app/components/date-input.tsx", import.meta.url), "utf8");
  assert.match(component, /placeholder="JJ\/MM\/AAAA"/);
  assert.match(component, /inputMode="numeric"/);
  assert.match(component, /maxLength=\{10\}/);
});
test("les affichages UUID et administratifs convertissent les dates ISO", async () => {
  const [app, admin] = await Promise.all([
    readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/public-registration-admin-detail.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(app, /formatIsoDateToDisplay\(person\.birthDate\)/);
  assert.match(admin, /key === "birthDate" \|\| key === "deathDate"/);
  assert.match(admin, /formatIsoDateToDisplay\(String\(item\)\)/);
});