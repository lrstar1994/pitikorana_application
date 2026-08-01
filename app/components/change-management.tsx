"use client";

import { useMemo, useState } from "react";
import {
  DIRECT_EDITABLE_FIELDS,
  SENSITIVE_FIELDS,
  type AuditEntry,
  type ChangeDecision,
  type ChangeRequest,
  type CorrectionInput,
  type DirectField,
  type SensitiveField,
} from "../../src/lib/change-management";

type Translation = Record<string, string>;

export function changeFieldLabel(field: string, t: Translation): string {
  const labels: Record<string, string> = {
    phone: t.phoneField, whatsapp: t.whatsappField, email: t.emailField, city: t.cityField,
    region: t.regionField, country: t.countryField, activity: t.activityField,
    employer: t.employerField, studies: t.studiesField,
    training: t.trainingField, experience: t.experienceField, skills: t.skillsField,
    shareableSkills: t.shareableSkillsField, interests: t.interestsField, needs: t.needsField,
    photo: t.photoField, photoVisibility: t.photoVisibilityField, phoneVisibility: t.phoneVisibilityField,
    whatsappVisibility: t.whatsappVisibilityField, emailVisibility: t.emailVisibilityField,
    locationVisibility: t.locationVisibilityField, preferredNotification: t.preferredNotificationField,
    consent: t.consentField, razambe: t.razambe, taranaka: t.taranaka, sampana: t.sampana,
    father: t.fatherField, mother: t.motherField, spouse: t.spouse, child: t.childField,
    sibling: t.siblingField, removeParentChild: t.removeParentChildField,
    removeSpouse: t.removeSpouseField, lifeStatus: t.lifeStatusField,
    mergeDuplicates: t.mergeDuplicatesField, splitMergedRecords: t.splitMergedRecordsField,
    referenceRazambe: t.referenceRazambeField, falimanjakaOrigin: t.falimanjakaOriginField,
  };
  return labels[field] ?? field;
}

export function changeStatusLabel(status: ChangeRequest["status"] | "applied", t: Translation): string {
  const labels = {
    pending: t.pendingValidation,
    validated: t.statusValidated,
    rejected: t.statusRejected,
    clarification: t.statusClarification,
    conflict: t.statusConflict,
    applied: t.changesSaved,
  };
  return labels[status];
}

function changeKindLabel(kind: AuditEntry["kind"], t: Translation): string {
  const labels = {
    direct: t.directChanges,
    genealogy: t.genealogyCorrections,
    consent: t.consentsFilter,
    photo: t.photosFilter,
    contact: t.contactsFilter,
    attachment: t.attachmentsFilter,
    duplicate: t.duplicatesFilter,
  };
  return labels[kind];
}

export function DirectEditPanel({ t, values, onSave, onClose }: {
  t: Translation;
  values: Partial<Record<DirectField, string>>;
  onSave: (changes: Partial<Record<DirectField, string>>) => void;
  onClose: () => void;
}) {
  const [draft, setDraft] = useState(values);
  return <div className="record-panel" role="dialog" aria-modal="true" aria-labelledby="direct-edit-title">
    <div className="panel-heading"><h2 id="direct-edit-title">{t.directEditTitle}</h2><button className="icon-button" aria-label={t.close} onClick={onClose}>×</button></div>
    <div className="change-field-grid">
      {DIRECT_EDITABLE_FIELDS.map((field) => <label key={field}>{changeFieldLabel(field, t)}
        {field === "consent"
          ? <select value={draft[field] ?? ""} onChange={(event) => setDraft({ ...draft, [field]: event.target.value })}><option value="Nanaiky">{t.consentGranted}</option><option value="Miandry fanekena">{t.consentPending}</option><option value="Tsy nanaiky">{t.no}</option></select>
          : <input value={draft[field] ?? ""} onChange={(event) => setDraft({ ...draft, [field]: event.target.value })} />}
      </label>)}
    </div>
    <div className="form-actions"><button onClick={onClose}>{t.proposalCancel}</button><button className="primary" onClick={() => onSave(draft)}>{t.saveChanges}</button></div>
  </div>;
}

export function CorrectionRequestPanel({ t, personId, currentValues, onSubmit, onClose }: {
  t: Translation;
  personId: string;
  currentValues: Partial<Record<SensitiveField, string>>;
  onSubmit: (input: CorrectionInput) => void;
  onClose: () => void;
}) {
  const [field, setField] = useState<SensitiveField>("father");
  const [currentValue, setCurrentValue] = useState(currentValues.father ?? "");
  const [proposedValue, setProposedValue] = useState("");
  const [reason, setReason] = useState("");
  const [source, setSource] = useState("");
  const [confirmer, setConfirmer] = useState("");
  const [attachment, setAttachment] = useState("");
  const [additionalNote, setAdditionalNote] = useState("");
  const [submittedBy, setSubmittedBy] = useState("RAKOTO Andry");
  const [error, setError] = useState(false);

  const submit = () => {
    if (!field || !currentValue.trim() || !proposedValue.trim() || !reason.trim() || !submittedBy.trim()) {
      setError(true);
      return;
    }
    onSubmit({
      personId, field, currentValue: currentValue.trim(), proposedValue: proposedValue.trim(),
      reason: reason.trim(), source: source.trim(), confirmer: confirmer.trim(), attachment: attachment.trim(),
      additionalNote: additionalNote.trim(), submittedBy: submittedBy.trim(), assignedTo: "ANDRIAMIH Aina",
    });
  };

  return <div className="record-panel correction-panel" role="dialog" aria-modal="true" aria-labelledby="correction-title">
    <div className="panel-heading"><h2 id="correction-title">{t.correctionRequestTitle}</h2><button className="icon-button" aria-label={t.close} onClick={onClose}>×</button></div>
    {error && <div className="reference-feedback error">! {t.requiredFields}</div>}
    <div className="change-field-grid">
      <label>{t.correctionElement}<select value={field} onChange={(event) => { const next = event.target.value as SensitiveField; setField(next); setCurrentValue(currentValues[next] ?? ""); }}>{SENSITIVE_FIELDS.map((item) => <option key={item} value={item}>{changeFieldLabel(item, t)}</option>)}</select></label>
      <label>{t.currentInformation}<input value={currentValue} onChange={(event) => setCurrentValue(event.target.value)} /></label>
      <label>{t.proposedCorrection}<input value={proposedValue} onChange={(event) => setProposedValue(event.target.value)} /></label>
      <label>{t.correctionReason}<textarea value={reason} onChange={(event) => setReason(event.target.value)} /></label>
      <label>{t.informationSource}<input value={source} onChange={(event) => setSource(event.target.value)} /></label>
      <label>{t.confirmingPerson}<input value={confirmer} onChange={(event) => setConfirmer(event.target.value)} /></label>
      <label>{t.evidenceDocument}<input value={attachment} onChange={(event) => setAttachment(event.target.value)} /></label>
      <label>{t.requestAuthor}<input value={submittedBy} onChange={(event) => setSubmittedBy(event.target.value)} /></label>
      <label>{t.additionalNote}<textarea value={additionalNote} onChange={(event) => setAdditionalNote(event.target.value)} /></label>
    </div>
    <div className="form-actions"><button onClick={onClose}>{t.proposalCancel}</button><button className="primary" onClick={submit}>{t.sendCorrectionRequest}</button></div>
  </div>;
}

export function HistoryPanel({ t, entries, onClose }: { t: Translation; entries: AuditEntry[]; onClose: () => void }) {
  const [kind, setKind] = useState("");
  const [user, setUser] = useState("");
  const [period, setPeriod] = useState("");
  const filtered = useMemo(() => entries.filter((entry) =>
    (!kind || entry.kind === kind) &&
    (!user || entry.actor.toLocaleLowerCase().includes(user.toLocaleLowerCase())) &&
    (!period || entry.createdAt.startsWith(period))
  ), [entries, kind, user, period]);
  return <div className="record-panel history-panel" role="dialog" aria-modal="true" aria-labelledby="history-title">
    <div className="panel-heading"><h2 id="history-title">{t.changeHistoryTitle}</h2><button className="icon-button" aria-label={t.close} onClick={onClose}>×</button></div>
    <div className="history-filters">
      <label>{t.modificationType}<select value={kind} onChange={(event) => setKind(event.target.value)}><option value="">{t.allChanges}</option><option value="direct">{t.directChanges}</option><option value="genealogy">{t.genealogyCorrections}</option><option value="consent">{t.consentsFilter}</option><option value="photo">{t.photosFilter}</option><option value="contact">{t.contactsFilter}</option><option value="attachment">{t.attachmentsFilter}</option><option value="duplicate">{t.duplicatesFilter}</option></select></label>
      <label>{t.period}<input type="month" value={period} onChange={(event) => setPeriod(event.target.value)} /></label>
      <label>{t.userFilter}<input value={user} onChange={(event) => setUser(event.target.value)} /></label>
    </div>
    <div className="history-list">{filtered.length ? filtered.map((entry) => <article key={entry.id}>
      <div><strong>{changeFieldLabel(entry.field, t)}</strong><time>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(entry.createdAt))}</time></div>
      <dl><dt>{t.oldValue}</dt><dd>{entry.oldValue || "—"}</dd><dt>{t.newValue}</dt><dd>{entry.newValue || "—"}</dd><dt>{t.modificationAuthor}</dt><dd>{entry.actor}</dd><dt>{t.modificationType}</dt><dd>{changeKindLabel(entry.kind, t)}</dd><dt>{t.status}</dt><dd>{changeStatusLabel(entry.status, t)}</dd>{entry.validatedBy && <><dt>{t.validatedBy}</dt><dd>{entry.validatedBy}</dd></>}{entry.decisionNote && <><dt>{t.decisionNoteLabel}</dt><dd>{entry.decisionNote}</dd></>}{entry.source && <><dt>{t.informationSource}</dt><dd>{entry.source}</dd></>}</dl>
    </article>) : <div className="empty">{t.noHistory}</div>}</div>
  </div>;
}

export function CorrectionValidationPanel({ t, request, onDecision }: {
  t: Translation;
  request: ChangeRequest;
  onDecision: (decision: ChangeDecision, note: string) => void;
}) {
  const [note, setNote] = useState("");
  const [error, setError] = useState(false);
  const decide = (decision: ChangeDecision) => {
    if (decision !== "validated" && !note.trim()) {
      setError(true);
      return;
    }
    setError(false);
    onDecision(decision, note);
  };
  return <section className="panel compare correction-review">
    <div className="panel-heading"><div><span className="eyebrow">{t.correctionRequestTitle.toUpperCase()}</span><h2>{changeFieldLabel(request.field, t)}</h2></div><span className="badge orange">{changeStatusLabel(request.status, t)}</span></div>
    <div className="compare-grid"><div><h3>{t.currentInformation}</h3><p>{request.currentValue}</p></div><div><h3>{t.proposedCorrection}</h3><p>{request.proposedValue}</p></div></div>
    <dl><dt>{t.correctionReason}</dt><dd>{request.reason}</dd><dt>{t.informationSource}</dt><dd>{request.source || "—"}</dd><dt>{t.evidenceDocument}</dt><dd>{request.attachment || "—"}</dd><dt>{t.requestAuthor}</dt><dd>{request.submittedBy}</dd><dt>{t.requestDate}</dt><dd>{new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" }).format(new Date(request.createdAt))}</dd></dl>
    <label className="decision-field">{t.decisionNoteLabel}<textarea value={note} onChange={(event) => setNote(event.target.value)} /></label>
    {error && <div className="reference-feedback error">! {t.decisionNoteRequired}</div>}
    <div className="form-actions correction-actions"><button className="primary" onClick={() => decide("validated")}>{t.validateCorrection}</button><button onClick={() => decide("rejected")}>{t.rejectCorrection}</button><button onClick={() => decide("clarification")}>{t.requestMoreDetails}</button><button className="danger" onClick={() => decide("conflict")}>{t.markConflict}</button></div>
  </section>;
}
