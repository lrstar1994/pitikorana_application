"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import type { Language } from "../i18n";
import { needsMessages } from "../i18n-needs";
import {
  createPersonNeedDraft,
  getPersonNeedsRepository,
  needCategoryCodes,
  parsePersonNeeds,
  serializePersonNeeds,
  type NeedCategoryCode,
  type PersonNeed,
  type PersonNeedDraft,
  type PersonNeedSummary,
  type PersonNeedStatus,
  type PersonNeedVisibility,
} from "../../src/lib/person-needs-repository";

const categoryMessageKeys: Record<NeedCategoryCode, string> = {
  employment: "employment",
  service: "service",
  skill: "skill",
  training_advice: "trainingAdvice",
  material: "material",
  administrative: "administrative",
  social_support: "socialSupport",
  family_support: "familySupport",
  connection: "connection",
  other: "other",
};

function statusLabel(status: PersonNeedStatus, t: Record<string, string>) {
  return t[status];
}

function statusTone(status: PersonNeedStatus) {
  if (status === "active") return "green";
  if (status === "resolved") return "blue";
  if (status === "cancelled") return "red";
  return "gray";
}

function visibilityLabel(visibility: PersonNeedVisibility, t: Record<string, string>) {
  return {
    verification_team: t.privateVisibility,
    taranaka: t.taranakaVisibility,
    validated_members: t.membersVisibility,
    on_approved_request: t.requestVisibility,
  }[visibility];
}

export function PersonNeedsForm({
  language,
  value,
  onChange,
}: {
  language: Language;
  value: string;
  onChange: (value: string) => void;
}) {
  const t = needsMessages[language];
  const needs = useMemo(() => parsePersonNeeds(value), [value]);

  const update = (index: number, patch: Partial<PersonNeedDraft>) => {
    onChange(serializePersonNeeds(needs.map((need, current) =>
      current === index ? { ...need, ...patch } : need)));
  };
  const add = () => onChange(serializePersonNeeds([...needs, createPersonNeedDraft()]));
  const removeDraft = (index: number) =>
    onChange(serializePersonNeeds(needs.filter((_, current) => current !== index)));

  return <div className="person-needs-editor">
    <div className="person-needs-heading">
      <div><strong>{t.title}</strong> <span className="optional-pill">{t.optional}</span></div>
      <button type="button" className="secondary" onClick={add}>{t.add}</button>
    </div>
    {needs.length === 0 && <p className="muted-copy">{t.empty}</p>}
    {needs.map((need, index) => <article className="person-need-card" key={need.clientKey}>
      <div className="person-need-card-head">
        <span className={`status-badge ${statusTone(need.status)}`}>{statusLabel(need.status, t)}</span>
        {!need.id && <button type="button" className="text-button" onClick={() => removeDraft(index)}>{t.removeDraft}</button>}
      </div>
      <div className="entry-field-grid">
        <label>{t.category}
          <select value={need.category} onChange={(event) => update(index, { category: event.target.value as NeedCategoryCode })}>
            {needCategoryCodes.map((code) => <option value={code} key={code}>{t[categoryMessageKeys[code]]}</option>)}
          </select>
        </label>
        <label>{t.shortTitle}
          <input maxLength={160} value={need.title} placeholder={t.titlePlaceholder} onChange={(event) => update(index, { title: event.target.value })} />
        </label>
        <label className="need-description-field">{t.description}
          <textarea value={need.description} placeholder={t.descriptionPlaceholder} onChange={(event) => update(index, { description: event.target.value })} />
        </label>
        <label>{t.visibility}
          <select value={need.visibility} onChange={(event) => update(index, { visibility: event.target.value as PersonNeedVisibility })}>
            <option value="verification_team">{t.privateVisibility}</option>
            <option value="taranaka">{t.taranakaVisibility}</option>
            <option value="validated_members">{t.membersVisibility}</option>
            <option value="on_approved_request">{t.requestVisibility}</option>
          </select>
        </label>
        <label>{t.assistanceType}
          <input value={need.assistanceType} onChange={(event) => update(index, { assistanceType: event.target.value })} />
        </label>
        <label>{t.duration}
          <input value={need.duration} onChange={(event) => update(index, { duration: event.target.value })} />
        </label>
        <label>{t.contactPermission}
          <select value={need.contactPermission ? "yes" : "no"} onChange={(event) => update(index, { contactPermission: event.target.value === "yes" })}>
            <option value="no">{t.no}</option><option value="yes">{t.yes}</option>
          </select>
        </label>
        <label>{t.sensitive}
          <select value={need.sensitive ? "yes" : "no"} onChange={(event) => update(index, { sensitive: event.target.value === "yes" })}>
            <option value="no">{t.no}</option><option value="yes">{t.yes}</option>
          </select>
        </label>
      </div>
    </article>)}
    <small className="need-privacy-note">{t.saveHint}</small>
  </div>;
}

export function PersonNeedsPanel({
  personId,
  language,
}: {
  personId: string;
  language: Language;
}) {
  const t = needsMessages[language];
  const [needs, setNeeds] = useState<PersonNeed[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [busyId, setBusyId] = useState("");
  const [notice, setNotice] = useState("");

  const load = useCallback(async () => {
    setState("loading");
    try {
      setNeeds(await getPersonNeedsRepository().listPersonNeeds(personId));
      setState("ready");
    } catch {
      setState("error");
    }
  }, [personId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const changeStatus = async (
    need: PersonNeed,
    status: Exclude<PersonNeedStatus, "active"> | "active",
  ) => {
    setBusyId(need.id);
    setNotice("");
    try {
      if (status === "active") await getPersonNeedsRepository().reopenPersonNeed(need.id);
      else await getPersonNeedsRepository().closePersonNeed(need.id, status);
      await load();
    } catch {
      setNotice(t.actionError);
    } finally {
      setBusyId("");
    }
  };

  return <section className="panel person-needs-panel">
    <div className="panel-heading"><h2>{t.title}</h2><span className="optional-pill">{t.optional}</span></div>
    {notice && <p className="inline-error">{notice}</p>}
    {state === "loading" && <p>{t.loading}</p>}
    {state === "error" && <p>{t.loadError} <button type="button" onClick={() => void load()}>{t.retry}</button></p>}
    {state === "ready" && needs.length === 0 && <p>{t.empty}</p>}
    {state === "ready" && <div className="person-needs-list">{needs.map((need) => <article key={need.id}>
      <div className="person-need-card-head">
        <strong>{need.title}</strong>
        <span className={`status-badge ${statusTone(need.status)}`}>{statusLabel(need.status, t)}</span>
      </div>
      <p>{need.description}</p>
      <small>{t[categoryMessageKeys[need.category]]} · {visibilityLabel(need.visibility, t)} · {t.updated} {new Date(need.updatedAt).toLocaleDateString(language === "fr" ? "fr-FR" : "mg-MG")}</small>
      <div className="need-actions">
        {need.status === "active"
          ? <>
            <button disabled={busyId === need.id} onClick={() => void changeStatus(need, "resolved")}>{t.markResolved}</button>
            <button disabled={busyId === need.id} onClick={() => void changeStatus(need, "closed")}>{t.close}</button>
          </>
          : <button disabled={busyId === need.id} onClick={() => void changeStatus(need, "active")}>{t.reopen}</button>}
      </div>
    </article>)}</div>}
    <small className="need-privacy-note">{t.saveHint}</small>
  </section>;
}

export function NeedsAdminSummary({ language }: { language: Language }) {
  const t = needsMessages[language];
  const [rows, setRows] = useState<PersonNeedSummary[]>([]);
  const [search, setSearch] = useState("");
  const [category, setCategory] = useState<NeedCategoryCode | "">("");
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  const load = useCallback(async () => {
    setState("loading");
    try {
      setRows(await getPersonNeedsRepository().listNeedSummaries({
        category,
        status: "active",
        text: search,
        limit: 100,
      }));
      setState("ready");
    } catch {
      setState("error");
    }
  }, [category, search]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 250);
    return () => window.clearTimeout(timer);
  }, [load]);

  return <section className="panel needs-admin-summary">
    <div className="panel-heading"><h2>{t.administration}</h2></div>
    <div className="filters-row">
      <label>{t.search}<input value={search} onChange={(event) => setSearch(event.target.value)} /></label>
      <label>{t.category}<select value={category} onChange={(event) => setCategory(event.target.value as NeedCategoryCode | "")}>
        <option value="">{t.allCategories}</option>
        {needCategoryCodes.map((code) => <option key={code} value={code}>{t[categoryMessageKeys[code]]}</option>)}
      </select></label>
    </div>
    {state === "loading" && <p>{t.loading}</p>}
    {state === "error" && <p>{t.loadError} <button onClick={() => void load()}>{t.retry}</button></p>}
    {state === "ready" && rows.length === 0 && <p>{t.empty}</p>}
    {state === "ready" && rows.length > 0 && <div className="table-wrap"><table><thead><tr>
      <th>{t.person}</th><th>{t.shortTitle}</th><th>{t.category}</th><th>{t.taranaka}</th><th>{t.updated}</th>
    </tr></thead><tbody>{rows.map((need) => <tr key={need.id}>
      <td>{need.personName}</td>
      <td>{need.title}</td>
      <td>{t[categoryMessageKeys[need.category]]}</td>
      <td>{need.taranakaName || "—"}</td>
      <td>{new Date(need.updatedAt).toLocaleDateString(language === "fr" ? "fr-FR" : "mg-MG")}</td>
    </tr>)}</tbody></table></div>}
  </section>;
}
