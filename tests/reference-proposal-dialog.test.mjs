import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { createReferenceState, referenceParentOptions } from "../src/lib/reference-management.ts";

const tree = createReferenceState([
  {
    id: "r1", name: "Razambe A", type: "Razambe", aliases: "", status: "Voamarina", count: 0,
    children: [
      { id: "t1", name: "Taranaka A1", type: "Taranaka", aliases: "", status: "Voamarina", count: 0, children: [] },
      { id: "t2", name: "Taranaka A2", type: "Taranaka", aliases: "", status: "Voamarina", count: 0, children: [] },
    ],
  },
  {
    id: "r2", name: "Razambe B", type: "Razambe", aliases: "", status: "Voamarina", count: 0,
    children: [
      { id: "t3", name: "Taranaka B1", type: "Taranaka", aliases: "", status: "Voamarina", count: 0, children: [] },
    ],
  },
]);

test("Razambe ne propose aucun rattachement supérieur", () => {
  assert.deepEqual(referenceParentOptions(tree.nodes, "Razambe"), []);
});

test("Taranaka propose uniquement les Razambe existants", () => {
  const options = referenceParentOptions(tree.nodes, "Taranaka");
  assert.deepEqual(options.map(({ id, name }) => ({ id, name })), [
    { id: "r1", name: "Razambe A" }, { id: "r2", name: "Razambe B" },
  ]);
  assert.ok(options.every((node) => node.type === "Razambe"));
});

test("Sampana propose uniquement les Taranaka et respecte le Razambe connu", () => {
  assert.deepEqual(referenceParentOptions(tree.nodes, "Sampana").map((node) => node.id), ["t1", "t2", "t3"]);
  assert.deepEqual(referenceParentOptions(tree.nodes, "Sampana", "r1").map((node) => node.id), ["t1", "t2"]);
  assert.ok(referenceParentOptions(tree.nodes, "Sampana").every((node) => node.type === "Taranaka"));
});

test("la modal exige le parent de Taranaka et Sampana et explique une liste vide", async () => {
  const [app, messages] = await Promise.all([
    readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/i18n.ts", import.meta.url), "utf8"),
  ]);
  assert.match(app, /type !== "Razambe" && !parentId/);
  assert.match(app, /<select required aria-required="true"/);
  assert.match(app, /parents\.length > 0/);
  assert.match(app, /noRazambeParentOptions/);
  assert.match(app, /noTaranakaParentOptions/);
  for (const key of ["taranakaParentRazambe", "sampanaParentTaranaka", "noRazambeParentOptions", "noTaranakaParentOptions"]) {
    assert.equal(messages.match(new RegExp(`${key}:`, "g"))?.length, 2, key);
  }
});

test("le contexte privé utilise le catalogue du repository authentifié", async () => {
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  assert.match(app, /familyRepository\.listReferenceNodes\(\)/);
  assert.match(app, /setReferenceCatalog\(familyReferenceCatalog\(references\)\)/);
  assert.match(app, /availableReferences=\{referenceCatalog\}/);
});

test("le contexte public utilise uniquement la RPC publique existante pour le catalogue", async () => {
  const [app, repository, migration] = await Promise.all([
    readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/public-registration-repository.ts", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202608010001_public_registration.sql", import.meta.url), "utf8"),
  ]);
  assert.match(app, /getPublicRegistrationRepository\(\)\.listFamilyReferences\(\)/);
  assert.match(app, /publicContext=\{isPublicRegistration\}/);
  assert.match(app, /if \(publicContext\) return;/);
  assert.match(repository, /rpc\("list_public_registration_references"\)/);
  assert.doesNotMatch(repository, /\.from\("family_reference_nodes"\)/);
  assert.match(migration, /grant execute on function pitikorana\.list_public_registration_references\(\)[\s\S]{0,80}to anon, authenticated/);
  assert.doesNotMatch(migration, /grant (select|all).*family_reference_nodes.*anon/i);
});
