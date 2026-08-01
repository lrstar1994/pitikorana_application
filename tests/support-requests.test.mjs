import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  SupportRepository,
  SupportValidationError,
  validatePublicSupportRequest,
} from "../src/lib/support-repository.ts";
import {
  buildSupportContactLinks,
} from "../src/config/support.ts";
import { supportMessages } from "../app/i18n-support.ts";

const migrationPath = new URL(
  "../supabase/migrations/202607310007_support_requests.sql",
  import.meta.url,
);
const manualPath = new URL(
  "../outputs/202607310007_support_requests_MANUAL_READY.sql",
  import.meta.url,
);
const diagnosticPath = new URL(
  "../outputs/SQL_DIAGNOSTIC_PATCH10_SUPPORT_SINGLE_RESULT.sql",
  import.meta.url,
);
const componentPath = new URL("../app/components/support.tsx", import.meta.url);
const appPath = new URL("../app/PitikApp.tsx", import.meta.url);
const publicRoutePath = new URL("../app/aide/page.tsx", import.meta.url);
const internalRoutePath = new URL("../app/admin/aide/page.tsx", import.meta.url);

const validInput = {
  requesterName: "Rakoto",
  phone: "+261 34 00 000 00",
  email: "",
  facebook: "",
  preferredChannel: "whatsapp",
  subject: "registration_help",
  message: "Mila fanampiana amin’ny fisoratana anarana aho.",
  website: "",
};

function mockClient() {
  const calls = [];
  return {
    calls,
    async rpc(name, parameters) {
      calls.push({ name, parameters });
      if (name === "submit_public_support_request") {
        return { data: "10000000-0000-4000-8000-000000000001", error: null };
      }
      return { data: null, error: null };
    },
  };
}

test("la route publique Aide est accessible sans composant Auth", async () => {
  const route = await readFile(publicRoutePath, "utf8");
  assert.match(route, /SupportPublicPage/);
  assert.doesNotMatch(route, /require|redirect|Auth/);
});

test("la connexion contient un accès visible vers /aide", async () => {
  const source = await readFile(appPath, "utf8");
  assert.match(source, /href="\/aide"/);
  assert.match(source, /needHelp/);
  assert.match(source, /contactUs/);
});

test("une soumission valide appelle uniquement la RPC publique", async () => {
  const client = mockClient();
  const id = await new SupportRepository(client).submitPublicRequest(validInput);
  assert.equal(id, "10000000-0000-4000-8000-000000000001");
  assert.equal(client.calls.length, 1);
  assert.equal(client.calls[0].name, "submit_public_support_request");
  assert.equal(client.calls[0].parameters.p_preferred_channel, "whatsapp");
});

test("un message vide est refusé", () => {
  assert.throws(
    () => validatePublicSupportRequest({ ...validInput, message: "   " }),
    (error) => error instanceof SupportValidationError && error.reason === "message_required",
  );
});

test("des coordonnées insuffisantes sont refusées", () => {
  assert.throws(
    () => validatePublicSupportRequest({
      ...validInput,
      phone: "",
      email: "",
      facebook: "",
    }),
    (error) => error instanceof SupportValidationError && error.reason === "contact_required",
  );
});

test("la limite de longueur du message est appliquée", () => {
  assert.throws(
    () => validatePublicSupportRequest({ ...validInput, message: "a".repeat(4001) }),
    (error) => error instanceof SupportValidationError && error.reason === "message_too_long",
  );
});

test("anon ne reçoit aucun SELECT sur support_requests", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /revoke all on table pitikorana\.support_requests from PUBLIC, anon, authenticated/i);
  assert.doesNotMatch(sql, /grant\s+select[^;]*support_requests[^;]*\bto\s+anon\b/i);
});

test("anon ne reçoit aucun UPDATE sur support_requests", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.doesNotMatch(sql, /grant\s+update[^;]*support_requests[^;]*\bto\s+anon\b/i);
  assert.doesNotMatch(sql, /create policy[^;]*support_requests[^;]*for update[^;]*to anon/i);
});

test("anon ne reçoit aucun DELETE sur support_requests", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.doesNotMatch(sql, /grant\s+delete[^;]*support_requests[^;]*\bto\s+anon\b/i);
  assert.doesNotMatch(sql, /create policy[^;]*support_requests[^;]*for delete[^;]*to anon/i);
});

test("anon obtient uniquement l’exécution de la RPC de soumission", async () => {
  const sql = await readFile(migrationPath, "utf8");
  const anonGrants = sql.match(/grant[^;]+\bto\s+anon(?:,|\s*;)/gi) ?? [];
  assert.equal(anonGrants.length, 2);
  assert.match(anonGrants.join("\n"), /grant usage on schema pitikorana to anon/i);
  assert.match(anonGrants.join("\n"), /submit_public_support_request/i);
  assert.doesNotMatch(anonGrants.join("\n"), /manage_support_request|list_support_request_history/i);
});

test("un membre ordinaire ne peut pas ouvrir la file interne", async () => {
  const source = await readFile(appPath, "utf8");
  const route = await readFile(internalRoutePath, "utf8");
  assert.match(route, /screen="supportAdmin"/);
  assert.match(source, /screen === "supportAdmin"\) return "functional_admin"/);
  assert.match(source, /item\.screen !== "supportAdmin" \|\| auth\.roles\.includes\("functional_admin"\)/);
});

test("functional_admin est le seul rôle métier de lecture et traitement", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /using\s*\(pitikorana\.is_functional_admin\(\)\)/i);
  assert.match(sql, /auth\.uid\(\) is null or not pitikorana\.is_functional_admin\(\)/i);
  assert.doesNotMatch(sql, /has_role\('(technical_admin|census_agent|member)'\)/i);
});

test("le passage Nouveau vers En cours utilise la RPC de gestion", async () => {
  const client = mockClient();
  await new SupportRepository(client).manageRequest({
    requestId: "10000000-0000-4000-8000-000000000001",
    status: "in_progress",
    assignedTo: null,
    internalNote: "",
  });
  assert.equal(client.calls[0].name, "manage_support_request");
  assert.equal(client.calls[0].parameters.p_status, "in_progress");
});

test("le passage En cours vers Répondu est prévu", async () => {
  const source = await readFile(componentPath, "utf8");
  const sql = await readFile(migrationPath, "utf8");
  assert.match(source, /manage\("answered"\)/);
  assert.match(sql, /when p_status = 'answered'[\s\S]*then now\(\)/i);
});

test("la clôture horodate sans suppression physique", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /when p_status = 'closed'[\s\S]*then now\(\)/i);
  assert.doesNotMatch(sql, /delete\s+from\s+pitikorana\.support_requests/i);
});

test("l’assignation pointe vers un profil actif", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /assigned_to uuid references pitikorana\.profiles\(id\)/i);
  assert.match(sql, /where profile\.id = p_assigned_to[\s\S]*and profile\.active/i);
});

test("la note interne est limitée et n’est jamais copiée dans l’audit", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /char_length\(internal_note\) <= 2000/i);
  const audit = sql.match(/insert into pitikorana\.audit_logs[\s\S]*?return p_request_id;/i)?.[0] ?? "";
  assert.match(audit, /internal_note_present/i);
  assert.doesNotMatch(audit, /'internal_note',\s*v_note/i);
});

test("une demande close est conservée dans la table", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /status text not null default 'new'/i);
  assert.doesNotMatch(sql, /on delete cascade/i);
  assert.doesNotMatch(sql, /delete\s+from\s+pitikorana\.support_requests/i);
});

test("la file interne n’utilise aucun contenu de démonstration", async () => {
  const source = await readFile(componentPath, "utf8");
  assert.doesNotMatch(source, /demo|sessionStorage|localStorage.*request/i);
  assert.match(source, /repository\.listRequests\(\)/);
});

test("les liens téléphone, WhatsApp, Facebook et e-mail sont corrects", () => {
  const links = buildSupportContactLinks({
    phone: "+261 34 00 000 00",
    whatsapp: "+261 32 11 222 33",
    facebook: "https://m.me/pitikorana",
    email: "aide@pitikorana.mg",
  });
  assert.equal(links.find((item) => item.type === "phone")?.href, "tel:+261340000000");
  assert.equal(links.find((item) => item.type === "whatsapp")?.href, "https://wa.me/261321122233");
  assert.equal(links.find((item) => item.type === "facebook")?.href, "https://m.me/pitikorana");
  assert.equal(links.find((item) => item.type === "email")?.href, "mailto:aide@pitikorana.mg");
});

test("les libellés français couvrent formulaire, sujets et statuts", () => {
  assert.equal(supportMessages.fr.contactUs, "Nous contacter");
  assert.equal(supportMessages.fr.sentConfirmation, "Votre demande a bien été envoyée.");
  assert.equal(supportMessages.fr.statusInProgress, "En cours");
  assert.equal(supportMessages.fr.subjectGenealogy, "Question sur la généalogie");
});

test("les libellés malgaches couvrent formulaire, sujets et statuts", () => {
  assert.equal(supportMessages.mg.contactUs, "Mifandraisa aminay");
  assert.match(supportMessages.mg.sentConfirmation, /Voaray tsara/);
  assert.equal(supportMessages.mg.statusClosed, "Nakatona");
  assert.match(supportMessages.mg.subjectRegistration, /fisoratana anarana/);
});

test("les SECURITY DEFINER ont tous un search_path sûr", async () => {
  const sql = await readFile(migrationPath, "utf8");
  const definitions = sql.match(/create or replace function[\s\S]*?\$\$;/gi) ?? [];
  assert.equal(definitions.length, 3);
  for (const definition of definitions) {
    assert.match(definition, /security definer/i);
    assert.match(definition, /set search_path = pg_catalog, pitikorana/i);
  }
});

test("aucun objet applicatif public ni USING(true) général n’est créé", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.doesNotMatch(sql, /create\s+(table|function|type|view)\s+public\./i);
  assert.doesNotMatch(sql, /using\s*\(\s*true\s*\)/i);
  assert.doesNotMatch(sql, /with check\s*\(\s*true\s*\)/i);
});

test("PUBLIC est un pseudo-rôle non cité dans GRANT et REVOKE", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /from PUBLIC, anon, authenticated/);
  assert.doesNotMatch(sql, /from\s+["']PUBLIC["']/i);
  assert.doesNotMatch(sql, /to\s+["']PUBLIC["']/i);
});

test("le diagnostic produit un résultat unique et reste en lecture seule", async () => {
  const sql = await readFile(diagnosticPath, "utf8");
  const body = sql.replace(/^\s*--.*$/gm, "").trim();
  assert.match(body, /^with\b/i);
  assert.equal((body.match(/;\s*$/g) ?? []).length, 1);
  assert.doesNotMatch(body, /^\s*(insert|update|delete|alter|drop|create|grant|revoke|truncate|call|do)\b/im);
  assert.match(sql, /acl_entry\.grantee = 0/i);
  assert.match(sql, /support_requests_functional_admin_select/i);
});

test("MANUAL_READY est strictement identique à la migration source", async () => {
  const [source, manual] = await Promise.all([
    readFile(migrationPath),
    readFile(manualPath),
  ]);
  assert.deepEqual(source, manual);
});
