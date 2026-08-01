import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import {
  PersonContactRepository,
  contactsAndConsentsToEntryValues,
  entryValuesToPersonConsents,
  entryValuesToPersonContacts,
} from "../src/lib/person-contact-repository.ts";

const draft = {
  familyName: "RAKOTO",
  givenName: "Soa",
  usageName: "",
  alternateNames: [],
  sex: "female",
  lifeStatus: "living",
  birthDate: null,
  birthYear: 1990,
  birthPlace: "",
  currentAddress: "",
  currentCity: "",
  currentRegion: "",
  currentCountry: "",
  razambeId: null,
  taranakaId: null,
  sampanaId: null,
  activityIds: [],
  activityDomainIds: [],
  skillIds: [],
  shareableSkillIds: [],
  interestIds: [],
  status: "draft",
};

function makePerson(id, payload, createdAt) {
  return {
    id,
    ...payload,
    created_at: createdAt,
    updated_at: createdAt,
    created_by: "10000000-0000-4000-8000-000000000001",
    updated_by: "10000000-0000-4000-8000-000000000001",
    deleted_at: null,
    razambe: null,
    taranaka: null,
    sampana: null,
  };
}

function query(rows) {
  const filters = [];
  const evaluate = () => rows.filter((row) => filters.every((filter) => filter(row)));
  return {
    eq(field, value) {
      filters.push((row) => row[field] === value);
      return this;
    },
    is(field, value) {
      filters.push((row) => row[field] === value || (value === null && row[field] == null));
      return this;
    },
    order() {
      return this;
    },
    async maybeSingle() {
      return { data: evaluate()[0] ?? null, error: null };
    },
    then(resolve) {
      return Promise.resolve({ data: evaluate(), error: null }).then(resolve);
    },
  };
}

function createFakeSupabase() {
  const state = { people: [], contacts: [], consents: [], sequence: 0, authorized: true };
  const api = {
    state,
    schema(name) {
      assert.equal(name, "pitikorana");
      return this;
    },
    async rpc(name, parameters) {
      assert.equal(name, "save_census_person_bundle");
      if (!state.authorized) return { data: null, error: { message: "not authorized" } };
      const now = new Date(2026, 6, 31, 10, state.sequence++).toISOString();
      let person = state.people.find((item) => item.id === parameters.p_person_id);
      if (!person) {
        person = makePerson("30000000-0000-4000-8000-000000000001", parameters.p_person, now);
        state.people.push(person);
      } else {
        Object.assign(person, parameters.p_person, { updated_at: now });
      }

      const nextFingerprints = new Set(parameters.p_contacts.map((contact) =>
        `${contact.contact_type}|${contact.label ?? ""}|${contact.value.trim().toLowerCase()}`));
      for (const contact of state.contacts) {
        const fingerprint = `${contact.contact_type}|${contact.label ?? ""}|${contact.value.trim().toLowerCase()}`;
        if (contact.person_id === person.id && !nextFingerprints.has(fingerprint)) contact.archived_at = now;
      }
      for (const contact of parameters.p_contacts) {
        const existing = state.contacts.find((item) =>
          item.person_id === person.id
          && item.archived_at == null
          && item.contact_type === contact.contact_type
          && (item.label ?? "") === (contact.label ?? "")
          && item.value.trim().toLowerCase() === contact.value.trim().toLowerCase());
        if (existing) Object.assign(existing, contact);
        else state.contacts.push({
          id: `40000000-0000-4000-8000-${String(state.contacts.length + 1).padStart(12, "0")}`,
          person_id: person.id,
          ...contact,
          archived_at: null,
          created_at: now,
        });
      }
      for (const consent of parameters.p_consents) {
        const existing = state.consents.find((item) =>
          item.person_id === person.id && item.consent_type === consent.consent_type && item.revoked_at == null);
        if (existing?.status === consent.status && existing.visibility === consent.visibility) continue;
        if (existing) existing.revoked_at = now;
        state.consents.push({
          id: `50000000-0000-4000-8000-${String(state.consents.length + 1).padStart(12, "0")}`,
          person_id: person.id,
          consent_type: consent.consent_type,
          status: consent.status,
          granted: consent.status === "granted" ? true : consent.status === "refused" ? false : null,
          visibility: consent.visibility,
          obtained_at: now,
          revoked_at: null,
        });
      }
      return { data: person.id, error: null };
    },
    from(table) {
      if (table === "people") return { select: () => query(state.people) };
      if (table === "person_contacts") return { select: () => query(state.contacts) };
      if (table === "consent_records") return { select: () => query(state.consents) };
      throw new Error(`Unexpected table ${table}`);
    },
  };
  return api;
}

test("une fiche peut rester sans contact", () => {
  assert.deepEqual(entryValuesToPersonContacts({}), []);
});

test("le téléphone seul produit un contact", () => {
  assert.equal(entryValuesToPersonContacts({ phone: "034 00 000 00" })[0].type, "phone");
});

test("WhatsApp seul reste facultatif et distinct", () => {
  assert.equal(entryValuesToPersonContacts({ whatsapp: "032 00 000 00" })[0].type, "whatsapp");
});

test("Facebook accepte un nom et un lien de profil", () => {
  const contacts = entryValuesToPersonContacts({
    facebookName: "Rakoto Soa",
    facebookUrl: "https://facebook.com/rakoto.soa",
  });
  assert.deepEqual(contacts.map((contact) => contact.label), ["profile_name", "profile_url"]);
});

test("l'e-mail seul produit un contact", () => {
  assert.equal(entryValuesToPersonContacts({ email: "soa@example.org" })[0].type, "email");
});

test("plusieurs coordonnées et plusieurs numéros sont conservés", () => {
  const contacts = entryValuesToPersonContacts({
    phone: "034 00 000 00\n033 00 000 00",
    whatsapp: "032 00 000 00",
    email: "soa@example.org, autre@example.org",
  });
  assert.equal(contacts.length, 5);
});

test("un seul contact du type choisi devient préféré", () => {
  const contacts = entryValuesToPersonContacts({
    phone: "034 00 000 00\n033 00 000 00",
    preferredContact: "phone",
  });
  assert.equal(contacts.filter((contact) => contact.preferred).length, 1);
});

test("la visibilité Taranaka utilise la valeur SQL existante", () => {
  assert.equal(entryValuesToPersonContacts({ phone: "034", phoneVisibility: "taranaka" })[0].visibility, "taranaka");
});

test("la visibilité membres validés utilise la valeur SQL existante", () => {
  assert.equal(entryValuesToPersonContacts({ phone: "034", phoneVisibility: "validated_members" })[0].visibility, "validated_members");
});

test("la visibilité sur demande est la valeur privée par défaut", () => {
  assert.equal(entryValuesToPersonContacts({ phone: "034" })[0].visibility, "on_approved_request");
});

test("un consentement accepté est explicite", () => {
  const consents = entryValuesToPersonConsents({
    censusConsent: "yes",
    photoStorageConsent: "yes",
    notificationConsent: "yes",
  });
  assert.equal(consents[0].status, "granted");
  assert.equal(consents.find((consent) => consent.type === "photo_storage")?.status, "granted");
  assert.equal(consents.find((consent) => consent.type === "notifications")?.status, "granted");
});

test("un consentement refusé n'est jamais converti en accord", () => {
  assert.equal(entryValuesToPersonConsents({ censusConsent: "no" })[0].status, "refused");
});

test("l'absence de réponse reste en attente", () => {
  assert.equal(entryValuesToPersonConsents({})[0].status, "pending_absent_person");
});

test("contacts et consentements survivent à une relecture du repository", async () => {
  const fake = createFakeSupabase();
  const repository = new PersonContactRepository(fake);
  const saved = await repository.savePersonBundle(
    draft,
    entryValuesToPersonContacts({ phone: "034", phoneVisibility: "taranaka" }),
    entryValuesToPersonConsents({ censusConsent: "yes" }),
  );
  const reloaded = await repository.loadPersonBundle(saved.person.id);
  assert.equal(reloaded?.contacts[0].value, "034");
  assert.equal(reloaded?.consents.find((consent) => consent.type === "census_registration")?.status, "granted");
});

test("retirer un contact l'archive et le retire des lectures actives", async () => {
  const fake = createFakeSupabase();
  const repository = new PersonContactRepository(fake);
  const saved = await repository.savePersonBundle(draft, entryValuesToPersonContacts({ phone: "034" }), entryValuesToPersonConsents({}));
  await repository.savePersonBundle({ ...draft, id: saved.person.id }, [], entryValuesToPersonConsents({}));
  assert.equal((await repository.listPersonContacts(saved.person.id)).length, 0);
  assert.equal(fake.state.contacts.length, 1);
  assert.ok(fake.state.contacts[0].archived_at);
});

test("plusieurs autosauvegardes ne dupliquent pas le même contact ni le même consentement", async () => {
  const fake = createFakeSupabase();
  const repository = new PersonContactRepository(fake);
  const contacts = entryValuesToPersonContacts({ phone: "034" });
  const consents = entryValuesToPersonConsents({ censusConsent: "yes" });
  const first = await repository.savePersonBundle(draft, contacts, consents);
  await repository.savePersonBundle({ ...draft, id: first.person.id }, contacts, consents);
  assert.equal(fake.state.contacts.length, 1);
  assert.equal(fake.state.consents.filter((consent) => consent.consent_type === "census_registration").length, 1);
});

test("la conversion de relecture restaure préférences, visibilité et consentements", () => {
  const values = contactsAndConsentsToEntryValues(
    entryValuesToPersonContacts({ facebookName: "Soa", facebookVisibility: "validated_members", preferredContact: "facebook" }),
    entryValuesToPersonConsents({ censusConsent: "no" }),
  );
  assert.equal(values.facebookName, "Soa");
  assert.equal(values.facebookVisibility, "validated_members");
  assert.equal(values.preferredContact, "facebook");
  assert.equal(values.censusConsent, "no");
});

test("les RLS réservent l'écriture aux éditeurs autorisés", async () => {
  const migration = await readFile(new URL("../supabase/migrations/202607310001_contacts_consents.sql", import.meta.url), "utf8");
  const rls = await readFile(new URL("../supabase/migrations/202607300002_auth_roles_rls.sql", import.meta.url), "utf8");
  assert.match(migration, /pitikorana\.can_edit_person\(p_person_id\)/);
  assert.match(rls, /contacts_insert_editor[\s\S]*pitikorana\.can_edit_person\(person_id\)/);
  assert.match(rls, /consents_insert_agent_or_self/);
});

test("aucun accès anon ou policy permissive n'est ajouté", async () => {
  const migration = await readFile(new URL("../supabase/migrations/202607310001_contacts_consents.sql", import.meta.url), "utf8");
  assert.doesNotMatch(migration, /\bgrant\b[\s\S]{0,120}\bto anon\b/i);
  assert.doesNotMatch(migration, /using\s*\(\s*true\s*\)/i);
  assert.doesNotMatch(migration, /\bpublic\./i);
  assert.match(migration, /contact_type in \('phone', 'whatsapp', 'email', 'facebook', 'other'\)/);
});
