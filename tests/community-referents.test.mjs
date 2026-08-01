import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  CommunityFunctionsRepository,
  communityFunctionCodes,
} from "../src/lib/community-functions-repository.ts";

const UUID = {
  person: "10000000-0000-4000-8000-000000000001",
  assignment: "20000000-0000-4000-8000-000000000001",
  taranaka: "30000000-0000-4000-8000-000000000001",
};

function rpcClient(result = UUID.assignment) {
  const calls = [];
  return {
    calls,
    schema(name) {
      assert.equal(name, "pitikorana");
      return this;
    },
    async rpc(name, payload) {
      calls.push({ name, payload });
      return { data: result, error: null };
    },
  };
}

test("les huit codes communautaires restent distincts", () => {
  assert.deepEqual(communityFunctionCodes, [
    "genealogy_referent",
    "technical_referent",
    "historian",
    "ambassador",
    "treasurer",
    "secretary",
    "validation_lead",
    "other",
  ]);
});

test("affecte un référent généalogie via RPC", async () => {
  const client = rpcClient();
  const repository = new CommunityFunctionsRepository(client);
  const id = await repository.assignCommunityFunction({
    personId: UUID.person,
    functionCode: "genealogy_referent",
    scopeType: "taranaka",
    scopeNodeId: UUID.taranaka,
    startsAt: "2026-08-01T00:00:00Z",
    endsAt: null,
    notes: "",
  });
  assert.equal(id, UUID.assignment);
  assert.equal(client.calls[0].name, "assign_community_function");
  assert.equal(client.calls[0].payload.p_scope_type, "taranaka");
});

test("affecte un référent technique sans créer de rôle système", async () => {
  const client = rpcClient();
  const repository = new CommunityFunctionsRepository(client);
  await repository.assignCommunityFunction({
    personId: UUID.person,
    functionCode: "technical_referent",
    scopeType: "global",
    scopeNodeId: UUID.taranaka,
    startsAt: "2026-08-01T00:00:00Z",
    endsAt: null,
    notes: "",
  });
  assert.equal(client.calls[0].payload.p_scope_node_id, null);
  assert.equal(client.calls.length, 1);
});

test("termine une affectation sans DELETE", async () => {
  const client = rpcClient(null);
  const repository = new CommunityFunctionsRepository(client);
  await repository.endCommunityFunctionAssignment(UUID.assignment, "2026-08-02T00:00:00Z");
  assert.equal(client.calls[0].name, "end_community_function_assignment");
});

test("liste les référents d’un Taranaka via la fonction existante adaptée", async () => {
  const client = rpcClient([{
    assignment_id: UUID.assignment,
    person_id: UUID.person,
    profile_id: null,
    display_name: "RAKOTO Honoré",
    function_code: "genealogy_referent",
    label_fr: "Référent généalogie",
    label_mg: "Referent tetiarana",
    starts_at: "2026-08-01T00:00:00Z",
    ends_at: null,
    contact_type: "phone",
    contact_value: "034 00 000 00",
  }]);
  const repository = new CommunityFunctionsRepository(client);
  const rows = await repository.listTaranakaReferents(UUID.taranaka);
  assert.equal(client.calls[0].name, "list_taranaka_referents");
  assert.equal(rows[0].displayName, "RAKOTO Honoré");
  assert.equal(rows[0].contactType, "phone");
});

test("la migration accepte global, Razambe, Taranaka et Sampana", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310004_community_referents.sql", import.meta.url), "utf8");
  assert.match(sql, /scope_type = 'global' and scope_node_id is null/i);
  for (const scope of ["razambe", "taranaka", "sampana"]) {
    assert.match(sql, new RegExp(`when '${scope}' then '${scope}'`, "i"));
  }
});

test("une personne sans profil peut recevoir une fonction", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310004_community_referents.sql", import.meta.url), "utf8");
  assert.match(sql, /add column person_id uuid references pitikorana\.people/i);
  assert.match(sql, /alter column profile_id drop not null/i);
  assert.match(sql, /insert into pitikorana\.community_function_assignments[\s\S]*person_id/i);
});

test("plusieurs référents différents sont autorisés pour un Taranaka", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310004_community_referents.sql", import.meta.url), "utf8");
  assert.match(sql, /coalesce\(person_id, profile_id\)[\s\S]*function_code[\s\S]*scope_type/i);
  assert.doesNotMatch(sql, /unique[\s\S]{0,120}scope_node_id[\s\S]{0,40}function_code\)\s*where active/i);
});

test("le doublon actif strict est refusé", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310004_community_referents.sql", import.meta.url), "utf8");
  assert.match(sql, /duplicate_active_assignment/i);
  assert.match(sql, /tstzrange\([\s\S]*&&\s*tstzrange/i);
});

test("l’historique est conservé par fin logique et audit", async () => {
  const [sql, authSql] = await Promise.all([
    readFile(new URL("../supabase/migrations/202607310004_community_referents.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202607300002_auth_roles_rls.sql", import.meta.url), "utf8"),
  ]);
  assert.match(sql, /set active = false[\s\S]*ends_at = p_ends_at/i);
  assert.doesNotMatch(sql, /delete from pitikorana\.community_function_assignments/i);
  assert.match(authSql, /community_function_assignments_audit/i);
});

test("seul functional_admin peut affecter, modifier ou terminer", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310004_community_referents.sql", import.meta.url), "utf8");
  assert.equal((sql.match(/if not pitikorana\.is_functional_admin\(\)/gi) ?? []).length, 3);
  assert.doesNotMatch(sql, /has_role\('technical_admin'\)[\s\S]*assign_community_function/i);
  assert.doesNotMatch(sql, /has_role\('genealogy_validator'\)[\s\S]*insert into pitikorana\.community_function_assignments/i);
});

test("aucun droit financier ou rôle système n’est attribué automatiquement", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310004_community_referents.sql", import.meta.url), "utf8");
  assert.doesNotMatch(sql, /insert into pitikorana\.system_roles/i);
  assert.doesNotMatch(sql, /insert into pitikorana\.user_role_assignments/i);
  assert.doesNotMatch(sql, /fundraising_manager|finance_validator/);
});

test("les écritures directes sont révoquées et passent par RPC", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310004_community_referents.sql", import.meta.url), "utf8");
  assert.match(sql, /revoke insert, update, delete on pitikorana\.community_function_assignments from authenticated/i);
  assert.match(sql, /grant execute on function pitikorana\.assign_community_function[\s\S]*to authenticated/i);
  assert.match(sql, /grant execute on function pitikorana\.end_community_function_assignment[\s\S]*to authenticated/i);
});

test("anon et PUBLIC n’ont aucun accès aux tables ni RPC", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310004_community_referents.sql", import.meta.url), "utf8");
  assert.match(sql, /revoke all on pitikorana\.community_function_assignments from public, anon/i);
  assert.match(sql, /revoke all on function pitikorana\.list_taranaka_referents\(uuid\)[\s\S]*from public, anon, authenticated/i);
  assert.doesNotMatch(sql, /grant[^;]*\bto\s+(anon|public)\b/i);
});

test("la lecture des référents respecte le scope et la visibilité des contacts", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310004_community_referents.sql", import.meta.url), "utf8");
  assert.match(sql, /person_is_within_node\([\s\S]*p_taranaka_id/i);
  assert.match(sql, /has_role_in_scope\('genealogy_validator', p_taranaka_id\)/i);
  assert.match(sql, /can_view_contact\(contact\.person_id, contact\.visibility\)/i);
});

test("toutes les fonctions SECURITY DEFINER ont un search_path sûr", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310004_community_referents.sql", import.meta.url), "utf8");
  const definerCount = (sql.match(/security definer/gi) ?? []).length;
  const safePathCount = (sql.match(/set search_path = pg_catalog, pitikorana/gi) ?? []).length;
  assert.equal(definerCount, 4);
  assert.equal(safePathCount, definerCount);
});

test("l’administration et la vue Taranaka n’utilisent plus de référents demo", async () => {
  const [app, component] = await Promise.all([
    readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/community-functions.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(app, /CommunityFunctionsAdminScreen/);
  assert.match(app, /TaranakaReferentsBlock/);
  assert.match(component, /listCommunityAssignments/);
  assert.match(component, /listTaranakaReferents/);
  assert.doesNotMatch(component, /demo-/i);
});

test("les libellés MG et FR sont fournis par i18n", async () => {
  const source = await readFile(new URL("../app/i18n-community.ts", import.meta.url), "utf8");
  assert.match(source, /mg:\s*\{/);
  assert.match(source, /fr:\s*\{/);
  assert.match(source, /Aucun référent actuellement désigné/);
  assert.match(source, /Tsy mbola misy référent voatendry/);
});

test("le diagnostic Patch 7 produit un résultat unique et reste en lecture seule", async () => {
  const sql = await readFile(new URL("../outputs/SQL_DIAGNOSTIC_PATCH7_REFERENTS_SINGLE_RESULT.sql", import.meta.url), "utf8");
  assert.match(sql, /^\s*--[\s\S]*\bwith\b/i);
  assert.equal((sql.match(/;\s*$/g) ?? []).length, 1);
  assert.match(sql, /union all/i);
  assert.doesNotMatch(sql, /^\s*(insert|update|delete|alter|drop|create|grant|revoke)\b/im);
});

test("MANUAL_READY est identique à la migration source", async () => {
  const [source, manual] = await Promise.all([
    readFile(new URL("../supabase/migrations/202607310004_community_referents.sql", import.meta.url), "utf8"),
    readFile(new URL("../outputs/202607310004_community_referents_MANUAL_READY.sql", import.meta.url), "utf8"),
  ]);
  assert.equal(manual, source);
});
