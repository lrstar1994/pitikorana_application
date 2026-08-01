import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migrationUrl = new URL(
  "../supabase/migrations/202607310009_fix_validation_policy_function_grants.sql",
  import.meta.url,
);
const manualUrl = new URL(
  "../outputs/202607310009_fix_validation_policy_function_grants_MANUAL_READY.sql",
  import.meta.url,
);
const patch6Url = new URL(
  "../supabase/migrations/202607310003_validations_changes_audit.sql",
  import.meta.url,
);
const authUrl = new URL(
  "../supabase/migrations/202607300002_auth_roles_rls.sql",
  import.meta.url,
);
const diagnosticUrl = new URL(
  "../outputs/SQL_DIAGNOSTIC_VALIDATION_403_FIX.sql",
  import.meta.url,
);

function canSeeValidationRequest(actor, request) {
  if (!actor.authenticated) throw new Error("permission_denied");
  if (request.requestedBy === actor.profileId || request.assignedTo === actor.profileId) return true;
  if (actor.roles.includes("functional_admin")) return true;
  if (!actor.roles.includes("genealogy_validator")) return false;
  return actor.scopeNodeIds.includes(request.scopeNodeId);
}

function canSeeValidationDecision(actor, decision, requests) {
  if (!actor.authenticated) throw new Error("permission_denied");
  if (decision.decidedBy === actor.profileId || actor.roles.includes("functional_admin")) return true;
  const request = requests.find((item) => item.id === decision.validationRequestId);
  return Boolean(request && canSeeValidationRequest(actor, request));
}

const requests = [
  {
    id: "request-a",
    requestedBy: "census-a",
    assignedTo: null,
    scopeNodeId: "scope-a",
  },
  {
    id: "request-b",
    requestedBy: "census-b",
    assignedTo: null,
    scopeNodeId: "scope-b",
  },
];

const decisions = [
  {
    id: "decision-a",
    validationRequestId: "request-a",
    decidedBy: "validator-a",
  },
  {
    id: "decision-b",
    validationRequestId: "request-b",
    decidedBy: "validator-b",
  },
];

test("la cause 403 est le REVOKE sans GRANT authenticated du helper de policy", async () => {
  const patch6 = await readFile(patch6Url, "utf8");
  assert.match(
    patch6,
    /revoke all on function pitikorana\.validation_request_scope_node\(uuid, text, uuid, jsonb\)\s+from public, anon;/i,
  );
  assert.doesNotMatch(
    patch6,
    /grant execute on function pitikorana\.validation_request_scope_node\(uuid, text, uuid, jsonb\)\s+to authenticated;/i,
  );
});

test("la migration accorde uniquement authenticated au helper durci", async () => {
  const migration = await readFile(migrationUrl, "utf8");
  assert.match(migration, /security definer/i);
  assert.match(migration, /set search_path = pg_catalog, pitikorana/i);
  assert.match(migration, /is_functional_admin\(\)/);
  assert.match(migration, /has_role_for_person\('genealogy_validator'/);
  assert.match(migration, /has_role_in_scope\('genealogy_validator'/);
  assert.match(
    migration,
    /grant execute on function pitikorana\.validation_request_scope_node\(uuid, text, uuid, jsonb\)\s+to authenticated;/i,
  );
  assert.doesNotMatch(migration, /grant execute[\s\S]*\bto\s+(?:PUBLIC|anon)\b/i);
  assert.doesNotMatch(
    migration.replace(/create or replace function[\s\S]*?as \$\$[\s\S]*?\$\$;/i, ""),
    /\b(?:insert|update|delete|merge|truncate)\b/i,
  );
});

test("tous les helpers directement appelés par les policies sont exécutables par authenticated", async () => {
  const [patch6, auth, migration] = await Promise.all([
    readFile(patch6Url, "utf8"),
    readFile(authUrl, "utf8"),
    readFile(migrationUrl, "utf8"),
  ]);
  const policies = patch6.slice(
    patch6.indexOf("create policy validation_requests_select_scoped"),
    patch6.indexOf("revoke all on pitikorana.validation_requests"),
  );
  const helperSignatures = [
    ["current_profile_id", "current_profile_id\\(\\)"],
    ["current_person_id", "current_person_id\\(\\)"],
    ["has_role_for_person", "has_role_for_person\\(text, uuid\\)"],
    ["has_role_in_scope", "has_role_in_scope\\(text, uuid\\)"],
    ["is_functional_admin", "is_functional_admin\\(\\)"],
    [
      "validation_request_scope_node",
      "validation_request_scope_node\\(uuid, text, uuid, jsonb\\)",
    ],
  ];
  const grants = `${auth}\n${migration}`;
  for (const [helper, signature] of helperSignatures) {
    assert.match(policies, new RegExp(`pitikorana\\.${helper}\\(`));
    assert.match(
      grants,
      new RegExp(`grant execute on function pitikorana\\.${signature}\\s+to authenticated`, "i"),
    );
  }
});

test("functional_admin ouvre la file et l'historique sans 403", () => {
  const admin = {
    authenticated: true,
    profileId: "admin",
    roles: ["functional_admin"],
    scopeNodeIds: [],
  };
  assert.deepEqual(requests.filter((request) => canSeeValidationRequest(admin, request)), requests);
  assert.deepEqual(
    decisions.filter((decision) => canSeeValidationDecision(admin, decision, requests)),
    decisions,
  );
});

test("member ne reçoit aucun accès indu aux validations d'autrui", () => {
  const member = {
    authenticated: true,
    profileId: "member",
    roles: ["member"],
    scopeNodeIds: [],
  };
  assert.deepEqual(requests.filter((request) => canSeeValidationRequest(member, request)), []);
  assert.deepEqual(
    decisions.filter((decision) => canSeeValidationDecision(member, decision, requests)),
    [],
  );
});

test("census_agent reste limité à ses demandes ou assignations", () => {
  const censusAgent = {
    authenticated: true,
    profileId: "census-a",
    roles: ["census_agent"],
    scopeNodeIds: [],
  };
  assert.deepEqual(
    requests.filter((request) => canSeeValidationRequest(censusAgent, request)).map((item) => item.id),
    ["request-a"],
  );
  assert.deepEqual(
    decisions.filter((decision) => canSeeValidationDecision(censusAgent, decision, requests)).map((item) => item.id),
    ["decision-a"],
  );
});

test("genealogy_validator reste limité à son périmètre", () => {
  const validator = {
    authenticated: true,
    profileId: "validator-a",
    roles: ["genealogy_validator"],
    scopeNodeIds: ["scope-a"],
  };
  assert.deepEqual(
    requests.filter((request) => canSeeValidationRequest(validator, request)).map((item) => item.id),
    ["request-a"],
  );
  assert.deepEqual(
    decisions.filter((decision) => canSeeValidationDecision(validator, decision, requests)).map((item) => item.id),
    ["decision-a"],
  );
});

test("anon reste refusé pour les tables et le helper", async () => {
  const patch6 = await readFile(patch6Url, "utf8");
  const migration = await readFile(migrationUrl, "utf8");
  const anon = {
    authenticated: false,
    profileId: "",
    roles: [],
    scopeNodeIds: [],
  };
  assert.throws(() => canSeeValidationRequest(anon, requests[0]), /permission_denied/);
  assert.match(patch6, /revoke all on pitikorana\.validation_requests from public, anon/i);
  assert.match(patch6, /revoke all on pitikorana\.validation_decisions from public, anon/i);
  assert.match(
    migration,
    /revoke all on function pitikorana\.validation_request_scope_node\(uuid, text, uuid, jsonb\)\s+from PUBLIC, anon, authenticated;/i,
  );
});

test("validation_decisions dépend de la policy validation_requests corrigée", async () => {
  const patch6 = await readFile(patch6Url, "utf8");
  const decisionsPolicy = patch6.slice(
    patch6.indexOf("create policy validation_decisions_select_scoped"),
    patch6.indexOf("create policy audit_logs_select_scoped"),
  );
  assert.match(decisionsPolicy, /from pitikorana\.validation_requests request_obj/i);
  assert.match(decisionsPolicy, /where request_obj\.id = validation_request_id/i);
});

test("le diagnostic est une requête unique, en lecture seule, couvrant grants et policies", async () => {
  const diagnostic = await readFile(diagnosticUrl, "utf8");
  const clean = diagnostic.replace(/--.*$/gm, "");
  assert.equal((clean.match(/;/g) ?? []).length, 1);
  assert.match(clean, /^\s*with\b/i);
  assert.doesNotMatch(
    clean,
    /^\s*(?:insert|update|delete|merge|alter|drop|create|grant|revoke|truncate|call|do)\b/im,
  );
  assert.match(diagnostic, /PUBLIC_EXECUTE/);
  assert.match(diagnostic, /anon_EXECUTE/);
  assert.match(diagnostic, /authenticated_EXECUTE/);
  assert.match(diagnostic, /validation_requests_select_scoped/);
  assert.match(diagnostic, /validation_decisions_select_scoped/);
});

test("MANUAL_READY est strictement identique à la migration source", async () => {
  const [migration, manual] = await Promise.all([
    readFile(migrationUrl, "utf8"),
    readFile(manualUrl, "utf8"),
  ]);
  assert.equal(manual, migration);
});
