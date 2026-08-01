import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  persistenceVisualState,
  statusAfterReload,
} from "../src/lib/person-persistence-state.ts";

const visual = (remoteSaveState, submissionState = "idle", recordStatus = "draft") =>
  persistenceVisualState({ remoteSaveState, submissionState, recordStatus });

test("un succès distant réel produit l’état Enregistrée", () => {
  assert.equal(visual("saved"), "saved");
});

test("un échec Supabase ne produit jamais un faux succès", () => {
  assert.equal(visual("error"), "save_error");
  assert.notEqual(visual("error"), "saved");
});

test("une modification après sauvegarde redevient non enregistrée", () => {
  assert.equal(visual("saved"), "saved");
  assert.equal(visual("dirty"), "unsaved");
});

test("une demande réellement créée produit Envoyée pour validation", () => {
  assert.equal(visual("saved", "submitted", "submitted"), "submitted");
});

test("un échec d’envoi reste distinct d’une sauvegarde réussie", () => {
  assert.equal(visual("saved", "error", "draft"), "submission_error");
});

test("une fiche réellement validée produit Validée", () => {
  assert.equal(visual("saved", "idle", "validated"), "validated");
});

test("le reload reconstruit brouillon, attente et validation depuis Supabase", () => {
  assert.equal(statusAfterReload("draft", null), "draft");
  assert.equal(statusAfterReload("draft", "pending"), "submitted");
  assert.equal(statusAfterReload("submitted", "pending"), "submitted");
  assert.equal(statusAfterReload("submitted", "approved"), "validated");
});

test("une autosauvegarde de brouillon ne crée aucun état de validation", () => {
  assert.equal(visual("saved", "idle", "draft"), "saved");
});

test("les actions sont protégées pendant sauvegarde et envoi", async () => {
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  assert.match(app, /submissionInFlightRef\.current \|\| submissionState === "submitting"/);
  assert.match(app, /if \(manualSaveInFlightRef\.current\) return/);
  assert.match(app, /disabled=\{props\.busy\}/);
  assert.match(app, /disabled=\{props\.busy \|\| props\.submitted/);
});

test("les libellés FR et MG distinguent tous les états", async () => {
  const i18n = await readFile(new URL("../app/i18n.ts", import.meta.url), "utf8");
  for (const key of [
    "recordSavedShort",
    "unsavedChanges",
    "recordSavedSuccess",
    "submissionInProgress",
    "recordSubmittedShort",
    "recordValidatedShort",
    "saveFailedDetails",
    "submissionFailed",
  ]) {
    assert.equal((i18n.match(new RegExp(`${key}:`, "g")) ?? []).length, 2, key);
  }
  assert.match(i18n, /saveAsDraft: "Enregistrer la fiche"/);
  assert.match(i18n, /finishForValidation: "Terminer et envoyer pour validation"/);
});

test("l’envoi crée la demande avant d’afficher le succès et garde les erreurs séparées", async () => {
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  const flow = app.slice(app.indexOf("const finishForValidation"), app.indexOf("const addNewReference"));
  assert.ok(flow.indexOf("submitValidation") < flow.indexOf('setSubmissionState("submitted")'));
  assert.match(flow, /catch \{\s*setSubmissionState\("error"\)/);
  assert.doesNotMatch(flow, /catch \{\s*setRemoteSaveState\("error"\)/);
});
