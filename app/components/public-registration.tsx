"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import {
  getPublicRegistrationRepository,
  type PublicPersonCandidate,
  type PublicPersonCandidateDetails,
} from "../../src/lib/public-registration-repository";
import { messages, type Language } from "../i18n";
import { registrationMessages } from "../i18n-registration";
import { PersonForm } from "../PitikApp";
import "../registration.css";

export function PublicRegistration() {
  const [language, setLanguage] = useState<Language>("mg");
  const [stage, setStage] = useState<"search" | "form" | "success">("search");
  const [query, setQuery] = useState("");
  const [candidates, setCandidates] = useState<PublicPersonCandidate[]>([]);
  const [selectedCandidate, setSelectedCandidate] = useState<PublicPersonCandidate | undefined>();
  const [candidateDetails, setCandidateDetails] = useState<PublicPersonCandidateDetails | undefined>();
  const [searched, setSearched] = useState(false);
  const [requestId, setRequestId] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const t = registrationMessages[language];
  const common = messages[language];

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const saved = window.localStorage.getItem("pitik-language");
      if (saved === "mg" || saved === "fr") setLanguage(saved);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const changeLanguage = (next: Language) => {
    setLanguage(next);
    window.localStorage.setItem("pitik-language", next);
    document.documentElement.lang = next;
  };

  const search = async () => {
    setBusy(true);
    setError("");
    try {
      setCandidates(await getPublicRegistrationRepository().searchPeople(query));
      setSearched(true);
    } catch {
      setError(t.searchError);
    } finally {
      setBusy(false);
    }
  };

  const beginExisting = async (candidate: PublicPersonCandidate) => {
    setBusy(true);
    setError("");
    try {
      const details = await getPublicRegistrationRepository().loadCandidate(candidate.candidateToken, query);
      setSelectedCandidate(candidate);
      setCandidateDetails(details);
      setStage("form");
    } catch {
      setError(t.candidateLoadError);
    } finally {
      setBusy(false);
    }
  };

  const beginNew = () => {
    setSelectedCandidate(undefined);
    setCandidateDetails(undefined);
    setStage("form");
  };

  return <main className="registration-page">
    <header className="registration-header">
      <a href="/decouvrir" className="registration-back">← {t.back}</a>
      <Image src="/pitikorana-brand-banner.jpg" alt={`${common.appName} — ${common.loginSlogan}`} width={576} height={117} priority unoptimized />
      <div className="language registration-language" aria-label={common.language}>
        <button type="button" className={language === "mg" ? "active" : ""} onClick={() => changeLanguage("mg")}>MG</button>
        <span>|</span>
        <button type="button" className={language === "fr" ? "active" : ""} onClick={() => changeLanguage("fr")}>FR</button>
      </div>
    </header>

    {stage === "success" ? <section className="registration-card registration-success" aria-live="polite">
      <span aria-hidden="true">✓</span>
      <h1>{t.successTitle}</h1>
      <strong>{t.successMg}</strong>
      <p>{t.successText}</p>
      <dl><dt>{t.requestNumber}</dt><dd>{requestId}</dd></dl>
      <p className="registration-reminder">{t.noDuplicateReminder}</p>
      <a className="registration-primary" href="/connexion">{t.home}</a>
    </section> : stage === "search" ? <section className="registration-card">
      <div className="registration-title">
        <span>♧</span><div><h1>{t.title}</h1><p>{t.intro}</p></div>
      </div>
      <div className="registration-search-step">
        <label className="registration-field"><span>{t.searchLabel}</span>
          <input value={query} onChange={(event) => { setQuery(event.target.value); setCandidates([]); setSearched(false); setError(""); }} placeholder={t.searchPlaceholder} autoComplete="name" />
        </label>
        <button className="registration-primary" type="button" onClick={() => void search()} disabled={busy || query.trim().length < 5}>{busy ? t.searching : t.search}</button>
        <p className="registration-privacy">🔒 {t.privacy}</p>
        {error && <div className="registration-error" role="alert">{error}</div>}
        {searched && candidates.length === 0 && <p className="registration-empty">{t.noResult}</p>}
        <div className="registration-candidates">
          {candidates.map((candidate) => <article className="registration-candidate" key={candidate.candidateToken}>
            <div><strong>{candidate.familyName} {candidate.givenNames}</strong>{candidate.usageName && <small>{candidate.usageName}</small>}</div>
            <button type="button" onClick={() => void beginExisting(candidate)} disabled={busy}>{t.openExisting}</button>
          </article>)}
        </div>
        {searched && <button className="registration-secondary wide" type="button" onClick={beginNew} disabled={busy}>{t.createNew}</button>}
      </div>
    </section> : <section className="registration-card registration-complete-person-form">
      <div className="registration-title">
        <span>♧</span><div><h1>{t.title}</h1><p>{t.intro}</p></div>
      </div>
      {selectedCandidate && <p className="registration-info">{t.existingSelected}</p>}
      <button className="registration-secondary registration-change-person" type="button" onClick={() => setStage("search")}>← {t.previous}</button>
      <PersonForm
        key={selectedCandidate?.candidateToken ?? "new"}
        language={language}
        context="public_registration"
        publicRegistration={{
          searchQuery: query,
          existingCandidateToken: selectedCandidate?.candidateToken ?? null,
          candidate: selectedCandidate,
          candidateDetails,
          onSubmitted: (id) => {
            setRequestId(id);
            setStage("success");
          },
        }}
      />
    </section>}
  </main>;
}
