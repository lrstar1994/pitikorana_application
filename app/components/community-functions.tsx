"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  communityFunctionCodes,
  getCommunityFunctionsRepository,
  type CommunityAssignment,
  type CommunityFunction,
  type CommunityFunctionCode,
  type CommunityScopeType,
  type SaveCommunityAssignmentInput,
  type TaranakaReferent,
} from "../../src/lib/community-functions-repository";
import {
  getFamilyRepository,
  type FamilyReferenceRecord,
} from "../../src/lib/family-repository";
import type { CensusPerson } from "../../src/lib/census-person-repository";
import { isSupabaseConfigured } from "../../src/lib/supabase";
import { communityMessages } from "../i18n-community";
import type { Language } from "../i18n";
import { DateInput } from "./date-input";
import { formatIsoDateToDisplay, parseDisplayDateToIso } from "../../src/lib/date-input";

type Feedback = "saved" | "ended" | "duplicate" | "unauthorized" | "error" | null;

const FUNCTION_LABEL_KEYS: Record<CommunityFunctionCode, string> = {
  genealogy_referent: "genealogyLabel",
  technical_referent: "technicalLabel",
  historian: "historianLabel",
  ambassador: "ambassadorLabel",
  treasurer: "treasurerLabel",
  secretary: "secretaryLabel",
  validation_lead: "validationLabel",
  other: "otherLabel",
};

function dateInputValue(value: string | null | undefined): string {
  return formatIsoDateToDisplay(value);
}

function dateTimeValue(value: string): string | null {
  const iso = parseDisplayDateToIso(value);
  return iso ? new Date(`${iso}T00:00:00`).toISOString() : null;
}

function feedbackFromError(error: unknown): Feedback {
  const message = error instanceof Error ? error.message : String(error);
  if (message.includes("duplicate")) return "duplicate";
  if (message.includes("authorized") || message.includes("authorization")) return "unauthorized";
  return "error";
}

function functionLabel(
  code: CommunityFunctionCode,
  language: Language,
  functions: CommunityFunction[],
): string {
  const fromDatabase = functions.find((item) => item.code === code);
  if (fromDatabase) return language === "fr" ? fromDatabase.labelFr : fromDatabase.labelMg;
  return communityMessages[language][FUNCTION_LABEL_KEYS[code]];
}

function AssignmentDialog({
  language,
  functions,
  references,
  assignment,
  onClose,
  onSaved,
}: {
  language: Language;
  functions: CommunityFunction[];
  references: FamilyReferenceRecord[];
  assignment: CommunityAssignment | null;
  onClose: () => void;
  onSaved: () => Promise<void>;
}) {
  const t = communityMessages[language];
  const repository = getCommunityFunctionsRepository();
  const [personQuery, setPersonQuery] = useState(assignment?.personName ?? "");
  const [personId, setPersonId] = useState(assignment?.personId ?? "");
  const [candidates, setCandidates] = useState<CensusPerson[]>([]);
  const [functionCode, setFunctionCode] = useState<CommunityFunctionCode>(
    assignment?.functionCode ?? "genealogy_referent",
  );
  const [scopeType, setScopeType] = useState<CommunityScopeType>(
    assignment?.scopeType ?? "taranaka",
  );
  const [scopeNodeId, setScopeNodeId] = useState(assignment?.scopeNodeId ?? "");
  const [startsAt, setStartsAt] = useState(
    dateInputValue(assignment?.startsAt) || formatIsoDateToDisplay(new Date().toISOString()),
  );
  const [endsAt, setEndsAt] = useState(dateInputValue(assignment?.endsAt));
  const [notes, setNotes] = useState(assignment?.notes ?? "");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<Feedback>(null);

  useEffect(() => {
    if (assignment || personQuery.trim().length < 2) {
      return;
    }
    const timer = window.setTimeout(() => {
      void repository.searchAssignablePeople(personQuery)
        .then(setCandidates)
        .catch(() => setFeedback("error"));
    }, 220);
    return () => window.clearTimeout(timer);
  }, [assignment, personQuery, repository]);

  const nodeOptions = references.filter((node) =>
    scopeType !== "global" && node.type.toLowerCase() === scopeType);

  const save = async () => {
    const parsedStartsAt = dateTimeValue(startsAt);
    const parsedEndsAt = endsAt ? dateTimeValue(endsAt) : null;
    if (!personId || !functionCode || (scopeType !== "global" && !scopeNodeId) || !parsedStartsAt || (Boolean(endsAt) && !parsedEndsAt)) {
      setFeedback("error");
      return;
    }
    setBusy(true);
    setFeedback(null);
    const input: SaveCommunityAssignmentInput = {
      personId,
      functionCode,
      scopeType,
      scopeNodeId: scopeType === "global" ? null : scopeNodeId,
      startsAt: parsedStartsAt,
      endsAt: parsedEndsAt,
      notes,
    };
    try {
      if (assignment) {
        await repository.updateCommunityFunctionAssignment(assignment.id, input);
      } else {
        await repository.assignCommunityFunction(input);
      }
      await onSaved();
      onClose();
    } catch (error) {
      setFeedback(feedbackFromError(error));
    } finally {
      setBusy(false);
    }
  };

  return <div className="modal-backdrop">
    <section className="reference-modal community-dialog" role="dialog" aria-modal="true">
      <div className="panel-heading">
        <h2>{assignment ? t.edit : t.assign}</h2>
        <button className="icon-button" aria-label={t.cancel} onClick={onClose}>×</button>
      </div>
      {feedback && <div className={`reference-feedback ${feedback === "error" || feedback === "unauthorized" ? "error" : ""}`}>
        {t[feedback]}
      </div>}
      <div className="reference-form">
        <label className="community-person-search">
          {t.searchPerson}
          <input
            value={personQuery}
            disabled={Boolean(assignment)}
            placeholder={t.searchPlaceholder}
            onChange={(event) => {
              setPersonQuery(event.target.value);
              setPersonId("");
            }}
          />
          {!assignment && personQuery.trim().length >= 2 && candidates.length > 0 && <span className="reference-person-suggestions">
            {candidates.map((person) => <button
              type="button"
              key={person.id}
              onClick={() => {
                setPersonId(person.id);
                setPersonQuery(`${person.familyName} ${person.givenName}`.trim());
                setCandidates([]);
              }}
            >
              {person.familyName} {person.givenName}
              <small>{person.birthYear ?? "—"} · {person.taranakaName || "—"} · {person.sampanaName || "—"}</small>
            </button>)}
          </span>}
          <small>{t.accountOptional}</small>
        </label>
        <label>{t.function}
          <select value={functionCode} disabled={Boolean(assignment)} onChange={(event) => setFunctionCode(event.target.value as CommunityFunctionCode)}>
            {communityFunctionCodes.map((code) => <option key={code} value={code}>{functionLabel(code, language, functions)}</option>)}
          </select>
        </label>
        <label>{t.scope}
          <select value={scopeType} onChange={(event) => {
            setScopeType(event.target.value as CommunityScopeType);
            setScopeNodeId("");
          }}>
            <option value="global">{t.global}</option>
            <option value="razambe">{t.razambe}</option>
            <option value="taranaka">{t.taranaka}</option>
            <option value="sampana">{t.sampana}</option>
          </select>
        </label>
        {scopeType !== "global" && <label>{t.scopeNode}
          <select value={scopeNodeId} onChange={(event) => setScopeNodeId(event.target.value)}>
            <option value="">{t.scopeNode}</option>
            {nodeOptions.map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}
          </select>
        </label>}
        <label>{t.startsAt}<DateInput value={startsAt} onValueChange={setStartsAt} /></label>
        <label>{t.endsAt}<DateInput value={endsAt} onValueChange={setEndsAt} /></label>
        <label>{t.notes}<textarea value={notes} onChange={(event) => setNotes(event.target.value)} /></label>
      </div>
      <p className="community-separation-note">ⓘ {t.separationNotice}</p>
      <div className="form-actions">
        <button onClick={onClose}>{t.cancel}</button>
        <button className="primary" disabled={busy || !personId} onClick={() => void save()}>{t.save}</button>
      </div>
    </section>
  </div>;
}

export function CommunityFunctionsAdminScreen({ language }: { language: Language }) {
  const t = communityMessages[language];
  const [functions, setFunctions] = useState<CommunityFunction[]>([]);
  const [assignments, setAssignments] = useState<CommunityAssignment[]>([]);
  const [references, setReferences] = useState<FamilyReferenceRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [feedback, setFeedback] = useState<Feedback>(null);
  const [functionFilter, setFunctionFilter] = useState<CommunityFunctionCode | "">("");
  const [scopeFilter, setScopeFilter] = useState<CommunityScopeType | "">("");
  const [activeFilter, setActiveFilter] = useState<"" | "active" | "inactive">("active");
  const [personFilter, setPersonFilter] = useState("");
  const [dialogAssignment, setDialogAssignment] = useState<CommunityAssignment | null | undefined>(undefined);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setFeedback("error");
      setLoading(false);
      return;
    }
    setLoading(true);
    try {
      const [nextFunctions, nextAssignments, nextReferences] = await Promise.all([
        getCommunityFunctionsRepository().listCommunityFunctions(),
        getCommunityFunctionsRepository().listCommunityAssignments(),
        getFamilyRepository().listReferenceNodes(),
      ]);
      setFunctions(nextFunctions);
      setAssignments(nextAssignments);
      setReferences(nextReferences);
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

  const filteredAssignments = useMemo(() => assignments.filter((assignment) => {
    if (functionFilter && assignment.functionCode !== functionFilter) return false;
    if (scopeFilter && assignment.scopeType !== scopeFilter) return false;
    if (activeFilter === "active" && !assignment.active) return false;
    if (activeFilter === "inactive" && assignment.active) return false;
    if (personFilter && !assignment.personName.toLocaleLowerCase().includes(personFilter.toLocaleLowerCase())) return false;
    return true;
  }), [activeFilter, assignments, functionFilter, personFilter, scopeFilter]);

  const endAssignment = async (assignment: CommunityAssignment) => {
    try {
      await getCommunityFunctionsRepository().endCommunityFunctionAssignment(assignment.id);
      setFeedback("ended");
      await load();
    } catch (error) {
      setFeedback(feedbackFromError(error));
    }
  };

  return <>
    <section className="page-heading">
      <div><span className="eyebrow">{t.functions.toUpperCase()}</span><h1>{t.title}</h1><p>{t.subtitle}</p></div>
      <button className="orange-button" onClick={() => setDialogAssignment(null)}>＋ {t.assign}</button>
    </section>
    {feedback && <div className={`reference-feedback ${feedback === "error" || feedback === "unauthorized" ? "error" : ""}`}>
      {t[feedback]}
    </div>}
    <section className="stat-grid community-stats">
      <article className="stat-card green"><span className="stat-icon">●</span><div><strong>{assignments.filter((item) => item.active).length}</strong><small>{t.activeAssignments}</small></div></article>
      <article className="stat-card blue"><span className="stat-icon">♧</span><div><strong>{assignments.filter((item) => item.functionCode === "genealogy_referent" && item.active).length}</strong><small>{t.genealogyReferents}</small></div></article>
      <article className="stat-card orange"><span className="stat-icon">⚙</span><div><strong>{assignments.filter((item) => item.functionCode === "technical_referent" && item.active).length}</strong><small>{t.technicalReferents}</small></div></article>
      <article className="stat-card purple"><span className="stat-icon">◷</span><div><strong>{assignments.filter((item) => !item.active).length}</strong><small>{t.history}</small></div></article>
    </section>
    <section className="panel">
      <div className="reference-filter-panel community-filters">
        <label>{t.filterFunction}<select value={functionFilter} onChange={(event) => setFunctionFilter(event.target.value as CommunityFunctionCode | "")}><option value="">{t.all}</option>{communityFunctionCodes.map((code) => <option key={code} value={code}>{functionLabel(code, language, functions)}</option>)}</select></label>
        <label>{t.filterScope}<select value={scopeFilter} onChange={(event) => setScopeFilter(event.target.value as CommunityScopeType | "")}><option value="">{t.all}</option><option value="global">{t.global}</option><option value="razambe">{t.razambe}</option><option value="taranaka">{t.taranaka}</option><option value="sampana">{t.sampana}</option></select></label>
        <label>{t.filterStatus}<select value={activeFilter} onChange={(event) => setActiveFilter(event.target.value as typeof activeFilter)}><option value="">{t.all}</option><option value="active">{t.active}</option><option value="inactive">{t.inactive}</option></select></label>
        <label>{t.person}<input value={personFilter} placeholder={t.searchPlaceholder} onChange={(event) => setPersonFilter(event.target.value)} /></label>
        <button onClick={() => { setFunctionFilter(""); setScopeFilter(""); setActiveFilter(""); setPersonFilter(""); }}>{t.clearFilters}</button>
      </div>
      {loading ? <div className="reference-state"><span className="spinner" />{t.loading}</div> :
        filteredAssignments.length === 0 ? <div className="reference-state">{t.empty}</div> :
        <div className="community-assignment-list">
          {filteredAssignments.map((assignment) => <article key={assignment.id}>
            <div className="community-assignment-main">
              <span className="mini-avatar">{assignment.personName.slice(0, 1)}</span>
              <span><strong>{assignment.personName}</strong><small>{functionLabel(assignment.functionCode, language, functions)}</small></span>
            </div>
            <span><strong>{assignment.scopeName || t.global}</strong><small>{t[assignment.scopeType]}</small></span>
            <span><strong>{dateInputValue(assignment.startsAt)}</strong><small>{assignment.endsAt ? dateInputValue(assignment.endsAt) : t.active}</small></span>
            <span className={`badge ${assignment.active ? "green" : "gray"}`}>{assignment.active ? t.active : t.inactive}</span>
            <div className="community-row-actions">
              {assignment.active && <button onClick={() => setDialogAssignment(assignment)}>{t.edit}</button>}
              {assignment.active && <button className="danger" onClick={() => void endAssignment(assignment)}>{t.end}</button>}
            </div>
          </article>)}
        </div>}
    </section>
    {dialogAssignment !== undefined && <AssignmentDialog
      language={language}
      functions={functions}
      references={references}
      assignment={dialogAssignment}
      onClose={() => setDialogAssignment(undefined)}
      onSaved={async () => {
        setFeedback("saved");
        await load();
      }}
    />}
  </>;
}

export function TaranakaReferentsBlock({
  language,
  taranakaId,
}: {
  language: Language;
  taranakaId: string;
}) {
  const t = communityMessages[language];
  const [referents, setReferents] = useState<TaranakaReferent[]>([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoading(true);
      void getCommunityFunctionsRepository().listTaranakaReferents(taranakaId)
        .then((rows) => {
          if (active) setReferents(rows);
        })
        .catch(() => {
          if (active) setReferents([]);
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [taranakaId]);

  const renderGroup = (
    code: TaranakaReferent["functionCode"],
    title: string,
    mission: string,
  ) => {
    const group = referents.filter((referent) => referent.functionCode === code);
    return <section className="community-referent-group">
      <h3>{title}</h3>
      <p>{mission}</p>
      {group.length === 0 ? <small>{t.noReferent}</small> : group.map((referent) => <article key={referent.assignmentId}>
        <span className="mini-avatar">{referent.displayName.slice(0, 1)}</span>
        <span><strong>{referent.displayName}</strong><small>{referent.contactValue ? `${referent.contactType} · ${referent.contactValue}` : t.noContact}</small></span>
        <span className="badge green">{t.active}</span>
      </article>)}
    </section>;
  };

  return <div className="community-referents">
    <h2>{t.referentsTitle}</h2>
    {loading ? <div className="reference-state"><span className="spinner" />{t.loading}</div> : <div className="community-referent-grid">
      {renderGroup("genealogy_referent", t.genealogyReferents, t.genealogyMission)}
      {renderGroup("technical_referent", t.technicalReferents, t.technicalMission)}
    </div>}
  </div>;
}
