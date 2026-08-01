import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  activeRoleCodes,
  canAccessArea,
  canConfirmContribution,
  canManageFinance,
  canManageRoles,
  roleAppliesToNode,
} from "../src/lib/authorization.ts";
import { loadAuthSnapshot } from "../src/lib/auth.ts";

function assignment(roleCode, scopeType = "global", scopeNodeId = null) {
  return {
    roleCode,
    scopeType,
    scopeNodeId,
    startsAt: "2026-01-01T00:00:00Z",
    endsAt: null,
    active: true,
  };
}

test("la matrice distingue les dix profils de sécurité attendus", () => {
  assert.equal(canAccessArea([], "census"), false, "visiteur");
  assert.equal(canAccessArea(["member"], "person"), true, "membre");
  assert.equal(canAccessArea(["member"], "functional_admin"), false);
  assert.equal(canAccessArea(["census_agent"], "census"), true, "agent");
  assert.equal(canAccessArea(["genealogy_validator"], "validation"), true, "référent généalogie");
  assert.equal(canAccessArea(["member"], "validation"), false, "référent technique sans rôle métier");
  assert.equal(canAccessArea(["genealogy_validator"], "validation"), true, "responsable validation");
  assert.equal(canManageRoles(["functional_admin"]), true, "admin fonctionnel");
  assert.equal(canAccessArea(["fundraising_manager"], "project_management"), true, "responsable cagnotte");
  assert.equal(canConfirmContribution(["finance_validator"]), true, "validateur financier");
  assert.equal(canAccessArea(["technical_admin"], "functional_admin"), false, "admin technique");
});

test("les rôles finance, fonctionnel et technique ne s'héritent pas implicitement", () => {
  assert.equal(canManageFinance(["functional_admin"]), false);
  assert.equal(canManageFinance(["technical_admin"]), false);
  assert.equal(canManageFinance(["fundraising_manager"]), true);
  assert.equal(canConfirmContribution(["fundraising_manager"]), false);
  assert.equal(canConfirmContribution(["finance_validator"]), true);
});

test("un rôle Taranaka A ne s'applique pas au Taranaka B", () => {
  const scoped = assignment("genealogy_validator", "taranaka", "taranaka-a");
  assert.equal(roleAppliesToNode(scoped, "sampana-a1", ["taranaka-a", "razambe-a"]), true);
  assert.equal(roleAppliesToNode(scoped, "taranaka-b", ["razambe-b"]), false);
});

test("les affectations expirées ou futures ne donnent aucun rôle actif", () => {
  const at = new Date("2026-07-30T12:00:00Z");
  assert.deepEqual(activeRoleCodes([
    assignment("member"),
    { ...assignment("census_agent"), endsAt: "2026-07-01T00:00:00Z" },
    { ...assignment("functional_admin"), startsAt: "2027-01-01T00:00:00Z" },
  ], at), ["member"]);
});

function fakeAuthClient({ session = true, active = true } = {}) {
  const userId = "10000000-0000-4000-8000-000000000001";
  return {
    auth: {
      async getSession() {
        return {
          data: {
            session: session ? { user: { id: userId }, access_token: "test" } : null,
          },
          error: null,
        };
      },
    },
    schema(name) {
      assert.equal(name, "pitikorana");
      return this;
    },
    from(table) {
      const builder = {
        select() { return builder; },
        eq() { return builder; },
        async maybeSingle() {
          assert.equal(table, "profiles");
          return {
            data: {
              id: userId,
              person_id: "20000000-0000-4000-8000-000000000001",
              display_name: "RAKOTO Test",
              preferred_language: "mg",
              active,
            },
            error: null,
          };
        },
        then(resolve, reject) {
          assert.equal(table, "user_role_assignments");
          return Promise.resolve({
            data: [{
              role_code: "census_agent",
              scope_type: "global",
              scope_node_id: null,
              starts_at: "2026-01-01T00:00:00Z",
              ends_at: null,
              active: true,
            }],
            error: null,
          }).then(resolve, reject);
        },
      };
      return builder;
    },
  };
}

test("la session Supabase charge le profil actif et ses rôles", async () => {
  const snapshot = await loadAuthSnapshot(fakeAuthClient());
  assert.equal(snapshot.status, "authenticated");
  assert.equal(snapshot.profile.displayName, "RAKOTO Test");
  assert.deepEqual(snapshot.roles, ["census_agent"]);
});

test("une session absente ou un compte inactif est refusé", async () => {
  assert.equal((await loadAuthSnapshot(fakeAuthClient({ session: false }))).status, "anonymous");
  assert.equal((await loadAuthSnapshot(fakeAuthClient({ active: false }))).status, "inactive");
});

test("la migration crée les rôles cumulables, périmètres et fonctions sûres", async () => {
  const sql = await readFile(new URL(
    "../supabase/migrations/202607300002_auth_roles_rls.sql",
    import.meta.url,
  ), "utf8");
  for (const table of [
    "system_roles",
    "community_function_codes",
    "user_role_assignments",
    "community_function_assignments",
  ]) {
    assert.match(sql, new RegExp(`create table pitikorana\\.${table}`, "i"));
    assert.match(sql, new RegExp(`alter table pitikorana\\.${table} enable row level security`, "i"));
  }
  for (const fn of [
    "current_profile_id",
    "has_role",
    "has_role_in_scope",
    "is_functional_admin",
    "is_finance_manager",
  ]) {
    assert.match(sql, new RegExp(`function pitikorana\\.${fn}\\(`, "i"));
  }
  assert.match(sql, /set search_path = pg_catalog, pitikorana/gi);
  assert.match(sql, /scope_type pitikorana\.role_scope_type/i);
  assert.match(sql, /scope_node_id uuid references pitikorana\.family_reference_nodes/i);
});

test("chaque table applicative possède au moins une policy finale", async () => {
  const sql = await readFile(new URL(
    "../supabase/migrations/202607300002_auth_roles_rls.sql",
    import.meta.url,
  ), "utf8");
  const tables = [
    "profiles", "events", "field_agents", "people", "family_reference_nodes",
    "person_family_nodes", "data_sources", "person_relationships", "person_contacts",
    "person_skills", "person_interests", "person_needs", "consent_records", "files",
    "validation_requests", "audit_logs", "change_requests", "change_request_items",
    "validation_decisions", "file_attachments", "contribution_payment_methods",
    "fundraising_projects", "contribution_declarations", "contributions",
    "system_roles", "community_function_codes", "user_role_assignments",
    "community_function_assignments",
  ];
  for (const table of tables) {
    assert.match(sql, new RegExp(`on pitikorana\\.${table}\\s+for`, "i"), `${table} sans policy`);
  }
  assert.doesNotMatch(sql, /using\s*\(\s*true\s*\)/i);
  assert.doesNotMatch(sql, /\bcreate\s+(?:table|view|function)\s+public\./i);
  assert.doesNotMatch(sql, /\bgrant\b[^;]*\bdelete\b[^;]*\bauthenticated\b/i);
  for (const helper of [
    "node_is_within_scope\\(uuid, uuid\\)",
    "person_is_within_node\\(uuid, uuid\\)",
    "has_role_for_person\\(text, uuid\\)",
    "can_read_person\\(uuid\\)",
    "can_edit_person\\(uuid\\)",
    "can_view_contact\\(uuid, pitikorana\\.visibility_scope\\)",
  ]) {
    assert.match(
      sql,
      new RegExp(`grant execute on function pitikorana\\.${helper} to authenticated`, "i"),
      `EXECUTE manquant pour ${helper}`,
    );
  }
});

test("anon est limité aux projets publics et aux totaux agrégés", async () => {
  const sql = await readFile(new URL(
    "../supabase/migrations/202607300002_auth_roles_rls.sql",
    import.meta.url,
  ), "utf8");
  assert.match(sql, /grant select \([\s\S]*?\) on pitikorana\.fundraising_projects to anon, authenticated/i);
  assert.match(sql, /fundraising_project_totals\(\) to anon, authenticated/i);
  assert.doesNotMatch(sql, /on pitikorana\.(?:people|person_contacts|contributions|contribution_declarations|audit_logs) to anon/i);
  assert.doesNotMatch(sql, /community_project_contributions\(uuid\) to anon/i);
});

test("les données financières détaillées restent réservées aux rôles financiers", async () => {
  const sql = await readFile(new URL(
    "../supabase/migrations/202607300002_auth_roles_rls.sql",
    import.meta.url,
  ), "utf8");
  assert.match(sql, /contributions_select_finance[\s\S]*is_finance_manager\(\)/i);
  assert.match(sql, /contributions_insert_validator[\s\S]*has_role\('finance_validator'\)/i);
  assert.match(sql, /community_project_contributions[\s\S]*donor_name_visible/i);
  assert.match(sql, /community_project_contributions[\s\S]*amount_visible/i);
  const communityFunction = sql.slice(
    sql.indexOf("create or replace function pitikorana.community_project_contributions"),
    sql.indexOf("-- Reinitialisation explicite"),
  );
  assert.doesNotMatch(communityFunction, /payment_reference|sender_phone|sender_name|receipt_number/i);
});

test("l'interface utilise Supabase Auth et protège les routes privées", async () => {
  const [app, auth, hook, supabase] = await Promise.all([
    readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/auth.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/hooks/use-auth-session.ts", import.meta.url), "utf8"),
    readFile(new URL("../src/lib/supabase.ts", import.meta.url), "utf8"),
  ]);
  assert.match(auth, /signInWithPassword/);
  assert.match(auth, /auth\.signOut\(\)/);
  assert.match(auth, /auth\.getSession\(\)/);
  assert.match(auth, /onAuthStateChange/);
  assert.match(auth, /resetPasswordForEmail/);
  assert.match(hook, /useAuthSession/);
  assert.match(app, /protectedAreaForScreen/);
  assert.match(app, /router\.replace\("\/connexion"\)/);
  assert.match(app, /accessDenied/);
  assert.doesNotMatch(app, /agent@pitikorana\.demo|pitikorana-demo/);
  assert.match(supabase, /persistSession: true/);
  assert.match(supabase, /autoRefreshToken: true/);
  assert.match(supabase, /detectSessionInUrl: true/);
  assert.match(supabase, /schema: PITIKORANA_DB_SCHEMA/);
  assert.doesNotMatch(`${app}\n${auth}\n${hook}`, /service_role/i);
});
