import assert from "node:assert/strict";
import test from "node:test";
import {
  canPerformChangeAction,
  createInitialChangeState,
  decideCorrectionRequest,
  recordDirectChanges,
  submitCorrectionRequest,
} from "../src/lib/change-management.ts";

const personId = "demo-001";
const actor = "RAKOTO Andry";
const validator = "ANDRIAMIH Aina";

function requestInput(field, currentValue, proposedValue) {
  return {
    personId,
    field,
    currentValue,
    proposedValue,
    reason: "Fanamarinana angona",
    source: "Ilay olona",
    confirmer: "RAZAFY Lalao",
    attachment: "",
    additionalNote: "",
    submittedBy: actor,
    assignedTo: validator,
  };
}

test("modifie directement un téléphone et conserve les deux valeurs", () => {
  const state = recordDirectChanges(createInitialChangeState(), personId, { phone: "034 01" }, { phone: "034 02" }, actor, "2026-08-01T11:00:00.000Z");
  assert.equal(state.overrides[personId].phone, "034 02");
  assert.equal(state.audit[0].oldValue, "034 01");
  assert.equal(state.audit[0].newValue, "034 02");
});

test("modifie directement une compétence", () => {
  const state = recordDirectChanges(createInitialChangeState(), personId, { skills: "Organisation" }, { skills: "Organisation, Formation" }, actor);
  assert.equal(state.overrides[personId].skills, "Organisation, Formation");
});

test("modifie directement un consentement avec traçabilité", () => {
  const state = recordDirectChanges(createInitialChangeState(), personId, { consent: "Miandry fanekena" }, { consent: "Nanaiky" }, actor);
  assert.equal(state.audit[0].kind, "consent");
  assert.equal(state.audit[0].newValue, "Nanaiky");
});

for (const [label, field, currentValue, proposedValue] of [
  ["père", "father", "RAKOTO Honoré", "RAKOTO Jean"],
  ["Sampana", "sampana", "HONORÉ sy Fara", "RAKOTO sy Lalao"],
  ["vivant / décédé", "lifeStatus", "Velona", "Nodimandry"],
]) {
  test(`crée une demande pour le changement de ${label} sans remplacer la valeur`, () => {
    const state = submitCorrectionRequest(createInitialChangeState(), requestInput(field, currentValue, proposedValue));
    assert.equal(state.requests[0].status, "pending");
    assert.equal(state.requests[0].field, field);
    assert.notEqual(state.overrides[personId]?.[field], proposedValue);
  });
}

test("valide une correction, applique la valeur et conserve la décision", () => {
  const submitted = submitCorrectionRequest(createInitialChangeState(), requestInput("father", "RAKOTO Honoré", "RAKOTO Jean"), "2026-08-01T11:00:00.000Z");
  const decided = decideCorrectionRequest(submitted, submitted.requests[0].id, "validated", "Loharano voamarina", validator, "2026-08-01T12:00:00.000Z");
  assert.equal(decided.overrides[personId].father, "RAKOTO Jean");
  assert.equal(decided.audit[0].oldValue, "RAKOTO Honoré");
  assert.equal(decided.audit[0].newValue, "RAKOTO Jean");
  assert.equal(decided.audit[0].validatedBy, validator);
});

test("refuse une correction sans appliquer la valeur", () => {
  const submitted = submitCorrectionRequest(createInitialChangeState(), requestInput("sampana", "A", "B"));
  const decided = decideCorrectionRequest(submitted, submitted.requests[0].id, "rejected", "Porofo tsy ampy", validator);
  assert.equal(decided.requests[0].status, "rejected");
  assert.notEqual(decided.overrides[personId]?.sampana, "B");
});

test("demande des précisions et exige une note", () => {
  const submitted = submitCorrectionRequest(createInitialChangeState(), requestInput("father", "A", "B"));
  assert.throws(() => decideCorrectionRequest(submitted, submitted.requests[0].id, "clarification", "", validator), /decision_note_required/);
  const decided = decideCorrectionRequest(submitted, submitted.requests[0].id, "clarification", "Ampio loharano", validator);
  assert.equal(decided.requests[0].status, "clarification");
});

test("l’historique reste cumulatif et ne supprime aucune entrée", () => {
  const initial = createInitialChangeState();
  const changed = recordDirectChanges(initial, personId, { phone: "1" }, { phone: "2" }, actor);
  assert.equal(changed.audit.length, initial.audit.length + 1);
});

test("respecte les droits des rôles", () => {
  assert.equal(canPerformChangeAction("agent", "direct_edit"), true);
  assert.equal(canPerformChangeAction("agent", "propose"), true);
  assert.equal(canPerformChangeAction("agent", "decide"), false);
  assert.equal(canPerformChangeAction("validator", "decide", false), true);
  assert.equal(canPerformChangeAction("validator", "decide", true), false);
  assert.equal(canPerformChangeAction("admin", "view_all_history"), true);
  assert.equal(canPerformChangeAction("person", "direct_edit"), true);
});
