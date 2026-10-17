import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const migration = readFileSync("supabase/migrations/202608010005_derived_siblings.sql", "utf8");
const manual = readFileSync("outputs/202608010005_derived_siblings_MANUAL_READY.sql", "utf8");
const diagnostic = readFileSync("outputs/SQL_DIAGNOSTIC_DERIVED_SIBLINGS_SINGLE_RESULT.sql", "utf8");
const repository = readFileSync("src/lib/family-repository.ts", "utf8");
const app = readFileSync("app/PitikApp.tsx", "utf8");
const validationWorkspace = readFileSync("app/components/validation-workspace.tsx", "utf8");

function derive(personId, links) {
  const active = links.filter((link) =>
    link.type === "parent"
    && !link.archived
    && ["verified", "pending"].includes(link.status)
    && ["father", "mother"].includes(link.role));
  const current = active.filter((link) => link.child === personId);
  const grouped = new Map();
  for (const own of current) {
    for (const candidate of active) {
      if (candidate.parent !== own.parent || candidate.role !== own.role || candidate.child === personId) continue;
      const row = grouped.get(candidate.child) ?? { id: candidate.child, father: false, mother: false, verified: true };
      row[own.role] = true;
      row.verified &&= own.status === "verified" && candidate.status === "verified";
      grouped.set(candidate.child, row);
    }
  }
  return [...grouped.values()].map((row) => ({
    ...row,
    kind: row.father && row.mother ? "full" : row.father ? "paternal_half" : "maternal_half",
    status: row.verified ? "verified" : "pending",
  }));
}

const link = (parent, child, role, status = "verified", extra = {}) => ({
  parent, child, role, status, type: "parent", archived: false, ...extra,
});

test("same father and mother derives one full sibling in both directions", () => {
  const links = [link("f", "a", "father"), link("m", "a", "mother"), link("f", "b", "father"), link("m", "b", "mother")];
  assert.deepEqual(derive("a", links).map(({ id, kind }) => ({ id, kind })), [{ id: "b", kind: "full" }]);
  assert.deepEqual(derive("b", links).map(({ id, kind }) => ({ id, kind })), [{ id: "a", kind: "full" }]);
});

test("same father only derives a paternal half sibling", () => {
  assert.equal(derive("a", [link("f", "a", "father"), link("f", "c", "father")])[0].kind, "paternal_half");
});

test("same mother only derives a maternal half sibling", () => {
  assert.equal(derive("a", [link("m", "a", "mother"), link("m", "d", "mother")])[0].kind, "maternal_half");
});

test("five children of one mother each see the other four without duplicates", () => {
  const links = ["a", "b", "c", "d", "e"].map((child) => link("m", child, "mother"));
  for (const child of ["a", "b", "c", "d", "e"]) {
    const siblings = derive(child, links);
    assert.equal(siblings.length, 4);
    assert.equal(new Set(siblings.map((item) => item.id)).size, 4);
  }
});

test("a pending parent-child link makes the derived relationship pending", () => {
  const result = derive("a", [link("f", "a", "father"), link("f", "b", "father", "pending")]);
  assert.equal(result[0].status, "pending");
});

test("rejected or archived parent links disappear from the active result", () => {
  const links = [link("f", "a", "father"), link("f", "b", "father", "rejected"), link("f", "c", "father", "verified", { archived: true })];
  assert.deepEqual(derive("a", links), []);
});

test("self is never returned and repeated parent rows are grouped once", () => {
  const links = [link("f", "a", "father"), link("f", "a", "father"), link("f", "b", "father"), link("f", "b", "father")];
  assert.deepEqual(derive("a", links).map((item) => item.id), ["b"]);
});

test("the SQL RPC is authenticated, read-only and preserves history", () => {
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = pg_catalog, pitikorana/i);
  assert.match(migration, /revoke all on function pitikorana\.list_derived_siblings\(uuid\) from public, anon/i);
  assert.match(migration, /grant execute .* to authenticated/i);
  assert.doesNotMatch(migration, /\binsert\s+into\b|\bupdate\s+pitikorana\b|\bdelete\s+from\b/i);
  assert.match(migration, /archived_at is null/);
  assert.match(migration, /validation_status in \('verified', 'pending'\)/);
  assert.equal(manual, migration);
});

test("repository and private forms load the derived relation without persisting sibling pairs", () => {
  assert.match(repository, /rpc\("list_derived_siblings"/);
  assert.match(app, /familyRepository\.listDerivedSiblings\(personId\)/);
  assert.match(app, /!props\.publicRegistration && <DerivedSiblingsBlock/);
  assert.doesNotMatch(migration, /relationship_type\s*=\s*'sibling'|values\s*\([^)]*'sibling'/i);
  assert.match(repository, /result\.siblings\.push\(record\)/);
});

test("diagnostic is a single result and checks grants, RLS and read-only source", () => {
  assert.equal((diagnostic.match(/select jsonb_pretty/gi) ?? []).length, 1);
  assert.match(diagnostic, /anon_execute/);
  assert.match(diagnostic, /public_execute/);
  assert.match(diagnostic, /relationships_rls/);
  assert.match(diagnostic, /read_only_source/);
});
test("le dÃ©tail administratif dÃ©duplique la fratrie dÃ©rivÃ©e des liens sibling explicites", () => {
  assert.match(validationWorkspace, /repository\.loadFamilyBundle\(personId\)/);
  assert.match(validationWorkspace, /explicitSiblingIds = new Set\(family\.siblings\.map/);
  assert.match(validationWorkspace, /items\.filter\(\(sibling\) => !explicitSiblingIds\.has\(sibling\.personId\)\)/);
  assert.doesNotMatch(validationWorkspace, /create.*sibling|insert.*sibling/i);
});