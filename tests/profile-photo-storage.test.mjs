import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  PROFILE_PHOTO_BUCKET,
  PROFILE_PHOTO_MAX_BYTES,
  ProfilePhotoRepository,
  ProfilePhotoValidationError,
  profilePhotoVisibilityFromForm,
  validateProfilePhoto,
} from "../src/lib/profile-photo-repository.ts";

const PERSON_ID = "10000000-0000-4000-8000-000000000001";
const FILE_ID = "20000000-0000-4000-8000-000000000001";

function file(type, size = 12, name = "photo") {
  return new File([new Uint8Array(size)], name, { type });
}

function mockClient({ rpcError = null, uploadError = null, row = null } = {}) {
  const calls = [];
  const fileRow = row ?? {
    id: FILE_ID,
    person_id: PERSON_ID,
    object_path: `people/${PERSON_ID}/profile/30000000-0000-4000-8000-000000000001.jpg`,
    media_type: "image/jpeg",
    size_bytes: 12,
    visibility: "verification_team",
    uploaded_at: "2026-07-31T10:00:00Z",
  };
  const bucket = {
    async upload(path, selectedFile, options) {
      calls.push({ name: "upload", path, selectedFile, options });
      return { data: uploadError ? null : { path }, error: uploadError };
    },
    async remove(paths) {
      calls.push({ name: "remove", paths });
      return { data: paths, error: null };
    },
    async createSignedUrl(path, seconds) {
      calls.push({ name: "signed", path, seconds });
      return { data: { signedUrl: `https://signed.invalid/${path}` }, error: null };
    },
  };
  const query = {
    select() { return this; },
    eq() { return this; },
    async maybeSingle() { return { data: fileRow, error: null }; },
  };
  return {
    calls,
    from(name) {
      calls.push({ name: "from", table: name });
      return query;
    },
    storage: {
      from(name) {
        calls.push({ name: "bucket", bucket: name });
        return bucket;
      },
    },
    async rpc(name, payload) {
      calls.push({ name, payload });
      return { data: rpcError ? null : FILE_ID, error: rpcError };
    },
  };
}

test("une fiche sans photo retourne le placeholder sans image démo", async () => {
  const client = mockClient({ row: null });
  client.from = () => ({
    select() { return this; },
    eq() { return this; },
    async maybeSingle() { return { data: null, error: null }; },
  });
  assert.equal(await new ProfilePhotoRepository(client).getPersonProfilePhoto(PERSON_ID), null);
});

test("un JPEG valide est accepté", () => {
  assert.doesNotThrow(() => validateProfilePhoto(file("image/jpeg")));
});

test("un PNG valide est accepté", () => {
  assert.doesNotThrow(() => validateProfilePhoto(file("image/png")));
});

test("un WebP valide est accepté", () => {
  assert.doesNotThrow(() => validateProfilePhoto(file("image/webp")));
});

test("un format interdit est refusé", () => {
  assert.throws(() => validateProfilePhoto(file("image/gif")), ProfilePhotoValidationError);
});

test("un fichier vide est refusé", () => {
  assert.throws(() => validateProfilePhoto(file("image/png", 0)), /profile_photo_empty/);
});

test("un fichier trop volumineux est refusé", () => {
  assert.throws(
    () => validateProfilePhoto({ type: "image/jpeg", size: PROFILE_PHOTO_MAX_BYTES + 1 }),
    /profile_photo_too_large/,
  );
});

test("l’upload utilise le bucket privé, un chemin UUID et aucun upsert", async () => {
  const client = mockClient();
  await new ProfilePhotoRepository(client).uploadPersonProfilePhoto(
    PERSON_ID,
    file("image/jpeg"),
    "verification_team",
  );
  assert.equal(client.calls.find((call) => call.name === "bucket").bucket, PROFILE_PHOTO_BUCKET);
  const upload = client.calls.find((call) => call.name === "upload");
  assert.match(upload.path, new RegExp(`^people/${PERSON_ID}/profile/[0-9a-f-]+\\.jpg$`));
  assert.equal(upload.options.upsert, false);
});

test("l’activation SQL reçoit la taille, le MIME, la personne et la visibilité", async () => {
  const client = mockClient();
  await new ProfilePhotoRepository(client).uploadPersonProfilePhoto(
    PERSON_ID,
    file("image/png", 25),
    "taranaka",
  );
  const rpc = client.calls.find((call) => call.name === "activate_person_profile_photo");
  assert.equal(rpc.payload.p_person_id, PERSON_ID);
  assert.equal(rpc.payload.p_media_type, "image/png");
  assert.equal(rpc.payload.p_size_bytes, 25);
  assert.equal(rpc.payload.p_visibility, "taranaka");
});

test("la lecture produit une URL signée courte et jamais une URL publique", async () => {
  const client = mockClient();
  const photo = await new ProfilePhotoRepository(client).getPersonProfilePhoto(PERSON_ID);
  assert.match(photo.signedUrl, /^https:\/\/signed\.invalid\//);
  assert.equal(client.calls.find((call) => call.name === "signed").seconds, 300);
  assert.equal(client.calls.some((call) => call.name === "getPublicUrl"), false);
});

test("le remplacement réutilise le workflow transactionnel d’activation", async () => {
  const client = mockClient();
  await new ProfilePhotoRepository(client).replacePersonProfilePhoto(
    PERSON_ID,
    file("image/webp"),
    "validated_members",
  );
  assert.equal(client.calls.filter((call) => call.name === "activate_person_profile_photo").length, 1);
});

test("le retrait archive la référence sans DELETE SQL direct", async () => {
  const client = mockClient();
  await new ProfilePhotoRepository(client).archivePersonProfilePhoto(FILE_ID);
  assert.equal(client.calls.at(-1).name, "archive_person_profile_photo");
});

test("un échec upload ne crée aucune référence SQL", async () => {
  const client = mockClient({ uploadError: { message: "network" } });
  await assert.rejects(
    new ProfilePhotoRepository(client).uploadPersonProfilePhoto(
      PERSON_ID,
      file("image/jpeg"),
      "verification_team",
    ),
  );
  assert.equal(client.calls.some((call) => call.name === "activate_person_profile_photo"), false);
});

test("un échec SQL déclenche le nettoyage compensatoire du fichier orphelin", async () => {
  const client = mockClient({ rpcError: { message: "rls" } });
  await assert.rejects(
    new ProfilePhotoRepository(client).uploadPersonProfilePhoto(
      PERSON_ID,
      file("image/jpeg"),
      "verification_team",
    ),
  );
  assert.equal(client.calls.some((call) => call.name === "remove"), true);
});

test("la visibilité privée reste prudente par défaut", () => {
  assert.equal(profilePhotoVisibilityFromForm("private"), "verification_team");
  assert.equal(profilePhotoVisibilityFromForm(undefined), "verification_team");
});

test("les visibilités Taranaka et membres validés restent distinctes", () => {
  assert.equal(profilePhotoVisibilityFromForm("taranaka"), "taranaka");
  assert.equal(profilePhotoVisibilityFromForm("validated"), "validated_members");
});

test("la migration crée un bucket privé dédié et limite formats et taille", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310006_profile_photo_storage.sql", import.meta.url), "utf8");
  assert.match(sql, /'pitikorana-private'[\s\S]*false[\s\S]*5242880/i);
  assert.match(sql, /image\/jpeg[\s\S]*image\/png[\s\S]*image\/webp/i);
  assert.doesNotMatch(sql, /update\s+storage\.buckets/i);
});

test("une seule photo active est garantie et l’ancienne est archivée", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310006_profile_photo_storage.sql", import.meta.url), "utf8");
  assert.match(sql, /unique index files_one_active_profile_photo_per_person/i);
  assert.match(sql, /set\s+active = false,[\s\S]*archived_at = now\(\)/i);
  assert.match(sql, /set replaced_by = v_new_file_id/i);
});

test("le consentement photo et la visibilité gouvernent la lecture", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310006_profile_photo_storage.sql", import.meta.url), "utf8");
  assert.match(sql, /consent_type = 'photo_storage'/i);
  assert.match(sql, /consent\.status = 'granted'/i);
  assert.match(sql, /shares_taranaka_with_current_person/i);
});

test("anon, genealogy_validator et technical_admin n’obtiennent aucun privilège indu", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310006_profile_photo_storage.sql", import.meta.url), "utf8");
  assert.match(sql, /revoke all on table pitikorana\.files from public, anon/i);
  assert.doesNotMatch(sql, /has_role\('(genealogy_validator|technical_admin)'\)/i);
  assert.doesNotMatch(sql, /grant[^;]*\bto\s+(anon|public)\b/i);
});

test("les policies Storage ne ciblent que le bucket PITIK’ORANA", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310006_profile_photo_storage.sql", import.meta.url), "utf8");
  const storagePolicies = sql.match(/create policy pitikorana_profile[\s\S]*?;\s*/gi) ?? [];
  assert.equal(storagePolicies.length, 3);
  for (const policy of storagePolicies) assert.match(policy, /bucket_id = 'pitikorana-private'/i);
  assert.doesNotMatch(sql, /bucket_id\s*<>\s*'pitikorana-private'/i);
});

test("les fonctions SECURITY DEFINER ont un search_path sûr", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310006_profile_photo_storage.sql", import.meta.url), "utf8");
  const definerCount = (sql.match(/security definer/gi) ?? []).length;
  assert.equal(definerCount, 5);
  assert.equal((sql.match(/set search_path = pg_catalog, pitikorana/gi) ?? []).length, definerCount);
});

test("l’audit ne contient ni URL signée, ni token, ni contenu binaire", async () => {
  const sql = await readFile(new URL("../supabase/migrations/202607310006_profile_photo_storage.sql", import.meta.url), "utf8");
  const auditStatements = sql.match(/insert into pitikorana\.audit_logs[\s\S]*?\n\s*\);/gi) ?? [];
  assert.equal(auditStatements.length, 2);
  for (const statement of auditStatements) {
    assert.doesNotMatch(statement, /signed|token|object_path|binary|content/i);
  }
});

test("la fiche UUID utilise Storage et aucun avatar démo", async () => {
  const [app, component] = await Promise.all([
    readFile(new URL("../app/PitikApp.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/components/profile-photo.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(app, /ProfilePhotoAvatar personId=\{person\.id\}/);
  assert.match(app, /getProfilePhotoRepository\(\)\.getPersonProfilePhoto/);
  assert.match(component, /createSignedUrl|ProfilePhotoField/);
  assert.doesNotMatch(component, /demo-/i);
});

test("le diagnostic retourne un résultat unique et reste en lecture seule", async () => {
  const sql = await readFile(new URL("../outputs/SQL_DIAGNOSTIC_PATCH9_PHOTO_STORAGE_SINGLE_RESULT.sql", import.meta.url), "utf8");
  assert.match(sql, /^\s*--[\s\S]*\bwith\b/i);
  assert.equal((sql.match(/;\s*$/g) ?? []).length, 1);
  assert.match(sql, /STORAGE_BUCKET/);
  assert.doesNotMatch(sql, /^\s*(insert|update|delete|alter|drop|create|grant|revoke)\b/im);
});

test("MANUAL_READY est strictement identique à la migration source", async () => {
  const [source, manual] = await Promise.all([
    readFile(new URL("../supabase/migrations/202607310006_profile_photo_storage.sql", import.meta.url), "utf8"),
    readFile(new URL("../outputs/202607310006_profile_photo_storage_MANUAL_READY.sql", import.meta.url), "utf8"),
  ]);
  assert.equal(manual, source);
});
