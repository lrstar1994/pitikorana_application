import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  PersonNeedsRepository,
  createPersonNeedDraft,
  legacyNeedToDraft,
  needCategoryCodes,
  parsePersonNeeds,
  serializePersonNeeds,
} from "../src/lib/person-needs-repository.ts";

const UUID = {
  person: "10000000-0000-4000-8000-000000000001",
  need: "20000000-0000-4000-8000-000000000001",
};

function rpcClient(result = []) {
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

function validNeed(overrides = {}) {
  return createPersonNeedDraft({
    clientKey: "client-need-1",
    category: "employment",
    title: "Recherche d’emploi",
    description: "Recherche une activité professionnelle.",
    ...overrides,
  });
}

test("une personne peut ne déclarer aucun besoin", () => {
  assert.deepEqual(parsePersonNeeds("[]"), []);
});

test("un besoin est sérialisé sans devenir une source locale distincte", () => {
  const value = serializePersonNeeds([validNeed()]);
  assert.equal(parsePersonNeeds(value)[0].category, "employment");
});

test("plusieurs besoins sont conservés dans le même état partagé", () => {
  const value = serializePersonNeeds([
    validNeed(),
    validNeed({ clientKey: "client-need-2", category: "service" }),
  ]);
  assert.equal(parsePersonNeeds(value).length, 2);
});

test("les catégories stables et extensibles sont présentes", () => {
  assert.deepEqual(needCategoryCodes, [
    "employment", "service", "skill", "training_advice", "material",
    "administrative", "social_support", "family_support", "connection", "other",
  ]);
});

test("la visibilité par défaut est prudente et privée", () => {
  assert.equal(createPersonNeedDraft().visibility, "verification_team");
});

test("la visibilité Taranaka est sérialisée", () => {
  assert.equal(parsePersonNeeds(serializePersonNeeds([
    validNeed({ visibility: "taranaka" }),
  ]))[0].visibility, "taranaka");
});

test("la visibilité membres validés est sérialisée", () => {
  assert.equal(parsePersonNeeds(serializePersonNeeds([
    validNeed({ visibility: "validated_members" }),
  ]))[0].visibility, "validated_members");
});

test("la création passe par save_person_needs", async () => {
  const saved = { ...validNeed(), id: UUID.need, createdAt: "2026-07-31", updatedAt: "2026-07-31" };
  const client = rpcClient([saved]);
  const repository = new PersonNeedsRepository(client);
  const result = await repository.createPersonNeed(UUID.person, validNeed());
  assert.equal(result.id, UUID.need);
  assert.equal(client.calls[0].name, "save_person_needs");
});

test("la modification conserve l’id stable et passe par la même RPC", async () => {
  const saved = { ...validNeed({ id: UUID.need, title: "Titre modifié" }), createdAt: "2026-07-31", updatedAt: "2026-08-01" };
  const client = rpcClient([saved]);
  const repository = new PersonNeedsRepository(client);
  const result = await repository.updatePersonNeed(UUID.person, saved);
  assert.equal(result.id, UUID.need);
  assert.equal(client.calls[0].payload.p_needs[0].id, UUID.need);
});

test("la clôture est logique et passe par close_person_need", async () => {
  const client = rpcClient(null);
  const repository = new PersonNeedsRepository(client);
  await repository.closePersonNeed(UUID.need, "resolved", "Besoin satisfait");
  assert.equal(client.calls[0].name, "close_person_need");
  assert.equal(client.calls[0].payload.p_status, "resolved");
});

test("la réouverture passe par une RPC auditée", async () => {
  const client = rpcClient(null);
  const repository = new PersonNeedsRepository(client);
  await repository.reopenPersonNeed(UUID.need);
  assert.equal(client.calls[0].name, "reopen_person_need");
});

test("les données historiques legacy sont converties sans blocage", () => {
  const needs = legacyNeedToDraft({
    hasNeeds: "yes",
    needDomain: "training",
    needNature: "Besoin de formation",
    needVisibility: "taranaka",
  });
  assert.equal(needs[0].category, "training_advice");
  assert.equal(needs[0].visibility, "taranaka");
});

test("le SQL conserve les besoins résolus et n’effectue aucun DELETE métier", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310005_person_needs.sql", import.meta.url), "utf8");
  assert.match(sql, /status in \('active', 'resolved', 'closed', 'cancelled'\)/i);
  assert.doesNotMatch(sql, /delete from pitikorana\.person_needs/i);
});

test("l’autosauvegarde est idempotente par person_id et client_key", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310005_person_needs.sql", import.meta.url), "utf8");
  assert.match(sql, /unique index person_needs_person_client_key_unique/i);
  assert.match(sql, /need\.client_key = v_client_key/i);
});

test("le formulaire et la fiche UUID utilisent le repository Supabase", async () => {
  const [app, component] = await Promise.all([
    readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/person-needs.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(app, /getPersonNeedsRepository\(\)\.listPersonNeeds/);
  assert.match(app, /getPersonNeedsRepository\(\)\.savePersonNeeds/);
  assert.match(app, /NeedsAdminSummary/);
  assert.match(component, /PersonNeedsPanel/);
  assert.match(component, /listNeedSummaries/);
  assert.doesNotMatch(component, /demo-/i);
});

test("l’échec d’écriture des besoins empêche l’état sauvegardé", async () => {
  const app = await readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8");
  const saveNeeds = app.indexOf("savePersonNeeds");
  const savedState = app.indexOf('setRemoteSaveState("saved")', saveNeeds);
  assert.ok(saveNeeds >= 0);
  assert.ok(savedState > saveNeeds);
});

test("census_agent et functional_admin peuvent écrire via can_edit_person", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310005_person_needs.sql", import.meta.url), "utf8");
  assert.match(sql, /not pitikorana\.can_edit_person\(p_person_id\)/i);
  assert.match(sql, /not pitikorana\.can_edit_person\(v_need\.person_id\)/i);
});

test("genealogy_validator et technical_admin n’obtiennent aucun privilège indu", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310005_person_needs.sql", import.meta.url), "utf8");
  assert.doesNotMatch(sql, /has_role\('genealogy_validator'\)/i);
  assert.doesNotMatch(sql, /has_role\('technical_admin'\)/i);
});

test("anon et PUBLIC n’ont aucun accès, authenticated n’a pas d’écriture directe", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310005_person_needs.sql", import.meta.url), "utf8");
  assert.match(sql, /revoke all on table pitikorana\.person_needs from public, anon/i);
  assert.match(sql, /revoke insert, update, delete on table pitikorana\.person_needs from authenticated/i);
  assert.doesNotMatch(sql, /grant[^;]*\bto\s+(anon|public)\b/i);
});

test("la visibilité d’un besoin ne révèle jamais les contacts", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310005_person_needs.sql", import.meta.url), "utf8");
  const viewFunction = sql.match(/function pitikorana\.can_view_person_need[\s\S]*?\$\$;/i)?.[0] ?? "";
  assert.doesNotMatch(viewFunction, /person_contacts|contact_value|phone|whatsapp|email|facebook/i);
});

test("l’audit résume les événements sans recopier la description sensible", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310005_person_needs.sql", import.meta.url), "utf8");
  assert.match(sql, /person_need_created/);
  assert.match(sql, /person_need_updated/);
  assert.match(sql, /person_need_closed/);
  const auditStatements = sql.match(/insert into pitikorana\.audit_logs\([\s\S]*?\n\s*\);/gi) ?? [];
  assert.ok(auditStatements.length >= 4);
  for (const statement of auditStatements) assert.doesNotMatch(statement, /'description'/i);
});

test("les RPC SECURITY DEFINER ont un search_path sûr et des grants limités", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310005_person_needs.sql", import.meta.url), "utf8");
  const definerCount = (sql.match(/security definer/gi) ?? []).length;
  const safePathCount = (sql.match(/set search_path = pg_catalog, pitikorana/gi) ?? []).length;
  assert.equal(definerCount, 4);
  assert.equal(safePathCount, definerCount);
  assert.match(sql, /grant execute on function pitikorana\.save_person_needs\(uuid, jsonb\) to authenticated/i);
});

test("les textes MG et FR sont présents sans anglais visible", async () => {
  const source = await readFile(new URL("../app/i18n-needs.ts", import.meta.url), "utf8");
  assert.match(source, /fr:\s*\{/);
  assert.match(source, /mg:\s*\{/);
  assert.match(source, /Besoins \/ demandes d’aide/);
  assert.match(source, /Filàna \/ fangatahana fanampiana/);
});

test("le diagnostic Patch 8 retourne un seul résultat et reste en lecture seule", async () => {
  const sql = await readFile(new URL("../outputs/SQL_DIAGNOSTIC_PATCH8_NEEDS_SINGLE_RESULT.sql", import.meta.url), "utf8");
  assert.match(sql, /^\s*--[\s\S]*\bwith\b/i);
  assert.equal((sql.match(/;\s*$/g) ?? []).length, 1);
  assert.match(sql, /union all/i);
  assert.doesNotMatch(sql, /^\s*(insert|update|delete|alter|drop|create|grant|revoke)\b/im);
});

test("MANUAL_READY est strictement identique à la migration source", async () => {
  const [source, manual] = await Promise.all([
    readFile(new URL("../supabase/migrations/202607310005_person_needs.sql", import.meta.url), "utf8"),
    readFile(new URL("../outputs/202607310005_person_needs_MANUAL_READY.sql", import.meta.url), "utf8"),
  ]);
  assert.equal(manual, source);
});
