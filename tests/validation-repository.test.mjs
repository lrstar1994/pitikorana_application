import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  mapChangeRequest,
  mapValidationRequest,
  ValidationRepository,
} from "../src/lib/validation-repository.ts";

const UUID = {
  person: "10000000-0000-4000-8000-000000000001",
  request: "20000000-0000-4000-8000-000000000001",
  change: "30000000-0000-4000-8000-000000000001",
  profile: "40000000-0000-4000-8000-000000000001",
};

const validationRow = {
  id: UUID.request,
  person_id: UUID.person,
  relationship_id: null,
  request_type: "person_record",
  target_type: "person",
  target_id: UUID.person,
  status: "pending",
  requested_by: UUID.profile,
  assigned_to: null,
  current_value: { census_status: "submitted" },
  proposed_value: { census_status: "validated" },
  source_id: null,
  informant_person_id: null,
  priority: 2,
  decision_note: null,
  created_at: "2026-07-31T10:00:00Z",
  updated_at: "2026-07-31T10:00:00Z",
  resolved_at: null,
  person: {
    family_name: "RAKOTO",
    given_names: "Honoré",
    razambe_id: "r1",
    taranaka_id: "t1",
    sampana_id: "s1",
  },
};

const changeRow = {
  id: UUID.change,
  person_id: UUID.person,
  target_type: "person",
  target_id: UUID.person,
  reason: "Correction confirmée par la personne",
  source: "Déclaration directe",
  submitted_by: UUID.profile,
  assigned_to: null,
  status: "pending",
  decision_note: null,
  created_at: "2026-07-31T10:00:00Z",
  updated_at: "2026-07-31T10:00:00Z",
  person: { family_name: "RAKOTO", given_names: "Honoré" },
  items: [{
    id: "50000000-0000-4000-8000-000000000001",
    item_type: "field",
    field_name: "birth_year",
    relationship_id: null,
    current_person_id: null,
    proposed_person_id: null,
    current_reference_node_id: null,
    proposed_reference_node_id: null,
    current_value: { value: 1980 },
    proposed_value: { value: 1981 },
  }],
};

function rpcClient() {
  const calls = [];
  return {
    calls,
    schema(name) {
      assert.equal(name, "pitikorana");
      return this;
    },
    async rpc(name, payload) {
      calls.push({ name, payload });
      return { data: UUID.request, error: null };
    },
  };
}

test("mappe une demande de validation Supabase", () => {
  const mapped = mapValidationRequest(validationRow);
  assert.equal(mapped.personName, "RAKOTO Honoré");
  assert.equal(mapped.status, "pending");
  assert.equal(mapped.sampanaId, "s1");
});

test("mappe une correction multi-éléments structurée", () => {
  const mapped = mapChangeRequest(changeRow);
  assert.equal(mapped.items.length, 1);
  assert.equal(mapped.items[0].fieldName, "birth_year");
  assert.deepEqual(mapped.items[0].proposedValue, { value: 1981 });
});

test("l’agent soumet une validation via RPC", async () => {
  const client = rpcClient();
  const repository = new ValidationRepository(client);
  await repository.submitValidation({
    personId: UUID.person,
    requestType: "person_record",
    targetType: "person",
    targetId: UUID.person,
  });
  assert.equal(client.calls[0].name, "submit_validation_request");
});

test("le validateur décide via une RPC transactionnelle", async () => {
  const client = rpcClient();
  const repository = new ValidationRepository(client);
  await repository.decideValidation(UUID.request, "approved", "");
  assert.equal(client.calls[0].name, "decide_validation_request");
  assert.equal(client.calls[0].payload.p_decision, "approved");
});

test("la correction est soumise avec ses éléments détaillés", async () => {
  const client = rpcClient();
  const repository = new ValidationRepository(client);
  await repository.submitChange({
    personId: UUID.person,
    reason: "Erreur de date",
    items: [{
      itemType: "field",
      fieldName: "birth_year",
      currentValue: { value: 1980 },
      proposedValue: { value: 1981 },
    }],
  });
  assert.equal(client.calls[0].name, "submit_change_request");
  assert.equal(client.calls[0].payload.p_payload.items.length, 1);
});

test("la décision de correction utilise la RPC dédiée", async () => {
  const client = rpcClient();
  const repository = new ValidationRepository(client);
  await repository.decideChange(UUID.change, "rejected", "Source insuffisante");
  assert.equal(client.calls[0].name, "decide_change_request");
});

test("la migration interdit l’auto-validation", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.match(sql, /requested_by\s*=\s*v_profile_id[\s\S]*self_validation_forbidden/i);
  assert.match(sql, /submitted_by\s*=\s*v_profile_id[\s\S]*self_validation_forbidden/i);
});

test("le validateur doit être dans le bon périmètre", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.match(sql, /has_role_for_person\('genealogy_validator'/i);
  assert.match(sql, /has_role_in_scope\([\s\S]*'genealogy_validator'/i);
});

test("une approbation de relation passe pending vers verified", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.match(sql, /update pitikorana\.person_relationships[\s\S]*validation_status = 'verified'/i);
});

test("un refus ne déclenche pas l’application métier", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.match(sql, /if p_decision = 'approved' then[\s\S]*apply_approved_validation/i);
  assert.match(sql, /if p_decision = 'approved' then[\s\S]*apply_change_request_items/i);
});

test("les demandes d’informations peuvent être resoumises", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.match(sql, /resubmit_validation_request/i);
  assert.match(sql, /resubmit_change_request/i);
  assert.match(sql, /resubmission_count = resubmission_count \+ 1/i);
});

test("les conflits restent un statut explicite", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.match(sql, /'conflict'/);
  assert.match(sql, /validation_' \|\| p_decision/i);
});

test("la correction conserve ancienne et nouvelle valeurs", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.match(sql, /v_old_items[\s\S]*v_new_items/i);
  assert.match(sql, /old_values[\s\S]*new_values/i);
});

test("les décisions sont persistées séparément", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.match(sql, /insert into pitikorana\.validation_decisions/i);
  assert.match(sql, /validation_decisions_single_request_check/i);
});

test("chaque décision produit un audit dans la même RPC", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.match(sql, /decide_validation_request[\s\S]*insert into pitikorana\.audit_logs/i);
  assert.match(sql, /decide_change_request[\s\S]*insert into pitikorana\.audit_logs/i);
});

test("authenticated ne peut ni modifier ni supprimer l’audit", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.match(sql, /revoke insert, update, delete on pitikorana\.audit_logs from authenticated/i);
  assert.doesNotMatch(sql, /grant[^;]*update[^;]*audit_logs[^;]*authenticated/i);
  assert.doesNotMatch(sql, /grant[^;]*delete[^;]*audit_logs[^;]*authenticated/i);
});

test("anon ne reçoit aucun accès aux tables du Patch 6", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  for (const table of ["validation_requests", "validation_decisions", "change_requests", "change_request_items", "audit_logs"]) {
    assert.match(sql, new RegExp(`revoke all on pitikorana\\.${table} from public, anon`, "i"));
  }
  assert.doesNotMatch(sql, /grant[^;]*\bto anon\b/i);
});

test("les politiques n’emploient aucun USING true", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.doesNotMatch(sql, /using\s*\(\s*true\s*\)/i);
  assert.match(sql, /alter table pitikorana\.audit_logs enable row level security/i);
});

test("les fonctions SECURITY DEFINER ont un search_path sûr", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  const definerCount = (sql.match(/security definer/gi) ?? []).length;
  const pathCount = (sql.match(/set search_path = pg_catalog, pitikorana/gi) ?? []).length;
  assert.equal(pathCount, definerCount);
  assert.ok(definerCount >= 8);
});

test("les fonctions internes ne sont pas accordées à authenticated", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.doesNotMatch(sql, /grant execute on function pitikorana\.apply_approved_validation[^;]*authenticated/i);
  assert.doesNotMatch(sql, /grant execute on function pitikorana\.apply_change_request_items[^;]*authenticated/i);
});

test("les écrans migrés utilisent le repository Supabase", async () => {
  const [app, workspace] = await Promise.all([
    readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/validation-workspace.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(app, /return <ValidationWorkspace language=\{language\}/);
  assert.match(workspace, /getValidationRepository\(\)\.decideValidation/);
  assert.match(workspace, /getValidationRepository\(\)\.decideChange/);
  assert.match(workspace, /listValidationHistory/);
});

test("les compteurs proviennent des demandes Supabase", async () => {
  const repository = await readFile(new URL("../src/lib/validation-repository.ts", import.meta.url), "utf8");
  assert.match(repository, /getQueueStats/);
  assert.match(repository, /listValidationRequests/);
  assert.doesNotMatch(repository, /demo-/i);
});

test("le diagnostic Patch 6 retourne un seul résultat en lecture seule", async () => {
  const sql = await readFile(new URL("../outputs/SQL_DIAGNOSTIC_PATCH6_VALIDATIONS_SINGLE_RESULT.sql", import.meta.url), "utf8");
  assert.match(sql, /^\s*--[\s\S]*\bwith\b/i);
  assert.equal((sql.match(/;\s*$/g) ?? []).length, 1);
  assert.doesNotMatch(sql, /^\s*(insert|update|delete|alter|drop|create|grant|revoke)\b/im);
  assert.match(sql, /union all/i);
});

test("aucun objet applicatif du Patch 6 n’est créé dans public", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310003_validations_changes_audit.sql", import.meta.url), "utf8");
  assert.doesNotMatch(sql, /\b(?:alter table|create (?:table|function|index|policy))\s+public\./i);
});
