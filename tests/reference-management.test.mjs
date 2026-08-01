import assert from "node:assert/strict";
import test from "node:test";
import { referenceTree } from "../app/data.ts";
import {
  addReference,
  addReferenceAlias,
  createReferenceState,
  editReference,
  flattenReferences,
  markReferencePending,
} from "../src/lib/reference-management.ts";

const actor = "ANDRIAMIH Aina";
const now = new Date("2026-08-01T10:00:00.000Z");

test("ajoute un Razambe à vérifier et le rend immédiatement disponible", () => {
  const initial = createReferenceState(referenceTree);
  const result = addReference(initial, {
    type: "Razambe",
    name: "RAZAMBE FITSAPANA",
    alias: "Fitsapana",
    source: "Bokim-pianakaviana",
    confirmingPerson: "RAZAFY Lalao",
  }, actor, now);
  assert.equal(result.node.status, "Mbola hohamarinina");
  assert.equal(flattenReferences(result.state.nodes).find((node) => node.id === result.node.id)?.name, "RAZAMBE FITSAPANA");
  assert.equal(result.state.history[0].action, "created");
});

test("conserve le sexe, le conjoint et son village d’origine dans une proposition", () => {
  const initial = createReferenceState(referenceTree);
  const result = addReference(initial, {
    type: "Razambe",
    name: "RAZAMBE FITSAPANA 2",
    sex: "female",
    spouseName: "RAKOTO Honoré",
    spousePersonId: "demo-004",
    spouseOriginVillage: "Falimanjaka",
  }, actor, now);
  assert.equal(result.node.sex, "female");
  assert.equal(result.node.spouseName, "RAKOTO Honoré");
  assert.equal(result.node.spousePersonId, "demo-004");
  assert.equal(result.node.spouseOriginVillage, "Falimanjaka");
});

test("accepte une proposition sans conjoint", () => {
  const result = addReference(createReferenceState(referenceTree), {
    type: "Razambe",
    name: "RAZAMBE TSY MISY VADY",
    sex: "male",
  }, actor, now);
  assert.equal(result.node.spouseName, undefined);
  assert.equal(result.node.spouseOriginVillage, undefined);
});

test("ajoute un Taranaka sous son Razambe", () => {
  const initial = createReferenceState(referenceTree);
  const result = addReference(initial, {
    type: "Taranaka",
    name: "TARANAKA FITSAPANA",
    parentId: "r1",
  }, actor, now);
  assert.equal(result.node.parentId, "r1");
  assert.ok(flattenReferences(result.state.nodes).some((node) => node.name === "TARANAKA FITSAPANA"));
});

test("modifie directement un élément à vérifier et historise le changement", () => {
  const initial = createReferenceState(referenceTree);
  const changed = editReference(initial, "r2", {
    name: "RAKOTOMALALA sy RASOA VAOVAO",
    aliases: "—",
    note: "Fanitsiana",
  }, actor, "validator", now);
  assert.equal(flattenReferences(changed.nodes).find((node) => node.id === "r2")?.name, "RAKOTOMALALA sy RASOA VAOVAO");
  assert.equal(changed.history[0].action, "modified");
});

test("une modification d’un élément validé crée une demande sans écraser l’ancienne valeur", () => {
  const initial = createReferenceState(referenceTree);
  const changed = editReference(initial, "r1", {
    name: "NOM PROPOSÉ",
    aliases: "Nouvelle appellation",
  }, actor, "validator", now);
  assert.equal(flattenReferences(changed.nodes).find((node) => node.id === "r1")?.name, "RAZAFINIMANANA sy RAZAISOA");
  assert.equal(changed.corrections[0].status, "pending");
  assert.equal(changed.history[0].action, "correction_requested");
});

test("ajoute une autre appellation et la conserve dans l’historique", () => {
  const initial = createReferenceState(referenceTree);
  const changed = addReferenceAlias(initial, "r1", "Anarana hafa", actor, now);
  assert.match(flattenReferences(changed.nodes).find((node) => node.id === "r1")?.aliases ?? "", /Anarana hafa/);
  assert.equal(changed.history[0].action, "alias_added");
});

test("marque un élément à vérifier selon les droits", () => {
  const initial = createReferenceState(referenceTree);
  assert.throws(() => markReferencePending(initial, "r1", actor, "agent", now), /unauthorized/);
  const changed = markReferencePending(initial, "r1", actor, "validator", now);
  assert.equal(flattenReferences(changed.nodes).find((node) => node.id === "r1")?.status, "Mbola hohamarinina");
  assert.equal(changed.history[0].action, "status_changed");
});
