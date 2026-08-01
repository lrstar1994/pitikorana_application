import assert from "node:assert/strict";
import test from "node:test";
import {
  restorePersonEntryDraft,
  switchPersonEntryMode,
  updateReferenceCascade,
} from "../src/lib/person-entry-state.ts";

test("changer de mode conserve toutes les données et la position", () => {
  const draft = {
    values: { familyName: "RAKOTO", givenName: "Honoré", photoState: "imported", razambe: "r1" },
    situation: "choice-1",
    mode: "guided",
    guidedStep: 1,
    openSections: { groupedFamily: true },
    lastSaved: "10:42",
    status: "draft",
  };
  const changed = switchPersonEntryMode(draft, "grouped");
  assert.equal(changed.mode, "grouped");
  assert.deepEqual(changed.values, draft.values);
  assert.equal(changed.guidedStep, 1);
  assert.deepEqual(changed.openSections, draft.openSections);
});

test("les listes Razambe, Taranaka et Sampana suivent la cascade", () => {
  const initial = { razambe: "r1", taranaka: "t1", sampana: "s1", familyName: "RAKOTO" };
  assert.deepEqual(updateReferenceCascade(initial, "Razambe", "r2"), {
    ...initial,
    razambe: "r2",
    taranaka: "",
    sampana: "",
  });
  assert.deepEqual(updateReferenceCascade(initial, "Taranaka", "t2"), {
    ...initial,
    taranaka: "t2",
    sampana: "",
  });
  assert.deepEqual(updateReferenceCascade(initial, "Sampana", "s2"), {
    ...initial,
    sampana: "s2",
  });
});

test("la reprise restaure le mode, l'étape et les blocs", () => {
  const restored = restorePersonEntryDraft({
    values: { email: "jany@example.test" },
    mode: "grouped",
    guidedStep: 2,
    openSections: { groupedPhoto: true },
    status: "draft",
  });
  assert.equal(restored.mode, "grouped");
  assert.equal(restored.guidedStep, 2);
  assert.equal(restored.openSections.groupedPhoto, true);
  assert.equal(restored.values.email, "jany@example.test");
});
