"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  getValidationRepository,
  type AuditLogRecord,
  type ChangeRequestRecord,
  type SubmitChangeInput,
  type ValidationDecisionInput,
  type ValidationDecisionRecord,
  type ValidationFilters,
  type ValidationQueueStats,
  type ValidationRequestRecord,
  type ValidationStatus,
} from "../../src/lib/validation-repository";
import {
  getFamilyRepository,
  type DerivedSiblingRecord,
  type FamilyReferenceRecord,
} from "../../src/lib/family-repository";
import {
  getCensusPersonRepository,
  type CensusPerson,
} from "../../src/lib/census-person-repository";
import { isSupabaseConfigured } from "../../src/lib/supabase";
import { validationMessages } from "../i18n-validation";
import { PublicRegistrationAdminDetail } from "./public-registration-admin-detail";
import { DateInput } from "./date-input";
import { formatIsoDateToDisplay, parseDisplayDateToIso } from "../../src/lib/date-input";
import { messages, type Language } from "../i18n";

type ViewMode = "requests" | "corrections" | "history";

const EMPTY_STATS: ValidationQueueStats = {
  pending: 0,
  conflict: 0,
  needsInformation: 0,
  recentlyApproved: 0,
};

function displayValue(value: unknown): string {
  if (value === null || value === undefined || value === "") return "—";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  if (Array.isArray(value)) return value.map(displayValue).join(", ");
  if (typeof value === "object") {
    return Object.entries(value as Record<string, unknown>)
      .map(([key, item]) => `${key}: ${displayValue(item)}`)
      .join(" · ");
  }
  return String(value);
}

function statusLabel(status: ValidationStatus | ChangeRequestRecord["status"], language: Language): string {
  const t = validationMessages[language];
  const labels: Record<string, string> = {
    pending: t.pending,
    approved: t.approved,
    validated: t.approved,
    rejected: t.rejected,
    needs_information: t.needsInformation,
    clarification_required: t.needsInformation,
    conflict: t.conflict,
    cancelled: t.cancelled,
  };
  return labels[status] ?? status;
}

function statusTone(status: string): "green" | "orange" | "red" | "blue" | "gray" {
  if (status === "approved" || status === "validated") return "green";
  if (status === "rejected" || status === "conflict") return "red";
  if (status === "pending" || status === "needs_information" || status === "clarification_required") return "orange";
  return "gray";
}

function Badge({ tone, children }: { tone: string; children: React.ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

function ValidationDerivedSiblings({ personId, language }: { personId: string | null; language: Language }) {
  const t = messages[language];
  const [siblings, setSiblings] = useState<DerivedSiblingRecord[]>([]);
  useEffect(() => {
    if (!personId || !isSupabaseConfigured) return;
    let cancelled = false;
    const repository = getFamilyRepository();
    void Promise.all([
      repository.listDerivedSiblings(personId),
      repository.loadFamilyBundle(personId),
    ])
      .then(([items, family]) => {
        if (cancelled) return;
        const explicitSiblingIds = new Set(family.siblings.map((sibling) => sibling.personId));
        setSiblings(items.filter((sibling) => !explicitSiblingIds.has(sibling.personId)));
      })
      .catch(() => { if (!cancelled) setSiblings([]); });
    return () => { cancelled = true; };
  }, [personId]);
  if (siblings.length === 0) return null;
  return <section className="derived-siblings-block validation-derived-siblings">
    <div className="family-person-heading"><div><strong>{t.derivedSiblingsTitle}</strong><small>{t.parentChildSourceOfTruth}</small></div></div>
    <div className="derived-siblings-list">{siblings.map((sibling) => <article key={sibling.personId}>
      <div className="family-person-avatar">{sibling.sex === "female" ? t.female.slice(0, 1) : sibling.sex === "male" ? t.male.slice(0, 1) : "-"}</div>
      <div><strong>{sibling.familyName} {sibling.givenName}</strong><span>{sibling.kind === "full" ? t.sameFatherMother : sibling.kind === "paternal_half" ? t.sameFatherOnly : t.sameMotherOnly}</span></div>
      <Badge tone={sibling.status === "verified" ? "green" : "orange"}>{sibling.status === "verified" ? t.confirmedRelationship : t.relationshipToVerify}</Badge>
    </article>)}</div>
  </section>;
}
function RequestDetail({
  request,
  language,
  onDecide,
  busy,
}: {
  request: ValidationRequestRecord;
  language: Language;
  onDecide: (decision: ValidationDecisionInput, note: string) => Promise<void>;
  busy: boolean;
}) {
  const t = validationMessages[language];
  const [note, setNote] = useState("");
  const [error, setError] = useState("");

  const decide = async (decision: ValidationDecisionInput) => {
    if (decision !== "approved" && !note.trim()) {
      setError(t.noteRequired);
      return;
    }
    setError("");
    await onDecide(decision, note.trim());
    setNote("");
  };

  return <section className="panel compare correction-review">
    <div className="panel-heading">
      <div>
        <span className="eyebrow">{request.requestType.toUpperCase()}</span>
        <h2>{request.personName || request.targetType}</h2>
      </div>
      <Badge tone={statusTone(request.status)}>{statusLabel(request.status, language)}</Badge>
    </div>
    <PublicRegistrationAdminDetail request={request} language={language} />
    <ValidationDerivedSiblings personId={request.personId} language={language} />
    <div className="compare-grid">
      <div><h3>{t.currentValue}</h3><p>{displayValue(request.currentValue)}</p></div>
      <div><h3>{t.proposedValue}</h3><p>{displayValue(request.proposedValue)}</p></div>
    </div>
    <dl>
      <dt>{t.context}</dt><dd>{request.targetType} · {request.targetId ?? request.personId ?? "—"}</dd>
      <dt>{t.source}</dt><dd>{request.sourceId ?? "—"}</dd>
      <dt>{t.informant}</dt><dd>{request.informantPersonId ?? "—"}</dd>
      <dt>{t.submittedBy}</dt><dd>{request.requestedBy ?? "—"}</dd>
      <dt>{t.submittedAt}</dt><dd>{new Date(request.createdAt).toLocaleString()}</dd>
      <dt>{t.priority}</dt><dd>{request.priority}</dd>
    </dl>
    <label className="decision-field">{t.decisionNote}
      <textarea value={note} onChange={(event) => setNote(event.target.value)} />
    </label>
    {error && <div className="reference-feedback error">! {error}</div>}
    <div className="form-actions correction-actions">
      <button className="primary" disabled={busy} onClick={() => void decide("approved")}>{t.approve}</button>
      <button disabled={busy} onClick={() => void decide("rejected")}>{t.reject}</button>
      <button disabled={busy} onClick={() => void decide("needs_information")}>{t.askInformation}</button>
      <button className="danger" disabled={busy} onClick={() => void decide("conflict")}>{t.markConflict}</button>
    </div>
  </section>;
}

function ChangeDetail({
  request,
  language,
  onDecide,
  busy,
}: {
  request: ChangeRequestRecord;
  language: Language;
  onDecide: (decision: ValidationDecisionInput, note: string) => Promise<void>;
  busy: boolean;
}) {
  const t = validationMessages[language];
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const decide = async (decision: ValidationDecisionInput) => {
    if (decision !== "approved" && !note.trim()) {
      setError(t.noteRequired);
      return;
    }
    setError("");
    await onDecide(decision, note.trim());
    setNote("");
  };

  return <section className="panel compare correction-review">
    <div className="panel-heading">
      <div><span className="eyebrow">{t.correctionQueueTitle.toUpperCase()}</span><h2>{request.personName || request.personId}</h2></div>
      <Badge tone={statusTone(request.status)}>{statusLabel(request.status, language)}</Badge>
    </div>
    <p><strong>{t.reason} :</strong> {request.reason}</p>
    <p><strong>{t.source} :</strong> {request.source || "—"}</p>
    <div className="history-list">
      {request.items.map((item) => <article key={item.id}>
        <div><strong>{item.fieldName || item.itemType}</strong></div>
    <div className="compare-grid">
          <div><h3>{t.before}</h3><p>{displayValue(item.currentValue ?? item.currentPersonId ?? item.currentReferenceNodeId)}</p></div>
          <div><h3>{t.after}</h3><p>{displayValue(item.proposedValue ?? item.proposedPersonId ?? item.proposedReferenceNodeId)}</p></div>
        </div>
      </article>)}
    </div>
    <label className="decision-field">{t.decisionNote}
      <textarea value={note} onChange={(event) => setNote(event.target.value)} />
    </label>
    {error && <div className="reference-feedback error">! {error}</div>}
    <div className="form-actions correction-actions">
      <button className="primary" disabled={busy} onClick={() => void decide("approved")}>{t.approve}</button>
      <button disabled={busy} onClick={() => void decide("rejected")}>{t.reject}</button>
      <button disabled={busy} onClick={() => void decide("needs_information")}>{t.askInformation}</button>
      <button className="danger" disabled={busy} onClick={() => void decide("conflict")}>{t.markConflict}</button>
    </div>
  </section>;
}

export function ValidationWorkspace({ language }: { language: Language }) {
  const t = validationMessages[language];
  const [mode, setMode] = useState<ViewMode>("requests");
  const [requests, setRequests] = useState<ValidationRequestRecord[]>([]);
  const [changes, setChanges] = useState<ChangeRequestRecord[]>([]);
  const [history, setHistory] = useState<ValidationDecisionRecord[]>([]);
  const [stats, setStats] = useState<ValidationQueueStats>(EMPTY_STATS);
  const [selectedRequestId, setSelectedRequestId] = useState("");
  const [selectedChangeId, setSelectedChangeId] = useState("");
  const [filters, setFilters] = useState<ValidationFilters>({ status: "" });
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setState("error");
      return;
    }
    setState("loading");
    try {
      const repository = getValidationRepository();
      const [loadedRequests, loadedChanges, loadedHistory, loadedStats] = await Promise.all([
        repository.listValidationRequests(filters),
        repository.listChangeRequests(),
        repository.listValidationHistory(),
        repository.getQueueStats(),
      ]);
      setRequests(loadedRequests);
      setChanges(loadedChanges);
      setHistory(loadedHistory);
      setStats(loadedStats);
      setSelectedRequestId((current) =>
        loadedRequests.some((item) => item.id === current) ? current : loadedRequests[0]?.id ?? ""
      );
      setSelectedChangeId((current) =>
        loadedChanges.some((item) => item.id === current) ? current : loadedChanges[0]?.id ?? ""
      );
      setState("ready");
    } catch {
      setState("error");
    }
  }, [filters]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const selectedRequest = requests.find((item) => item.id === selectedRequestId) ?? requests[0];
  const selectedChange = changes.find((item) => item.id === selectedChangeId) ?? changes[0];
  const requestTypes = useMemo(() => [...new Set(requests.map((item) => item.requestType))], [requests]);

  const decideValidation = async (decision: ValidationDecisionInput, note: string) => {
    if (!selectedRequest) return;
    setBusy(true);
    setNotice("");
    try {
      await getValidationRepository().decideValidation(selectedRequest.id, decision, note);
      setNotice(t.saved);
      await load();
    } catch {
      setNotice(t.actionError);
    } finally {
      setBusy(false);
    }
  };

  const decideChange = async (decision: ValidationDecisionInput, note: string) => {
    if (!selectedChange) return;
    setBusy(true);
    setNotice("");
    try {
      await getValidationRepository().decideChange(selectedChange.id, decision, note);
      setNotice(t.saved);
      await load();
    } catch {
      setNotice(t.actionError);
    } finally {
      setBusy(false);
    }
  };

  return <>
    <section className="page-heading">
      <div><span className="eyebrow">{t.queueTitle.toUpperCase()}</span><h1>{t.queueTitle}</h1></div>
      <div className="validation-tabs">
        <button className={mode === "requests" ? "primary" : ""} onClick={() => setMode("requests")}>{t.recordRequests}</button>
        <button className={mode === "corrections" ? "primary" : ""} onClick={() => setMode("corrections")}>{t.corrections}</button>
        <button className={mode === "history" ? "primary" : ""} onClick={() => setMode("history")}>{t.history}</button>
      </div>
    </section>
    <section className="stat-grid">
      <article className="stat-card orange"><div><strong>{stats.pending}</strong><small>{t.pendingCount}</small></div></article>
      <article className="stat-card red"><div><strong>{stats.conflict}</strong><small>{t.conflictCount}</small></div></article>
      <article className="stat-card blue"><div><strong>{stats.needsInformation}</strong><small>{t.informationCount}</small></div></article>
      <article className="stat-card green"><div><strong>{stats.recentlyApproved}</strong><small>{t.recentApprovedCount}</small></div></article>
    </section>
    {notice && <div className={notice === t.saved ? "success-toast" : "reference-feedback error"} role="status">{notice}</div>}
    {mode === "requests" && <section className="panel filter-panel">
      <div className="filter-grid">
        <label>{t.pendingCount}<select value={filters.status ?? ""} onChange={(event) => setFilters({ ...filters, status: event.target.value as ValidationStatus | "" })}>
          <option value="">{t.allStatuses}</option>
          <option value="pending">{t.pending}</option><option value="approved">{t.approved}</option>
          <option value="rejected">{t.rejected}</option><option value="needs_information">{t.needsInformation}</option>
          <option value="conflict">{t.conflict}</option><option value="cancelled">{t.cancelled}</option>
        </select></label>
        <label>{t.requestTypePerson}<select value={filters.requestType ?? ""} onChange={(event) => setFilters({ ...filters, requestType: event.target.value })}>
          <option value="">{t.allTypes}</option>{requestTypes.map((type) => <option key={type}>{type}</option>)}
        </select></label>
        <label>{t.searchPerson}<input value={filters.personQuery ?? ""} onChange={(event) => setFilters({ ...filters, personQuery: event.target.value })} /></label>
        <label>{t.periodFrom}<DateInput value={filters.from ?? ""} onValueChange={(from) => setFilters({ ...filters, from })} /></label>
        <label>{t.periodTo}<DateInput value={filters.to ?? ""} onValueChange={(to) => setFilters({ ...filters, to })} /></label>
      </div>
    </section>}
    {state === "loading" && <section className="panel reference-state"><span className="spinner" /> {t.loading}</section>}
    {state === "error" && <section className="panel reference-state">! {t.loadError} <button onClick={() => void load()}>↻</button></section>}
    {state === "ready" && mode === "requests" && <div className="validation-layout">
      <section className="panel queue">
        <div className="panel-heading"><h2>{t.queueTitle}</h2></div>
        {requests.length ? requests.map((request) => <button key={request.id} className={selectedRequest?.id === request.id ? "queue-item active" : "queue-item"} onClick={() => setSelectedRequestId(request.id)}>
          <span className="mini-avatar">{(request.personName || request.targetType).slice(0, 1)}</span>
          <span><strong>{request.personName || request.targetType}</strong><small>{request.requestType} · {new Date(request.createdAt).toLocaleDateString()}</small></span>
          <Badge tone={statusTone(request.status)}>{statusLabel(request.status, language)}</Badge>
        </button>) : <div className="empty">{t.noQueue}</div>}
      </section>
      {selectedRequest ? <RequestDetail request={selectedRequest} language={language} onDecide={decideValidation} busy={busy} /> : <section className="panel empty">{t.noQueue}</section>}
    </div>}
    {state === "ready" && mode === "corrections" && <div className="validation-layout">
      <section className="panel queue">
        <div className="panel-heading"><h2>{t.correctionQueueTitle}</h2></div>
        {changes.length ? changes.map((request) => <button key={request.id} className={selectedChange?.id === request.id ? "queue-item active" : "queue-item"} onClick={() => setSelectedChangeId(request.id)}>
          <span className="mini-avatar">⇄</span>
          <span><strong>{request.personName || request.personId}</strong><small>{request.items.map((item) => item.fieldName || item.itemType).join(", ")}</small></span>
          <Badge tone={statusTone(request.status)}>{statusLabel(request.status, language)}</Badge>
        </button>) : <div className="empty">{t.noQueue}</div>}
      </section>
      {selectedChange ? <ChangeDetail request={selectedChange} language={language} onDecide={decideChange} busy={busy} /> : <section className="panel empty">{t.noQueue}</section>}
    </div>}
    {state === "ready" && mode === "history" && <section className="panel">
      <div className="panel-heading"><h2>{t.historyTitle}</h2></div>
      <div className="history-list">{history.length ? history.map((entry) => <article key={entry.id}>
        <div><strong>{statusLabel(entry.decision, language)}</strong><time>{new Date(entry.decidedAt).toLocaleString()}</time></div>
        <dl><dt>{t.decisionBy}</dt><dd>{entry.decidedBy}</dd><dt>{t.decisionNote}</dt><dd>{entry.note || "—"}</dd><dt>{t.before}</dt><dd>{displayValue(entry.oldValues)}</dd><dt>{t.after}</dt><dd>{displayValue(entry.newValues)}</dd></dl>
      </article>) : <div className="empty">{t.auditEmpty}</div>}</div>
    </section>}
  </>;
}

export function SupabasePersonHistory({
  language,
  entries,
  onClose,
}: {
  language: Language;
  entries: AuditLogRecord[];
  onClose: () => void;
}) {
  const t = validationMessages[language];
  return <div className="record-panel history-panel" role="dialog" aria-modal="true" aria-labelledby="supabase-history-title">
    <div className="panel-heading"><h2 id="supabase-history-title">{t.auditTitle}</h2><button className="icon-button" aria-label={t.cancel} onClick={onClose}>×</button></div>
    <div className="history-list">{entries.length ? entries.map((entry) => <article key={entry.id}>
      <div><strong>{entry.action}</strong><time>{new Date(entry.createdAt).toLocaleString()}</time></div>
      <dl><dt>{t.author}</dt><dd>{entry.actorId ?? "—"}</dd><dt>{t.before}</dt><dd>{displayValue(entry.oldValues)}</dd><dt>{t.after}</dt><dd>{displayValue(entry.newValues)}</dd></dl>
    </article>) : <div className="empty">{t.auditEmpty}</div>}</div>
  </div>;
}

function PersonCorrectionPicker({
  label,
  language,
  value,
  onChange,
}: {
  label: string;
  language: Language;
  value: string;
  onChange: (id: string) => void;
}) {
  const t = validationMessages[language];
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<CensusPerson[]>([]);

  useEffect(() => {
    if (query.trim().length < 2) {
      return;
    }
    const timer = window.setTimeout(() => {
      void getCensusPersonRepository().searchPersons({
        familyName: query,
        limit: 8,
      }).then(setResults).catch(() => setResults([]));
    }, 350);
    return () => window.clearTimeout(timer);
  }, [query]);

  const selected = results.find((person) => person.id === value);
  const visibleResults = query.trim().length >= 2 ? results : [];
  return <label>{label}
    <input
      aria-label={t.searchExistingPerson}
      placeholder={t.searchExistingPerson}
      value={selected ? `${selected.familyName} ${selected.givenName}` : query}
      onChange={(event) => {
        setQuery(event.target.value);
        setResults([]);
        onChange("");
      }}
    />
    {visibleResults.length > 0 && <span className="picker-results">
      {visibleResults.map((person) => <button type="button" key={person.id} onClick={() => {
        onChange(person.id);
        setQuery(`${person.familyName} ${person.givenName}`);
        setResults([]);
      }}>{person.familyName} {person.givenName}</button>)}
    </span>}
    {value && <small>{t.selectedPerson} : {value}</small>}
  </label>;
}

export function SupabaseCorrectionRequest({
  language,
  personId,
  onClose,
  onSaved,
}: {
  language: Language;
  personId: string;
  onClose: () => void;
  onSaved: () => void;
}) {
  const t = validationMessages[language];
  const [field, setField] = useState("sampana");
  const [currentValue, setCurrentValue] = useState("");
  const [proposedValue, setProposedValue] = useState("");
  const [reason, setReason] = useState("");
  const [source, setSource] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [references, setReferences] = useState<FamilyReferenceRecord[]>([]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void getFamilyRepository().listReferenceNodes()
        .then(setReferences)
        .catch(() => setReferences([]));
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const referenceType = field === "razambe"
    ? "Razambe"
    : field === "taranaka"
      ? "Taranaka"
      : field === "sampana"
        ? "Sampana"
        : null;
  const referenceOptions = referenceType
    ? references.filter((reference) => reference.type === referenceType)
    : [];
  const isRelationship = field === "father" || field === "mother" || field === "spouse";
  const isDateField = field === "birth_date" || field === "death_date";
  const uuidOrNull = (value: string) =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)
      ? value
      : null;

  const submit = async () => {
    if (!field || !currentValue.trim() || !proposedValue.trim() || !reason.trim()) {
      setError(t.noteRequired);
      return;
    }
    const currentStoredValue = isDateField ? parseDisplayDateToIso(currentValue) : currentValue.trim();
    const proposedStoredValue = isDateField ? parseDisplayDateToIso(proposedValue) : proposedValue.trim();
    if (!currentStoredValue || !proposedStoredValue) {
      setError(t.noteRequired);
      return;
    }
    setBusy(true);
    setError("");
    const input: SubmitChangeInput = {
      personId,
      reason: reason.trim(),
      source: source.trim(),
      items: [{
        itemType: referenceType
          ? "family_reference"
          : isRelationship
            ? "relationship"
            : "field",
        fieldName: field,
        currentPersonId: isRelationship ? uuidOrNull(currentValue.trim()) : null,
        proposedPersonId: isRelationship ? uuidOrNull(proposedValue.trim()) : null,
        currentReferenceNodeId: referenceType ? uuidOrNull(currentValue.trim()) : null,
        proposedReferenceNodeId: referenceType ? uuidOrNull(proposedValue.trim()) : null,
        currentValue: { value: currentStoredValue },
        proposedValue: { value: proposedStoredValue },
      }],
    };
    try {
      await getValidationRepository().submitChange(input);
      onSaved();
    } catch {
      setError(t.actionError);
    } finally {
      setBusy(false);
    }
  };

  return <div className="record-panel correction-panel" role="dialog" aria-modal="true" aria-labelledby="supabase-correction-title">
    <div className="panel-heading"><h2 id="supabase-correction-title">{t.proposeCorrection}</h2><button className="icon-button" aria-label={t.cancel} onClick={onClose}>×</button></div>
    {error && <div className="reference-feedback error">! {error}</div>}
    <div className="change-field-grid">
      <label>{t.fieldToCorrect}<select value={field} onChange={(event) => setField(event.target.value)}>
        <option value="razambe">{t.fieldRazambe}</option><option value="taranaka">{t.fieldTaranaka}</option><option value="sampana">{t.fieldSampana}</option>
        <option value="father">{t.fieldFather}</option><option value="mother">{t.fieldMother}</option><option value="spouse">{t.fieldSpouse}</option>
        <option value="family_name">{t.fieldFamilyName}</option><option value="birth_date">{t.fieldBirthDate}</option>
        <option value="death_date">{t.fieldDeathDate}</option><option value="death_year">{t.fieldDeathYear}</option>
        <option value="life_status">{t.fieldLifeStatus}</option>
      </select></label>
      {isRelationship ? <PersonCorrectionPicker label={t.currentValue} language={language} value={currentValue} onChange={setCurrentValue} /> : <label>{t.currentValue}{referenceType
        ? <select value={currentValue} onChange={(event) => setCurrentValue(event.target.value)}><option value="">—</option>{referenceOptions.map((reference) => <option key={reference.id} value={reference.id}>{reference.name}</option>)}</select>
        : isDateField ? <DateInput value={formatIsoDateToDisplay(currentValue) || currentValue} onValueChange={setCurrentValue} /> : <input value={currentValue} onChange={(event) => setCurrentValue(event.target.value)} />}</label>}
      {isRelationship ? <PersonCorrectionPicker label={t.proposedValue} language={language} value={proposedValue} onChange={setProposedValue} /> : <label>{t.proposedValue}{referenceType
        ? <select value={proposedValue} onChange={(event) => setProposedValue(event.target.value)}><option value="">—</option>{referenceOptions.map((reference) => <option key={reference.id} value={reference.id}>{reference.name}</option>)}</select>
        : isDateField ? <DateInput value={formatIsoDateToDisplay(proposedValue) || proposedValue} onValueChange={setProposedValue} /> : <input value={proposedValue} onChange={(event) => setProposedValue(event.target.value)} />}</label>}
      <label>{t.reason}<textarea value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      <label>{t.source}<input value={source} onChange={(event) => setSource(event.target.value)} /></label>
    </div>
    <div className="form-actions"><button onClick={onClose}>{t.cancel}</button><button className="primary" disabled={busy} onClick={() => void submit()}>{t.sendCorrection}</button></div>
  </div>;
}
