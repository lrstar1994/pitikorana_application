"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  buildSupportContactLinks,
} from "../../src/config/support";
import {
  getSupportRepository,
  supportChannels,
  supportSubjects,
  type PublicSupportRequestInput,
  type SupportAssignee,
  type SupportChannel,
  type SupportHistoryItem,
  type SupportRequest,
  type SupportStatus,
  type SupportSubject,
  SupportValidationError,
} from "../../src/lib/support-repository";
import { isSupabaseConfigured } from "../../src/lib/supabase";
import { supportMessages } from "../i18n-support";
import type { Language } from "../i18n";

const subjectMessageKeys: Record<SupportSubject, keyof typeof supportMessages.fr> = {
  connection_problem: "subjectConnection",
  registration_help: "subjectRegistration",
  profile_help: "subjectProfile",
  information_correction: "subjectCorrection",
  genealogy_question: "subjectGenealogy",
  general_question: "subjectGeneral",
  other: "subjectOther",
};

const channelMessageKeys: Record<SupportChannel, keyof typeof supportMessages.fr> = {
  phone: "phone",
  whatsapp: "whatsapp",
  facebook: "facebook",
  email: "email",
};

const statusMessageKeys: Record<SupportStatus, keyof typeof supportMessages.fr> = {
  new: "statusNew",
  in_progress: "statusInProgress",
  answered: "statusAnswered",
  closed: "statusClosed",
};

const emptyForm: PublicSupportRequestInput = {
  requesterName: "",
  phone: "",
  email: "",
  facebook: "",
  preferredChannel: "phone",
  subject: "general_question",
  message: "",
  website: "",
};

function initialLanguage(): Language {
  if (typeof window === "undefined") return "mg";
  return window.localStorage.getItem("pitik-language") === "fr" ? "fr" : "mg";
}

function setDocumentLanguage(language: Language) {
  window.localStorage.setItem("pitik-language", language);
  document.documentElement.lang = language;
}

function supportFeedbackKey(error: unknown): keyof typeof supportMessages.fr {
  if (!(error instanceof SupportValidationError)) return "supportError";
  if (error.reason === "name_required") return "supportNameRequired";
  if (error.reason === "message_required") return "supportMessageRequired";
  if (error.reason === "contact_required") return "supportContactRequired";
  if (
    error.reason === "name_too_long"
    || error.reason === "message_too_long"
    || error.reason === "facebook_invalid"
  ) {
    return "supportLengthError";
  }
  if (error.reason === "phone_invalid" || error.reason === "email_invalid") {
    return "supportFormatError";
  }
  if (error.reason === "unsafe_text") return "supportUnsafeText";
  return "supportError";
}

function PublicBrand() {
  return <div className="support-brand">
    <span>✦</span>
    <strong>PITIK’ORANA</strong>
  </div>;
}

export function SupportPublicPage() {
  const [language, setLanguage] = useState<Language>("mg");
  const [form, setForm] = useState<PublicSupportRequestInput>(emptyForm);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<keyof typeof supportMessages.fr | null>(null);
  const [sent, setSent] = useState(false);
  const contacts = useMemo(() => buildSupportContactLinks(), []);
  const t = supportMessages[language];

  useEffect(() => {
    const timer = window.setTimeout(() => setLanguage(initialLanguage()), 0);
    return () => window.clearTimeout(timer);
  }, []);

  const changeLanguage = (next: Language) => {
    setLanguage(next);
    setDocumentLanguage(next);
  };

  const setField = <K extends keyof PublicSupportRequestInput>(
    key: K,
    value: PublicSupportRequestInput[K],
  ) => {
    setForm((current) => ({ ...current, [key]: value }));
    setFeedback(null);
    setSent(false);
  };

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setFeedback(null);
    setSent(false);
    try {
      if (!isSupabaseConfigured) throw new Error("support_unavailable");
      await getSupportRepository().submitPublicRequest(form);
      setForm(emptyForm);
      setSent(true);
    } catch (error) {
      setFeedback(supportFeedbackKey(error));
    } finally {
      setBusy(false);
    }
  };

  return <main className="support-public-page">
    <header className="support-public-header">
      <PublicBrand />
      <div className="language">
        <button className={language === "mg" ? "active" : ""} onClick={() => changeLanguage("mg")}>MG</button>
        <span>|</span>
        <button className={language === "fr" ? "active" : ""} onClick={() => changeLanguage("fr")}>FR</button>
      </div>
    </header>

    <section className="support-public-hero">
      <div>
        <span className="eyebrow">{t.needHelp}</span>
        <h1>{t.contactUs}</h1>
        <p>{t.supportIntro}</p>
        <Link className="support-back-link" href="/connexion">← {t.backToLogin}</Link>
      </div>
      <aside className="support-contact-card">
        <h2>{t.supportContacts}</h2>
        {contacts.length === 0
          ? <p>{t.noConfiguredContact}</p>
          : <div className="support-contact-links">
              {contacts.map((contact) => <a key={contact.type} href={contact.href}>
                <span>{contact.type === "phone" ? "☎" : contact.type === "whatsapp" ? "◉" : contact.type === "facebook" ? "f" : "@"}</span>
                <span><strong>{t[channelMessageKeys[contact.type]]}</strong><small>{contact.value}</small></span>
              </a>)}
            </div>}
      </aside>
    </section>

    <section className="support-form-card">
      <div className="support-form-heading">
        <span className="eyebrow orange">{t.needHelp}</span>
        <h2>{t.sendRequest}</h2>
        <p>{t.supportFormHelp}</p>
      </div>
      <form onSubmit={(event) => void submit(event)}>
        <div className="support-form-grid">
          <label>{t.requesterName}
            <input
              value={form.requesterName}
              maxLength={120}
              autoComplete="name"
              required
              onChange={(event) => setField("requesterName", event.target.value)}
            />
          </label>
          <label>{t.responseContact}
            <input
              value={form.phone}
              maxLength={30}
              inputMode="tel"
              autoComplete="tel"
              onChange={(event) => setField("phone", event.target.value)}
            />
          </label>
          <label>{t.emailOptional}
            <input
              type="email"
              value={form.email}
              maxLength={254}
              inputMode="email"
              autoComplete="email"
              onChange={(event) => setField("email", event.target.value)}
            />
          </label>
          <label>{t.facebookOptional}
            <input
              value={form.facebook}
              maxLength={255}
              onChange={(event) => setField("facebook", event.target.value)}
            />
          </label>
          <label>{t.subject}
            <select
              value={form.subject}
              onChange={(event) => setField("subject", event.target.value as SupportSubject)}
            >
              {supportSubjects.map((subject) =>
                <option key={subject} value={subject}>{t[subjectMessageKeys[subject]]}</option>)}
            </select>
          </label>
          <label>{t.preferredChannel}
            <select
              value={form.preferredChannel}
              onChange={(event) => setField("preferredChannel", event.target.value as SupportChannel)}
            >
              {supportChannels.map((channel) =>
                <option key={channel} value={channel}>{t[channelMessageKeys[channel]]}</option>)}
            </select>
          </label>
          <label className="support-message-field">{t.message}
            <textarea
              value={form.message}
              maxLength={4000}
              rows={7}
              required
              onChange={(event) => setField("message", event.target.value)}
            />
            <small>{form.message.length}/4000</small>
          </label>
          <label className="support-honeypot" aria-hidden="true">
            Website
            <input
              tabIndex={-1}
              autoComplete="off"
              value={form.website}
              onChange={(event) => setField("website", event.target.value)}
            />
          </label>
        </div>
        {sent && <div className="support-feedback success" role="status">✓ {t.sentConfirmation}</div>}
        {feedback && <div className="support-feedback error" role="alert">{t[feedback]}</div>}
        <button className="primary support-submit" disabled={busy} type="submit">
          {busy ? t.sending : t.sendRequest}
        </button>
      </form>
    </section>
  </main>;
}

function formatDate(value: string, language: Language) {
  return new Intl.DateTimeFormat(language === "fr" ? "fr-FR" : "mg-MG", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

function requestContacts(request: SupportRequest) {
  return [
    request.phone && { label: "phone", value: request.phone },
    request.email && { label: "email", value: request.email },
    request.facebook && { label: "facebook", value: request.facebook },
  ].filter((item): item is { label: string; value: string } => Boolean(item));
}

export function SupportAdminScreen({
  language,
  currentProfileId,
}: {
  language: Language;
  currentProfileId: string;
}) {
  const t = supportMessages[language];
  const [requests, setRequests] = useState<SupportRequest[]>([]);
  const [assignees, setAssignees] = useState<SupportAssignee[]>([]);
  const [history, setHistory] = useState<SupportHistoryItem[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const selectedIdRef = useRef("");
  const [assignedTo, setAssignedTo] = useState("");
  const [internalNote, setInternalNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<"saved" | "error" | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setFeedback("error");
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const repository = getSupportRepository();
      const [nextRequests, nextAssignees] = await Promise.all([
        repository.listRequests(),
        repository.listAssignees(),
      ]);
      setRequests(nextRequests);
      setAssignees(nextAssignees);
      const nextSelected = nextRequests.find((request) =>
        request.id === selectedIdRef.current) ?? nextRequests[0] ?? null;
      selectedIdRef.current = nextSelected?.id ?? "";
      setSelectedId(selectedIdRef.current);
      setAssignedTo(nextSelected?.assignedTo ?? "");
      setInternalNote(nextSelected?.internalNote ?? "");
      setFeedback(null);
    } catch {
      setFeedback("error");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const selected = useMemo(
    () => requests.find((request) => request.id === selectedId) ?? null,
    [requests, selectedId],
  );

  useEffect(() => {
    if (!selected) return;
    let active = true;
    void getSupportRepository().listHistory(selected.id)
      .then((items) => {
        if (active) setHistory(items);
      })
      .catch(() => {
        if (active) setHistory([]);
      });
    return () => {
      active = false;
    };
  }, [selected]);

  const manage = async (
    status: SupportStatus,
    nextAssignedTo = assignedTo,
  ) => {
    if (!selected) return;
    setBusy(true);
    setFeedback(null);
    try {
      await getSupportRepository().manageRequest({
        requestId: selected.id,
        status,
        assignedTo: nextAssignedTo || null,
        internalNote,
      });
      setFeedback("saved");
      await load();
    } catch {
      setFeedback("error");
    } finally {
      setBusy(false);
    }
  };

  return <>
    <section className="page-heading">
      <div>
        <span className="eyebrow">{t.supportNav.toUpperCase()}</span>
        <h1>{t.receivedRequests}</h1>
        <p>{t.supportQueueSubtitle}</p>
      </div>
    </section>
    {feedback && <div className={`support-feedback ${feedback === "saved" ? "success" : "error"}`}>
      {feedback === "saved" ? t.requestSaved : t.internalAccessError}
    </div>}
    {loading
      ? <section className="panel support-loading">{t.loading}</section>
      : requests.length === 0
        ? <section className="panel support-loading">{t.noRequests}</section>
        : <div className="support-admin-layout">
            <section className="panel support-queue">
              {requests.map((request) => <button
                key={request.id}
                className={request.id === selectedId ? "support-queue-item active" : "support-queue-item"}
                onClick={() => {
                  selectedIdRef.current = request.id;
                  setSelectedId(request.id);
                  setAssignedTo(request.assignedTo ?? "");
                  setInternalNote(request.internalNote ?? "");
                  setHistory([]);
                }}
              >
                <span className={`badge support-status ${request.status}`}>{t[statusMessageKeys[request.status]]}</span>
                <strong>{request.requesterName}</strong>
                <small>{t[subjectMessageKeys[request.subject]]}</small>
                <small>{formatDate(request.createdAt, language)}</small>
                <small>{request.assignedName ?? t.unassigned}</small>
              </button>)}
            </section>

            {selected && <section className="panel support-detail">
              <div className="panel-heading">
                <div>
                  <span className={`badge support-status ${selected.status}`}>{t[statusMessageKeys[selected.status]]}</span>
                  <h2>{t[subjectMessageKeys[selected.subject]]}</h2>
                </div>
                <small>{formatDate(selected.createdAt, language)}</small>
              </div>
              <dl className="support-request-meta">
                <dt>{t.requester}</dt><dd>{selected.requesterName}</dd>
                <dt>{t.preferredChannel}</dt><dd>{t[channelMessageKeys[selected.preferredChannel]]}</dd>
                {requestContacts(selected).map((contact) => <div key={contact.label} className="support-meta-row">
                  <dt>{t[channelMessageKeys[contact.label as SupportChannel]]}</dt><dd>{contact.value}</dd>
                </div>)}
              </dl>
              <div className="support-request-message">
                <h3>{t.message}</h3>
                <p>{selected.message}</p>
              </div>
              <div className="support-manage-grid">
                <label>{t.assignee}
                  <select value={assignedTo} onChange={(event) => setAssignedTo(event.target.value)}>
                    <option value="">{t.unassigned}</option>
                    {assignees.map((assignee) =>
                      <option key={assignee.id} value={assignee.id}>{assignee.displayName}</option>)}
                  </select>
                </label>
                <label>{t.internalNote}
                  <textarea
                    rows={4}
                    maxLength={2000}
                    value={internalNote}
                    onChange={(event) => setInternalNote(event.target.value)}
                  />
                </label>
              </div>
              <div className="support-actions">
                {!selected.assignedTo && <button
                  className="orange-button"
                  disabled={busy}
                  onClick={() => {
                    setAssignedTo(currentProfileId);
                    void manage("in_progress", currentProfileId);
                  }}
                >{t.takeOwnership}</button>}
                {selected.status === "new" && <button disabled={busy} onClick={() => void manage("in_progress")}>{t.markInProgress}</button>}
                {selected.status !== "answered" && selected.status !== "closed" && <button disabled={busy} onClick={() => void manage("answered")}>{t.markAnswered}</button>}
                {selected.status !== "closed" && <button disabled={busy} onClick={() => void manage("closed")}>{t.closeRequest}</button>}
                <button className="primary" disabled={busy} onClick={() => void manage(selected.status)}>{t.saveChanges}</button>
              </div>
              <div className="support-history">
                <h3>{t.history}</h3>
                {history.map((item) => <article key={item.id}>
                  <strong>{item.actorName ?? "PITIK’ORANA"}</strong>
                  <span>{item.action}</span>
                  <small>{formatDate(item.createdAt, language)}</small>
                </article>)}
              </div>
            </section>}
          </div>}
  </>;
}
