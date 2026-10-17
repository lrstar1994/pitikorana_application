"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  isEligibleForFamilyLink,
  parseFamilyLinks,
  serializeFamilyLinks,
  type FamilyLinkKind,
  type FamilyLinkRecord,
  type GenderValue,
  type SharedParentsValue,
} from "../../src/lib/family-links";
import type { FamilySearchCandidate } from "../../src/lib/family-repository";
import { DateInput } from "./date-input";
import { formatIsoDateToDisplay, isValidDisplayDate } from "../../src/lib/date-input";

type Translation = Record<string, string>;

const blankRecord = (kind: FamilyLinkKind): FamilyLinkRecord => ({
  id: "",
  source: "provisional",
  familyName: "",
  givenName: "",
  sex: "",
  birthYear: "",
  otherParent: "",
  lifeStatus: "",
  deathDate: "",
  deathYear: "",
  sharedParents: kind === "sibling" ? "unknown" : "",
  sourceDescription: "",
  possibleDuplicate: false,
});

function personToRecord(person: FamilySearchCandidate, kind: FamilyLinkKind, searchQuery: string): FamilyLinkRecord {
  return {
    id: `existing-${person.id}`,
    personId: person.id,
    source: person.provisional ? "provisional" : "existing",
    familyName: person.familyName,
    givenName: person.givenName,
    sex: person.sex,
    birthYear: person.birthYear ? String(person.birthYear) : "",
    otherParent: "",
    lifeStatus: person.lifeStatus === "deceased" ? "dead" : person.lifeStatus === "living" ? "living" : "",
    deathDate: person.lifeStatus === "deceased" && person.deathDate ? formatIsoDateToDisplay(person.deathDate) : "",
    deathYear: person.lifeStatus === "deceased" && !person.deathDate && person.deathYear ? String(person.deathYear) : "",
    sharedParents: kind === "sibling" ? "unknown" : "",
    sourceDescription: searchQuery.trim(),
    possibleDuplicate: person.duplicatePossible,
  };
}

export function FamilyLinkEditor({
  kind,
  t,
  value,
  onChange,
  searchPeople,
  allowPrivateNavigation = true,
}: {
  kind: FamilyLinkKind;
  t: Translation;
  value: string;
  onChange: (value: string) => void;
  searchPeople: (query: string) => Promise<FamilySearchCandidate[]>;
  allowPrivateNavigation?: boolean;
}) {
  const router = useRouter();
  const records = useMemo(() => parseFamilyLinks(value), [value]);
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [searchDone, setSearchDone] = useState(false);
  const [searching, setSearching] = useState(false);
  const [results, setResults] = useState<FamilySearchCandidate[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState<FamilyLinkRecord>(() => blankRecord(kind));
  const single = kind === "father" || kind === "mother" || kind === "spouse";
  const invalidDeathDate = draft.lifeStatus === "dead" && Boolean(draft.deathDate) && !isValidDisplayDate(draft.deathDate ?? "");

  const labels = kind === "child"
    ? { title: t.childrenToLink, add: t.addChildPerson }
    : kind === "sibling"
      ? { title: t.siblingsToLink, add: t.addSiblingPerson }
      : kind === "father"
        ? { title: t.father, add: t.linkFather }
        : kind === "mother"
          ? { title: t.mother, add: t.linkMother }
          : { title: t.spouse, add: t.linkSpouse };

  const normalizedDraftName = `${draft.familyName} ${draft.givenName}`.trim().toLocaleLowerCase();
  const matching = results.filter((person) => person.id !== draft.personId);
  const exactDuplicate = matching.find((person) =>
    `${person.familyName} ${person.givenName}`.trim().toLocaleLowerCase() === normalizedDraftName
    && (!draft.birthYear || person.birthYear === Number(draft.birthYear)));
  const possibleDuplicate = Boolean(
    normalizedDraftName
    && (exactDuplicate || matching.some((person) =>
      `${person.familyName} ${person.givenName}`.toLocaleLowerCase().includes(normalizedDraftName))),
  );

  const reset = () => {
    setSearch("");
    setSearchDone(false);
    setSearching(false);
    setResults([]);
    setEditingId(null);
    setDraft(blankRecord(kind));
  };
  const close = () => {
    setOpen(false);
    reset();
  };
  const saveRecords = (next: FamilyLinkRecord[]) => onChange(serializeFamilyLinks(next));

  const runSearch = async () => {
    if (!search.trim()) return;
    setSearching(true);
    try {
      const candidates = await searchPeople(search);
      setResults(candidates.filter((candidate) => isEligibleForFamilyLink(kind, candidate.sex)));
      setSearchDone(true);
    } finally {
      setSearching(false);
    }
  };

  const addExisting = (person: FamilySearchCandidate) => {
    const nextRecord = personToRecord(person, kind, search);
    const existingIndex = records.findIndex((record) => record.personId === person.id);
    if (existingIndex >= 0) {
      setEditingId(records[existingIndex].id);
      setDraft(records[existingIndex]);
      return;
    }
    saveRecords(single ? [nextRecord] : [...records, nextRecord]);
    close();
  };

  const saveProvisional = () => {
    if (!draft.familyName.trim() || !draft.givenName.trim() || exactDuplicate || invalidDeathDate) return;
    const nextRecord: FamilyLinkRecord = {
      ...draft,
      id: editingId ?? `provisional-${Date.now()}`,
      source: draft.personId ? "existing" : "provisional",
      sourceDescription: draft.sourceDescription?.trim() || search.trim(),
      familyName: draft.familyName.trim(),
      givenName: draft.givenName.trim(),
      birthYear: draft.birthYear.trim(),
      possibleDuplicate,
    };
    saveRecords(editingId
      ? records.map((record) => record.id === editingId ? nextRecord : record)
      : single ? [nextRecord] : [...records, nextRecord]);
    close();
  };

  const edit = (record: FamilyLinkRecord) => {
    setEditingId(record.id);
    setDraft(record);
    setSearch(`${record.familyName} ${record.givenName}`);
    setSearchDone(false);
    setOpen(true);
  };

  return <section className="family-person-block">
    <div className="family-person-heading">
      <div><strong>{labels.title}</strong><small>{t.optionalSection}</small></div>
      {(!single || records.length === 0) && <button type="button" className="primary" onClick={() => { reset(); setOpen(true); }}>＋ {labels.add}</button>}
    </div>
    {records.length === 0
      ? <p className="family-person-empty">{t.noFamilyPersonAdded}</p>
      : <div className="family-person-list">
        {records.map((record) => <article key={record.id}>
          <div className="family-person-avatar">{record.sex === "female" ? t.female.slice(0, 1) : record.sex === "male" ? t.male.slice(0, 1) : "—"}</div>
          <div>
            <strong>{record.familyName} {record.givenName}</strong>
            <small>{record.sex === "male" ? t.male : record.sex === "female" ? t.female : t.sexNotProvided}</small>
            <span>{record.source === "existing" ? t.existingRecord : `${t.provisionalRecord} · ${t.toVerifySection}`}</span>
            {record.possibleDuplicate && <em>{t.possibleDuplicate}</em>}
          </div>
          <div className="family-person-actions">
            <button type="button" onClick={() => edit(record)}>{t.editAction}</button>
            {record.personId && allowPrivateNavigation && <button type="button" onClick={() => router.push(`/fanisana/olona/${record.personId}`)}>{t.viewAction}</button>}
            <button type="button" onClick={() => saveRecords(records.filter((item) => item.id !== record.id))}>{t.removeFromForm}</button>
          </div>
        </article>)}
      </div>}

    {open && <div className="modal-backdrop" role="presentation">
      <section className="reference-modal family-person-modal" role="dialog" aria-modal="true" aria-labelledby={`${kind}-dialog-title`}>
        <div className="panel-heading"><h2 id={`${kind}-dialog-title`}>{editingId ? t.editFamilyPerson : labels.add}</h2><button className="icon-button" aria-label={t.close} onClick={close}>×</button></div>
        <div className="family-search-step">
          <strong>{t.searchExistingFirst}</strong>
          <div className="family-search-row">
            <input value={search} onChange={(event) => { setSearch(event.target.value); setSearchDone(false); }} placeholder={t.familySearchPlaceholder} />
            <button type="button" className="primary" disabled={!search.trim() || searching} onClick={() => void runSearch()}>{searching ? t.loading : t.searchButton}</button>
          </div>
          <small>{t.familySearchHelp}</small>
        </div>
        {searchDone && <div className="family-search-results">
          <strong>{results.length ? t.existingPeopleFound : t.noExistingPersonFound}</strong>
          {results.map((person) => <article key={person.id}>
            <div><strong>{person.familyName} {person.givenName}</strong><small>{person.birthYear ?? "—"} · {person.taranakaName || "—"} · {person.sampanaName || "—"}</small>{person.duplicatePossible && <em>{t.possibleDuplicate}</em>}</div>
            <button type="button" onClick={() => addExisting(person)}>{t.selectExistingPerson}</button>
          </article>)}
        </div>}
        {searchDone && <div className="family-quick-form">
          <div className="section-label"><strong>{editingId ? t.quickEdit : t.createProvisionalRecord}</strong><small>{t.quickCompletionLater}</small></div>
          <div className="reference-form">
            <label>{t.familyName}<input value={draft.familyName} onChange={(event) => setDraft((current) => ({ ...current, familyName: event.target.value }))} /></label>
            <label>{t.givenName}<input value={draft.givenName} onChange={(event) => setDraft((current) => ({ ...current, givenName: event.target.value }))} /></label>
            <label>{t.sex}<select value={draft.sex} onChange={(event) => setDraft((current) => ({ ...current, sex: event.target.value as GenderValue }))}><option value="">{t.choose}</option><option value="male">{t.male}</option><option value="female">{t.female}</option></select></label>
            <label>{t.birthYearOptional}<input inputMode="numeric" maxLength={4} value={draft.birthYear} onChange={(event) => setDraft((current) => ({ ...current, birthYear: event.target.value }))} /></label>
            {kind === "child" && <label>{t.otherParentOptional}<input value={draft.otherParent ?? ""} onChange={(event) => setDraft((current) => ({ ...current, otherParent: event.target.value }))} /></label>}
            <label>{t.lifeStatusIfKnown}<select value={draft.lifeStatus ?? ""} onChange={(event) => setDraft((current) => {
              const lifeStatus = event.target.value as FamilyLinkRecord["lifeStatus"];
              return { ...current, lifeStatus, deathDate: lifeStatus === "dead" ? current.deathDate : "", deathYear: lifeStatus === "dead" ? current.deathYear : "" };
            })}><option value="">{t.choose}</option><option value="living">{t.living}</option><option value="dead">{t.dead}</option></select></label>
            {draft.lifeStatus === "dead" && <>
              <label>{t.deathDate}<DateInput value={draft.deathDate ?? ""} onValueChange={(value) => setDraft((current) => ({ ...current, deathDate: value, deathYear: value.trim() ? "" : current.deathYear }))} /></label>
              <label>{t.deathYear}<input inputMode="numeric" maxLength={4} placeholder="AAAA" value={draft.deathYear ?? ""} onChange={(event) => setDraft((current) => ({ ...current, deathYear: event.target.value, deathDate: event.target.value.trim() ? "" : current.deathDate }))} /></label>
            </>}
            {kind === "sibling" && <label className="span-2">{t.sharedParentsQuestion}<select value={draft.sharedParents ?? "unknown"} onChange={(event) => setDraft((current) => ({ ...current, sharedParents: event.target.value as SharedParentsValue }))}><option value="both">{t.sameFatherMother}</option><option value="father">{t.sameFatherOnly}</option><option value="mother">{t.sameMotherOnly}</option><option value="unknown">{t.notProvided}</option></select></label>}
            <label className="span-2">{t.referenceSource}<input value={draft.sourceDescription ?? ""} onChange={(event) => setDraft((current) => ({ ...current, sourceDescription: event.target.value }))} /></label>
          </div>
          {possibleDuplicate && <div className={`duplicate-warning ${exactDuplicate ? "blocking" : ""}`}>! {exactDuplicate ? t.exactDuplicateUseExisting : t.possibleDuplicate}</div>}
          {kind === "sibling" && draft.sharedParents && draft.sharedParents !== "unknown" && <p className="family-link-note">{t.parentLinksWillBeProposed}</p>}
          <div className="form-actions"><button type="button" onClick={close}>{t.proposalCancel}</button><button type="button" className="primary" disabled={!draft.familyName.trim() || !draft.givenName.trim() || Boolean(exactDuplicate) || invalidDeathDate} onClick={saveProvisional}>{editingId ? t.saveChanges : t.saveProvisionalPerson}</button></div>
        </div>}
      </section>
    </div>}
  </section>;
}
