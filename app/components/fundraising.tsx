"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import type { Language } from "../i18n";
import { fundraisingMessages } from "../i18n-fundraising";
import { DateInput } from "./date-input";
import { formatIsoDateToDisplay, parseDisplayDateToIso } from "../../src/lib/date-input";
import {
  communityContributionDisplay,
  createFundraisingProject,
  demoConfirmedContributions,
  demoFundraisingProjects,
  formatAriary,
  managementContributionDisplay,
  projectMetrics,
  updateFundraisingProject,
  type FundraisingProject,
  type FundraisingProjectStatus,
  type PaymentMethodCode,
} from "../../src/lib/fundraising";

const PROJECT_STORAGE_KEY = "pitik-fundraising-projects-demo-v1";

function useProjectPrototype() {
  const [projects, setProjects] = useState<FundraisingProject[]>(demoFundraisingProjects);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      const saved = window.localStorage.getItem(PROJECT_STORAGE_KEY);
      if (!saved) return;
      try {
        const parsed = JSON.parse(saved) as FundraisingProject[];
        if (Array.isArray(parsed)) setProjects(parsed);
      } catch {
        setProjects(demoFundraisingProjects);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);
  const save = (next: FundraisingProject[]) => {
    setProjects(next);
    window.localStorage.setItem(PROJECT_STORAGE_KEY, JSON.stringify(next));
  };
  return [projects, save] as const;
}

function projectText(project: FundraisingProject, language: Language) {
  return {
    title: language === "mg" ? project.titleMg : project.titleFr,
    description: language === "mg" ? project.descriptionMg : project.descriptionFr,
  };
}

function statusLabel(status: FundraisingProjectStatus, t: Record<string, string>) {
  return {
    draft: t.statusDraft,
    active: t.statusActive,
    funded: t.statusFunded,
    closed: t.statusClosed,
    archived: t.statusArchived,
  }[status];
}

function statusTone(status: FundraisingProjectStatus) {
  if (status === "active" || status === "funded") return "green";
  if (status === "draft") return "orange";
  if (status === "closed") return "blue";
  return "gray";
}

function ProjectCard({ project, language }: { project: FundraisingProject; language: Language }) {
  const router = useRouter();
  const t = fundraisingMessages[language];
  const text = projectText(project, language);
  const metrics = projectMetrics(project, demoConfirmedContributions);
  return (
    <article className="fundraising-card">
      <div className="fundraising-card-head">
        <div><span className="eyebrow">{project.code}</span><h2>{text.title}</h2></div>
        <span className={`badge ${statusTone(project.status)}`}>{statusLabel(project.status, t)}</span>
      </div>
      <p>{text.description}</p>
      <div className="fundraising-amounts">
        {project.targetAmount !== null
          ? <div><small>{t.targetAmount}</small><strong>{formatAriary(project.targetAmount)}</strong></div>
          : <div><small>{t.targetAmount}</small><strong className="no-target">{t.noFinancialTarget}</strong></div>}
        <div><small>{t.confirmedReceived}</small><strong>{formatAriary(metrics.confirmedTotal)}</strong></div>
        {metrics.remainingAmount !== null && <div><small>{t.remainingAmount}</small><strong>{formatAriary(metrics.remainingAmount)}</strong></div>}
      </div>
      {metrics.progressPercent !== null && (
        <div className="fundraising-progress">
          <div><span>{t.progress}</span><strong>{Math.round(metrics.progressPercent)} %</strong></div>
          <span><i style={{ width: `${Math.min(metrics.progressPercent, 100)}%` }} /></span>
        </div>
      )}
      <div className="fundraising-card-foot">
        <small>{formatIsoDateToDisplay(project.startsOn) || "\u2014"} {" Â· "} {formatIsoDateToDisplay(project.endsOn) || t.noEndDate}</small>
        <button className="primary" onClick={() => router.push(`/projets/${project.id}`)}>{t.projectDetail}</button>
      </div>
    </article>
  );
}

export function FundraisingProjectsScreen({
  language,
  canManage = false,
}: {
  language: Language;
  canManage?: boolean;
}) {
  const router = useRouter();
  const t = fundraisingMessages[language];
  const [projects] = useProjectPrototype();
  const visible = [...projects]
    .filter((project) => project.status === "active" || project.status === "funded")
    .sort((a, b) => a.displayOrder - b.displayOrder);
  return (
    <>
      <section className="page-heading">
        <div><span className="eyebrow">{t.projectsEyebrow.toUpperCase()}</span><h1>{t.projects}</h1><p>{t.projectsHelp}</p></div>
        {canManage && <button className="primary" onClick={() => router.push("/admin/projets")}>{t.manageProjects}</button>}
      </section>
      <div className="demo-banner">{t.demoProjectNotice}</div>
      <section className="fundraising-grid">
        {visible.map((project) => <ProjectCard key={project.id} project={project} language={language} />)}
      </section>
    </>
  );
}

export function FundraisingProjectDetailScreen({ language, id }: { language: Language; id?: string }) {
  const router = useRouter();
  const t = fundraisingMessages[language];
  const [projects] = useProjectPrototype();
  const project = projects.find((item) => item.id === id) ?? projects[0];
  if (!project) return <section className="panel empty">{t.noProject}</section>;
  const text = projectText(project, language);
  const metrics = projectMetrics(project, demoConfirmedContributions);
  const confirmed = demoConfirmedContributions
    .filter((contribution) => contribution.projectId === project.id && contribution.status !== "cancelled")
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
  return (
    <>
      <section className="page-heading">
        <div><span className="eyebrow">{t.projectDetail.toUpperCase()}</span><h1>{text.title}</h1><p>{text.description}</p></div>
        <button onClick={() => router.push("/projets")}>{t.backToProjects}</button>
      </section>
      <div className="demo-banner">{t.demoProjectNotice}</div>
      <section className="fundraising-detail-hero panel">
        <div><span className={`badge ${statusTone(project.status)}`}>{statusLabel(project.status, t)}</span><strong>{project.code}</strong></div>
        <div className="fundraising-detail-stats">
          <article><small>{t.targetAmount}</small><strong>{project.targetAmount ? formatAriary(project.targetAmount) : t.noFinancialTarget}</strong></article>
          <article><small>{t.confirmedReceived}</small><strong>{formatAriary(metrics.confirmedTotal)}</strong></article>
          <article><small>{t.contributionCount}</small><strong>{metrics.contributionCount}</strong></article>
          <article><small>{t.donorCount}</small><strong>{metrics.distinctDonors}</strong></article>
        </div>
        {metrics.progressPercent !== null && <div className="fundraising-progress large"><div><span>{t.progress}</span><strong>{Math.round(metrics.progressPercent)} %</strong></div><span><i style={{ width: `${Math.min(metrics.progressPercent, 100)}%` }} /></span></div>}
        <div className="contribution-cta">
          <div><strong>{t.contributionFuture}</strong><small>{t.noPaymentHere}</small></div>
          <button disabled title={t.nextPatch}>{t.contributionFuture}</button>
        </div>
      </section>
      <section className="panel">
        <div className="panel-heading"><div><h2>{t.communityContributions}</h2><small>{t.communityPrivacyHelp}</small></div></div>
        <div className="community-contribution-list">
          {confirmed.map((contribution) => {
            const display = communityContributionDisplay(contribution, { anonymous: t.anonymousDonor, hiddenAmount: t.hiddenAmount });
            return <article key={contribution.id}><span className="mini-avatar">{display.donor.slice(0, 1)}</span><div><strong>{display.donor}</strong><small>{new Date(contribution.receivedAt).toLocaleDateString(language === "mg" ? "mg-MG" : "fr-FR")}</small></div><b>{display.amount}</b></article>;
          })}
        </div>
      </section>
    </>
  );
}

type ProjectForm = {
  id: string;
  code: string;
  titleMg: string;
  titleFr: string;
  descriptionMg: string;
  descriptionFr: string;
  targetAmount: string;
  startsOn: string;
  endsOn: string;
  status: FundraisingProjectStatus;
  displayOrder: string;
  allowGeneralContributions: boolean;
};

const emptyProjectForm: ProjectForm = {
  id: "",
  code: "",
  titleMg: "",
  titleFr: "",
  descriptionMg: "",
  descriptionFr: "",
  targetAmount: "",
  startsOn: "",
  endsOn: "",
  status: "draft",
  displayOrder: "50",
  allowGeneralContributions: false,
};

function paymentLabel(method: PaymentMethodCode, t: Record<string, string>) {
  return {
    mobile_money: t.paymentMobileMoney,
    bank_transfer: t.paymentBank,
    cash: t.paymentCash,
    other: t.paymentOther,
  }[method];
}

export function FundraisingProjectAdminScreen({ language }: { language: Language }) {
  const router = useRouter();
  const t = fundraisingMessages[language];
  const [projects, saveProjects] = useProjectPrototype();
  const [form, setForm] = useState<ProjectForm>(emptyProjectForm);
  const [notice, setNotice] = useState("");
  const selectedContributions = useMemo(
    () => demoConfirmedContributions.filter((contribution) => contribution.projectId === form.id),
    [form.id],
  );

  const edit = (project: FundraisingProject) => {
    setForm({
      id: project.id,
      code: project.code,
      titleMg: project.titleMg,
      titleFr: project.titleFr,
      descriptionMg: project.descriptionMg,
      descriptionFr: project.descriptionFr,
      targetAmount: project.targetAmount === null ? "" : String(project.targetAmount),
      startsOn: formatIsoDateToDisplay(project.startsOn),
      endsOn: formatIsoDateToDisplay(project.endsOn),
      status: project.status,
      displayOrder: String(project.displayOrder),
      allowGeneralContributions: project.allowGeneralContributions,
    });
    setNotice("");
  };

  const submit = () => {
    try {
      const startsOn = form.startsOn ? parseDisplayDateToIso(form.startsOn) ?? "" : "";
      const endsOn = form.endsOn ? parseDisplayDateToIso(form.endsOn) ?? "" : "";
      if ((form.startsOn && !startsOn) || (form.endsOn && !endsOn)) throw new Error("invalid_date");
      const value = {
        code: form.code,
        titleMg: form.titleMg,
        titleFr: form.titleFr,
        descriptionMg: form.descriptionMg,
        descriptionFr: form.descriptionFr,
        targetAmount: form.targetAmount ? Number(form.targetAmount) : null,
        startsOn,
        endsOn,
        status: form.status,
        displayOrder: Number(form.displayOrder || 0),
        allowGeneralContributions: form.allowGeneralContributions,
      };
      if (form.id) {
        saveProjects(updateFundraisingProject(projects, form.id, value));
        setNotice(t.projectSaved);
      } else {
        saveProjects(createFundraisingProject(projects, value));
        setNotice(t.projectCreated);
      }
      setForm(emptyProjectForm);
    } catch {
      setNotice(t.projectRequired);
    }
  };

  const changeStatus = (project: FundraisingProject, status: FundraisingProjectStatus) => {
    saveProjects(updateFundraisingProject(projects, project.id, { status }));
    if (form.id === project.id) setForm((current) => ({ ...current, status }));
    setNotice(t.projectSaved);
  };

  return (
    <>
      <section className="page-heading">
        <div><span className="eyebrow">{t.projectsEyebrow.toUpperCase()}</span><h1>{t.projectManagement}</h1><p>{t.cannotDeleteProject}</p></div>
        <button onClick={() => router.push("/projets")}>{t.backToProjects}</button>
      </section>
      <div className="demo-banner">{t.demoProjectNotice}</div>
      {notice && <div className="success-toast">{notice}</div>}
      <div className="project-admin-layout">
        <section className="panel project-admin-form">
          <div className="panel-heading"><h2>{form.id ? t.editProject : t.createProject}</h2></div>
          <div className="project-form-grid">
            <label>{t.projectCode}<input value={form.code} onChange={(event) => setForm({ ...form, code: event.target.value })} /></label>
            <label>{t.projectStatus}<select value={form.status} onChange={(event) => setForm({ ...form, status: event.target.value as FundraisingProjectStatus })}><option value="draft">{t.statusDraft}</option><option value="active">{t.statusActive}</option><option value="funded">{t.statusFunded}</option><option value="closed">{t.statusClosed}</option><option value="archived">{t.statusArchived}</option></select></label>
            <label>{t.titleMg}<input value={form.titleMg} onChange={(event) => setForm({ ...form, titleMg: event.target.value })} /></label>
            <label>{t.titleFr}<input value={form.titleFr} onChange={(event) => setForm({ ...form, titleFr: event.target.value })} /></label>
            <label>{t.descriptionMg}<textarea value={form.descriptionMg} onChange={(event) => setForm({ ...form, descriptionMg: event.target.value })} /></label>
            <label>{t.descriptionFr}<textarea value={form.descriptionFr} onChange={(event) => setForm({ ...form, descriptionFr: event.target.value })} /></label>
            <label>{t.targetAmount}<input type="number" min="1" step="1" value={form.targetAmount} onChange={(event) => setForm({ ...form, targetAmount: event.target.value })} /></label>
            <label>{t.displayOrder}<input type="number" step="1" value={form.displayOrder} onChange={(event) => setForm({ ...form, displayOrder: event.target.value })} /></label>
            <label>{t.startsOn}<DateInput value={form.startsOn} onValueChange={(startsOn) => setForm({ ...form, startsOn })} /></label>
            <label>{t.endsOn}<DateInput value={form.endsOn} onValueChange={(endsOn) => setForm({ ...form, endsOn })} /></label>
            <label className="check-field span-2"><input type="checkbox" checked={form.allowGeneralContributions} onChange={(event) => setForm({ ...form, allowGeneralContributions: event.target.checked })} /><span>{t.allowGeneralContributions}</span></label>
          </div>
          <div className="form-actions"><button onClick={() => setForm(emptyProjectForm)}>{t.createProject}</button><button className="primary" onClick={submit}>{form.id ? t.updateProject : t.createProject}</button></div>
        </section>
        <section className="panel">
          <div className="panel-heading"><h2>{t.projectList}</h2></div>
          <div className="project-admin-list">
            {[...projects].sort((a, b) => a.displayOrder - b.displayOrder).map((project) => {
              const text = projectText(project, language);
              const metrics = projectMetrics(project, demoConfirmedContributions);
              return <article key={project.id} className={form.id === project.id ? "selected" : ""}><div><strong>{text.title}</strong><small>{project.code} · {formatAriary(metrics.confirmedTotal)}</small></div><span className={`badge ${statusTone(project.status)}`}>{statusLabel(project.status, t)}</span><div className="project-row-actions"><button onClick={() => edit(project)}>{t.editProject}</button><button onClick={() => changeStatus(project, "active")}>{t.activateProject}</button><button onClick={() => changeStatus(project, "closed")}>{t.closeProject}</button><button onClick={() => changeStatus(project, "archived")}>{t.archiveProject}</button></div></article>;
            })}
          </div>
        </section>
      </div>
      {form.id && <section className="panel">
        <div className="panel-heading"><div><h2>{t.internalContributionRegister}</h2><small>{t.internalViewNotice}</small></div></div>
        <div className="table-scroll"><table className="fundraising-internal-table"><thead><tr><th>{t.donor}</th><th>{t.amount}</th><th>{t.paymentMethod}</th><th>{t.paymentReference}</th><th>{t.internalReference}</th><th>{t.receiptNumber}</th></tr></thead><tbody>{selectedContributions.map((contribution) => {
          const display = managementContributionDisplay(contribution);
          return <tr key={contribution.id}><td>{display.donor}</td><td>{display.amount}</td><td>{paymentLabel(contribution.paymentMethod, t)}</td><td>{display.paymentReference || "—"}</td><td>{display.internalReference}</td><td>{display.receiptNumber || "—"}</td></tr>;
        })}</tbody></table></div>
      </section>}
      <section className="privacy-model panel">
        <div className="panel-heading"><h2>{t.communityPrivacyHelp}</h2></div>
        <div><p><strong>{t.donorNameVisibilityQuestion}</strong><span>{t.privacyDefault}</span></p><p><strong>{t.amountVisibilityQuestion}</strong><span>{t.privacyDefault}</span></p></div>
      </section>
    </>
  );
}
