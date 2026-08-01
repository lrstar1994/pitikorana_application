"use client";

export type EntryMode = "guided" | "grouped";
export type EntrySectionStatus = "not_started" | "in_progress" | "complete" | "verify" | "optional_empty";

type Translation = Record<string, string>;

function statusLabel(status: EntrySectionStatus, t: Translation) {
  return status === "complete" ? t.completeSection :
    status === "in_progress" ? t.inProgress :
    status === "verify" ? t.toVerifySection :
    status === "optional_empty" ? t.completeLater :
    t.notStarted;
}

export function EntryModeSelector({ t, mode, onChange }: {
  t: Translation;
  mode: EntryMode;
  onChange: (mode: EntryMode) => void;
}) {
  return <section className="entry-mode-panel" aria-labelledby="entry-mode-title">
    <div><span className="eyebrow">{t.changeEntryMode.toUpperCase()}</span><h2 id="entry-mode-title">{t.entryModeQuestion}</h2></div>
    <div className="entry-mode-options">
      <button className={mode === "guided" ? "selected" : ""} onClick={() => onChange("guided")}>
        <span className="entry-mode-icon">①②③</span>
        <span><strong>{t.guidedMode}</strong><small>{t.guidedModeDescription}</small></span>
      </button>
      <button className={mode === "grouped" ? "selected" : ""} onClick={() => onChange("grouped")}>
        <span className="entry-mode-icon">▤</span>
        <span><strong>{t.groupedMode}</strong><small>{t.groupedModeDescription}</small></span>
      </button>
    </div>
  </section>;
}

export function GuidedEntryStepper({ t, step, onChange }: {
  t: Translation;
  step: number;
  onChange: (step: number) => void;
}) {
  const labels = [t.guidedStepIdentity, t.guidedStepProfile, t.guidedStepAuthorization];
  return <div className="guided-stepper">
    {labels.map((label, index) => <button key={label} className={step === index ? "active" : step > index ? "done" : ""} onClick={() => onChange(index)}>
      <span>{step > index ? "✓" : index + 1}</span><strong>{label}</strong>
    </button>)}
  </div>;
}

export function EntrySection({ id, t, title, required, status, open = true, onToggle, children, compact = false }: {
  id: string;
  t: Translation;
  title: string;
  required: boolean;
  status: EntrySectionStatus;
  open?: boolean;
  onToggle?: () => void;
  children: React.ReactNode;
  compact?: boolean;
}) {
  return <section id={id} className={`entry-section ${compact ? "compact" : ""} ${open ? "open" : "closed"}`}>
    <div className="entry-section-heading">
      <div><h3>{title}</h3><span className={required ? "section-kind required" : "section-kind optional"}>{required ? t.requiredSection : t.optionalSection}</span></div>
      <div><span className={`section-status ${status}`}>{statusLabel(status, t)}</span>{onToggle && <button aria-label={`${open ? t.closeSection : t.openSection} ${title}`} onClick={onToggle}>{open ? "⌃" : "⌄"}</button>}</div>
    </div>
    {open && <div className="entry-section-body">{children}</div>}
  </section>;
}

export function GroupedEntrySummary({ t, sections, onOpen }: {
  t: Translation;
  sections: Array<{ id: string; title: string; status: EntrySectionStatus }>;
  onOpen: (id: string) => void;
}) {
  return <nav className="grouped-summary" aria-label={t.tableOfContents}>
    {sections.map((section, index) => <button key={section.id} className={section.status} onClick={() => onOpen(section.id)}>
      <span>{index + 1}</span><strong>{section.title}</strong>
    </button>)}
  </nav>;
}

export function EntryReview({ t, sections, missingRequired, linksToVerify, duplicate, missingConsents, optionalEmpty }: {
  t: Translation;
  sections: Array<{ title: string; status: EntrySectionStatus }>;
  missingRequired: number;
  linksToVerify: number;
  duplicate: boolean;
  missingConsents: number;
  optionalEmpty: number;
}) {
  return <div className="entry-review">
    <div className="entry-review-sections">{sections.map((section) => <article key={section.title}><strong>{section.title}</strong><span className={`section-status ${section.status}`}>{statusLabel(section.status, t)}</span></article>)}</div>
    <dl>
      <dt>{t.mandatoryMissing}</dt><dd>{missingRequired}</dd>
      <dt>{t.linksToVerify}</dt><dd>{linksToVerify}</dd>
      <dt>{t.possibleDuplicateCheck}</dt><dd>{duplicate ? t.yes : t.no}</dd>
      <dt>{t.missingConsents}</dt><dd>{missingConsents}</dd>
    </dl>
    {optionalEmpty > 0 && <p className="optional-review-info">ⓘ {t.optionalEmpty}</p>}
  </div>;
}
