import type { ValidationRequestRecord } from "../../src/lib/validation-repository";
import type { Language } from "../i18n";
import "../public-registration-admin.css";

function value(record: Record<string, unknown>, key: string): string {
  const item = record[key];
  if (item === null || item === undefined || item === "") return "—";
  return String(item);
}

function object(valueToRead: unknown): Record<string, unknown> {
  return valueToRead && typeof valueToRead === "object" && !Array.isArray(valueToRead)
    ? valueToRead as Record<string, unknown>
    : {};
}

function joined(record: Record<string, unknown>, keys: string[], empty: string): string {
  return keys.map((key) => value(record, key)).filter((item) => item !== "—").join(" · ") || empty;
}

function displayed(valueToRead: unknown, empty: string): string {
  if (valueToRead === null || valueToRead === undefined) return empty;
  if (Array.isArray(valueToRead)) return valueToRead.length ? JSON.stringify(valueToRead) : empty;
  if (typeof valueToRead === "object") {
    return Object.keys(valueToRead as object).length ? JSON.stringify(valueToRead) : empty;
  }
  return String(valueToRead) || empty;
}

export function PublicRegistrationAdminDetail({
  request,
  language,
}: {
  request: ValidationRequestRecord;
  language: Language;
}) {
  if (request.requestType !== "public_registration") return null;
  const proposed = request.proposedValue;
  const current = request.currentValue;
  const identity = object(proposed.identity);
  const contact = object(proposed.contact);
  const family = object(proposed.family);
  const currentIdentity = object(current.identity);
  const currentFamily = object(current.family);
  const consents = object(proposed.consents);
  const fullRecord = object(proposed.fullRecord);
  const relationships = Array.isArray(proposed.relationships) ? proposed.relationships : [];
  const duplicates = Array.isArray(proposed.possibleDuplicates) ? proposed.possibleDuplicates : [];
  const isExisting = request.targetType === "person";
  const labels = language === "fr" ? {
    title: "Demande publique d’inscription",
    existing: "Mise à jour proposée d’une fiche existante",
    created: "Création d’une nouvelle fiche provisoire",
    current: "Valeurs actuelles",
    proposed: "Valeurs proposées",
    identity: "Identité",
    contact: "Coordonnées et remise des identifiants",
    family: "Rattachement",
    duplicates: "Doublons possibles",
    relationships: "Liens familiaux proposés",
    consents: "Consentements",
    profile: "Profil, compétences et centres d’intérêt",
    needs: "Besoins",
    privacy: "Confidentialité et photo",
    sent: "Date d’envoi",
    none: "Aucun signalé",
  } : {
    title: "Fangatahana fisoratana anarana ampahibemaso",
    existing: "Fanovana atolotra ho an’ny fisy efa misy",
    created: "Famoronana fisy vaovao vonjimaika",
    current: "Sandany ankehitriny",
    proposed: "Sandany atolotra",
    identity: "Mombamomba",
    contact: "Fifandraisana sy fandefasana identifiants",
    family: "Rattachement",
    duplicates: "Fisy mety mitovy",
    relationships: "Rohim-pianakaviana atolotra",
    consents: "Fanekena",
    profile: "Mombamomba, fahaiza-manao ary zavatra mahaliana",
    needs: "Filàna",
    privacy: "Tsiambaratelo sy sary",
    sent: "Daty nandefasana",
    none: "Tsy misy voamarika",
  };

  return <section className="public-registration-admin-summary" aria-label={labels.title}>
    <h3>{labels.title}</h3>
    <p className={"public-registration-request-kind " + (isExisting ? "existing" : "new")}>
      {isExisting ? labels.existing : labels.created}
    </p>
    <div className="public-registration-admin-grid">
      <article className="public-registration-comparison">
        <h4>{labels.identity}</h4>
        <div><section><strong>{labels.current}</strong><p>{joined(currentIdentity, ["familyName", "givenNames", "usageName", "sex", "lifeStatus", "birthDate", "birthYear", "birthPlace"], labels.none)}</p></section>
        <section><strong>{labels.proposed}</strong><p>{joined(identity, ["familyName", "givenNames", "usageName", "sex", "lifeStatus", "birthDate", "birthYear", "birthPlace"], labels.none)}</p></section></div>
      </article>
      <article className="public-registration-comparison">
        <h4>{labels.contact}</h4>
        <div><section><strong>{labels.current}</strong><p>{displayed(current.contact, labels.none)}</p></section>
        <section><strong>{labels.proposed}</strong><p>{joined(contact, ["phone", "email", "currentAddress", "preferredContact"], labels.none)}</p><p>{joined(fullRecord, ["whatsapp", "facebookName", "facebookUrl", "address", "city", "region", "country"], labels.none)}</p></section></div>
      </article>
      <article className="public-registration-comparison">
        <h4>{labels.family}</h4>
        <div><section><strong>{labels.current}</strong><p>{joined(currentFamily, ["razambeId", "taranakaId", "sampanaId"], labels.none)}</p></section>
        <section><strong>{labels.proposed}</strong><p>{joined(family, ["razambeId", "taranakaId", "sampanaId"], labels.none)}</p></section></div>
      </article>
      <article><h4>{labels.duplicates}</h4><p>{duplicates.length ? JSON.stringify(duplicates) : labels.none}</p></article>
      <article><h4>{labels.relationships}</h4><p>{relationships.length ? JSON.stringify(relationships) : labels.none}</p></article>
      <article><h4>{labels.consents}</h4><p>{JSON.stringify(consents)}</p></article>
      <article><h4>{labels.profile}</h4><p>{joined(fullRecord, ["currentActivity", "activityDomain", "organizationWorkplace", "currentStudies", "training", "previousExperiences", "diplomasLearning", "skills", "shareableSkills", "interests"], labels.none)}</p></article>
      <article><h4>{labels.needs}</h4><p>{value(fullRecord, "personNeeds")}</p></article>
      <article><h4>{labels.privacy}</h4><p>{joined(fullRecord, ["phoneVisibility", "whatsappVisibility", "emailVisibility", "facebookVisibility", "locationVisibility", "photoVisibility", "photoFileName"], labels.none)}</p></article>
      <article><h4>{labels.sent}</h4><p>{new Date(request.createdAt).toLocaleString(language === "fr" ? "fr-FR" : "mg-MG")}</p></article>
    </div>
  </section>;
}