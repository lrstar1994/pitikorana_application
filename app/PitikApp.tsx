"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Image from "next/image";
import { useRouter } from "next/navigation";
import type { LegacyPersonFixture as Person, ReferenceNode } from "../src/lib/domain-types";
import { messages, situationChoices, type Language } from "./i18n";
import { fundraisingMessages } from "./i18n-fundraising";
import {
  FundraisingProjectAdminScreen,
  FundraisingProjectDetailScreen,
  FundraisingProjectsScreen,
} from "./components/fundraising";
import {
  SupabaseCorrectionRequest,
  SupabasePersonHistory,
  ValidationWorkspace,
} from "./components/validation-workspace";
import {
  CommunityFunctionsAdminScreen,
  TaranakaReferentsBlock,
} from "./components/community-functions";
import {
  NeedsAdminSummary,
  PersonNeedsForm,
  PersonNeedsPanel,
} from "./components/person-needs";
import {
  ProfilePhotoAvatar,
  ProfilePhotoField,
} from "./components/profile-photo";
import { SupportAdminScreen } from "./components/support";
import { AccessManagementPanel } from "./components/access-pages";
import {
  createInitialChangeState,
  decideCorrectionRequest,
  recordDirectChanges,
  submitCorrectionRequest,
  type ChangeManagementState,
  type CorrectionInput,
  type DirectField,
  type SensitiveField,
} from "../src/lib/change-management";
import {
  CorrectionRequestPanel,
  CorrectionValidationPanel,
  DirectEditPanel,
  HistoryPanel,
  changeFieldLabel,
  changeStatusLabel,
} from "./components/change-management";
import {
  EntryModeSelector,
  EntryReview,
  EntrySection,
  GroupedEntrySummary,
  GuidedEntryStepper,
  type EntryMode,
  type EntrySectionStatus,
} from "./components/person-entry";
import {
  ProfileMultiSelect,
} from "./components/profile-multi-select";
import { FamilyLinkEditor } from "./components/family-link-editor";
import { DateInput } from "./components/date-input";
import {
  normalizeGenderValue,
  parseFamilyLinks,
  serializeFamilyLinks,
} from "../src/lib/family-links";
import {
  reconcileShareableSkills,
  splitSelection,
} from "../src/lib/profile-selection";
import {
  activityCategories,
  activityDomainCategories,
  flattenTaxonomy,
  interestCategories,
  skillCategories,
} from "./i18n-profile-taxonomy";
import { updateReferenceCascade } from "../src/lib/person-entry-state";
import {
  createReferenceState,
  flattenReferences,
  referenceParentOptions,
  type NewReferenceInput,
  type ReferenceEditInput,
  type ReferenceHistoryAction,
  type ReferenceState,
} from "../src/lib/reference-management";
import {
  getCensusPersonRepository,
  type CensusPerson,
  type PeopleStats,
  type CensusRecordStatus,
} from "../src/lib/census-person-repository";
import {
  getValidationRepository,
  type AuditLogRecord,
} from "../src/lib/validation-repository";
import {
  censusPersonToEntryValues,
  entryValuesToCensusDraft,
} from "../src/lib/census-person-mapping";
import {
  persistenceVisualState,
  statusAfterReload,
  type RemoteSaveState,
  type SubmissionState,
} from "../src/lib/person-persistence-state";
import {
  contactsAndConsentsToEntryValues,
  entryValuesToPersonConsents,
  entryValuesToPersonContacts,
  getPersonContactRepository,
  type PersonConsent,
  type PersonContact,
} from "../src/lib/person-contact-repository";
import {
  familyBundleToEntryValues,
  getFamilyRepository,
  mergePersistedFamilyValues,
  type DerivedSiblingRecord,
  type FamilyBundle,
  type FamilyReferenceRecord,
  type FamilySearchCandidate,
} from "../src/lib/family-repository";
import {
  getPersonNeedsRepository,
  legacyNeedToDraft,
  parsePersonNeeds,
  serializePersonNeeds,
} from "../src/lib/person-needs-repository";
import {
  getPublicRegistrationRepository,
  type PublicPersonCandidate,
  type PublicPersonCandidateDetails,
  type PublicRegistrationInput,
} from "../src/lib/public-registration-repository";
import {
  getProfilePhotoRepository,
  profilePhotoVisibilityFromForm,
  type ProfilePhoto,
} from "../src/lib/profile-photo-repository";
import { photoMessages } from "./i18n-photo";
import { supportMessages } from "./i18n-support";
import { isSupabaseConfigured } from "../src/lib/supabase";
import { formatIsoDateToDisplay, isValidDisplayDate, parseDisplayDateToIso } from "../src/lib/date-input";
import { useAuthSession } from "./hooks/use-auth-session";
import {
  canAccessArea,
  type ProtectedArea,
  type SystemRoleCode,
} from "../src/lib/authorization";
import { CAGNOTTE_ENABLED } from "../src/lib/feature-flags";
import { defaultRouteForRoles } from "../src/lib/access-control";

type Screen =
  | "login"
  | "dashboard"
  | "search"
  | "new"
  | "person"
  | "incomplete"
  | "reference"
  | "validation"
  | "projects"
  | "projectDetail"
  | "projectAdmin"
  | "supportAdmin"
  | "admin"
  | "export";

const allNavItems: Array<{ screen: Screen; href: string; icon: string; key: string }> = [
  { screen: "dashboard", href: "/fanisana", icon: "▦", key: "dashboard" },
  { screen: "search", href: "/fanisana/hikaroka", icon: "⌕", key: "search" },
  { screen: "incomplete", href: "/fanisana/tsy-feno", icon: "◩", key: "incomplete" },
  { screen: "reference", href: "/razambe-taranaka-sampana", icon: "♧", key: "reference" },
  { screen: "validation", href: "/fanamarinana", icon: "✓", key: "validation" },
  { screen: "projects", href: "/projets", icon: "◇", key: "projects" },
  { screen: "supportAdmin", href: "/admin/aide", icon: "?", key: "supportNav" },
  { screen: "admin", href: "/admin", icon: "⚙", key: "admin" },
  { screen: "export", href: "/export", icon: "⇩", key: "export" },
];

const navItems = allNavItems.filter((item) =>
  CAGNOTTE_ENABLED || item.screen !== "projects");

const bottomNavItems = navItems.filter((item) =>
  ["dashboard", "search", "reference", "admin"].includes(item.screen),
);

function isScreenActive(navScreen: Screen, screen: Screen) {
  if (navScreen === "projects") return screen === "projects" || screen === "projectDetail";
  if (navScreen === "admin") return screen === "admin" || screen === "projectAdmin";
  return navScreen === screen;
}

function protectedAreaForScreen(screen: Screen): ProtectedArea | null {
  if (screen === "dashboard" || screen === "search" || screen === "new" || screen === "incomplete") return "census";
  if (screen === "person") return "person";
  if (screen === "reference") return "reference";
  if (screen === "validation") return "validation";
  if (screen === "admin") return "functional_admin";
  if (screen === "supportAdmin") return "functional_admin";
  if (screen === "projectAdmin") return "project_management";
  if (screen === "export") return "export";
  return null;
}

function roleLabel(role: SystemRoleCode | undefined, t: Record<string, string>) {
  if (!role) return t.visitor;
  return {
    member: t.roleMember,
    census_agent: t.roleCensusAgent,
    genealogy_validator: t.roleGenealogyValidator,
    functional_admin: t.roleFunctionalAdmin,
    technical_admin: t.roleTechnicalAdmin,
    fundraising_manager: CAGNOTTE_ENABLED ? t.roleFundraisingManager : t.roleMember,
    finance_validator: CAGNOTTE_ENABLED ? t.roleFinanceValidator : t.roleMember,
  }[role];
}

const PERSON_DRAFT_KEY = "pitik-person-unsent-draft";
const REFERENCE_STATE_KEY = "pitik-reference-directory-legacy";
const people: Person[] = [];

function useChangeManagementState() {
  const [state, setState] = useState<ChangeManagementState>(() => createInitialChangeState());
  return [state, setState] as const;
}

function useReferenceState() {
  const [state, setState] = useState<ReferenceState>(() => createReferenceState([]));
  const saveState = useCallback((next: ReferenceState) => {
    setState(next);
  }, []);
  return [state, saveState] as const;
}

function Badge({ tone = "blue", children }: { tone?: string; children: React.ReactNode }) {
  return <span className={`badge ${tone}`}>{children}</span>;
}

function personLabel(value: string | boolean, t: Record<string, string>) {
  const labels: Record<string, string> = {
    "Nanaiky": t.consentGranted,
    "Miandry fanekena": t.consentPending,
    "Nodimandry": t.deceased,
    "Feno": t.completeStatus,
    "Tsy feno": t.incompleteStatus,
    "Voamarina": t.verified,
    "Miandry fanamarinana": t.pendingValidation,
    "Mbola hohamarinina": t.pendingReferenceStatus,
    "Misy fifanoherana": t.conflict,
    true: t.possible,
    false: t.no,
  };
  return labels[String(value)] ?? String(value);
}

function Logo({ t, showSubtitle = true }: { t: Record<string, string>; showSubtitle?: boolean }) {
  return (
    <div className="brand">
      <span className="brand-mark">✦</span>
      <span><strong>{t.appName}</strong>{showSubtitle && <small>{t.appSubtitle}</small>}</span>
    </div>
  );
}

export default function PitikApp({ screen, id }: { screen: Screen; id?: string }) {
  const router = useRouter();
  const auth = useAuthSession();
  const [language, setLanguage] = useState<Language>("mg");
  const [mobileMenu, setMobileMenu] = useState(false);
  const isCagnotteScreen = ["projects", "projectDetail", "projectAdmin"].includes(screen);

  useEffect(() => {
    const saved = window.localStorage.getItem("pitik-language");
    if (saved === "fr" || saved === "mg") {
      const timer = window.setTimeout(() => {
        setLanguage(saved);
        document.documentElement.lang = saved;
      }, 0);
      return () => window.clearTimeout(timer);
    }
  }, []);

  const changeLanguage = (next: Language) => {
    setLanguage(next);
    window.localStorage.setItem("pitik-language", next);
    document.documentElement.lang = next;
    void import("../src/lib/auth").then(({ updatePreferredLanguage }) => updatePreferredLanguage(next));
  };

  const protectedArea = protectedAreaForScreen(screen);
  const needsAuthentication = protectedArea !== null;
  const isAuthorized = !protectedArea
    || (auth.status === "authenticated" && canAccessArea(auth.roles, protectedArea));

  useEffect(() => {
    if (!CAGNOTTE_ENABLED && isCagnotteScreen) {
      router.replace("/");
      return;
    }
    if (screen === "login" && auth.status === "pending") {
      router.replace("/attente-validation");
      return;
    }
    if (screen === "login" && auth.status === "authenticated") {
      router.replace(auth.profile?.mustChangePassword
        ? "/changer-mot-de-passe"
        : defaultRouteForRoles(auth.roles));
      return;
    }
    if (needsAuthentication && auth.status === "pending") {
      router.replace("/attente-validation");
      return;
    }
    if (needsAuthentication && auth.status === "authenticated" && auth.profile?.mustChangePassword) {
      router.replace("/changer-mot-de-passe");
      return;
    }
    if (
      needsAuthentication
      && ["anonymous", "inactive", "unauthorized", "unavailable", "error"].includes(auth.status)
    ) {
      router.replace("/connexion");
    }
  }, [auth.profile?.mustChangePassword, auth.roles, auth.status, isCagnotteScreen, needsAuthentication, router, screen]);

  if (!CAGNOTTE_ENABLED && isCagnotteScreen) {
    return null;
  }

  if (screen === "login") {
    return <Login language={language} changeLanguage={changeLanguage} auth={auth} />;
  }

  if (needsAuthentication && auth.status === "loading") {
    return <AuthStatePage language={language} messageKey="authLoading" />;
  }

  if (needsAuthentication && auth.status !== "authenticated") {
    return <AuthStatePage language={language} messageKey={auth.status === "inactive" ? "inactiveAccount" : "signInRequired"} />;
  }

  if (!isAuthorized) {
    return (
      <AuthStatePage
        language={language}
        messageKey="accessDenied"
        detailKey="accessDeniedHelp"
        actionLabel={messages[language].backToAllowedArea}
        onAction={() => router.replace(defaultRouteForRoles(auth.roles))}
      />
    );
  }

  const t: Record<string, string> = {
    ...messages[language],
    ...fundraisingMessages[language],
    ...supportMessages[language],
  };
  const screenTitle =
    screen === "new" ? t.create :
    screen === "person" ? t.personRecord :
    screen === "projectDetail" ? t.projectDetail :
    screen === "projectAdmin" ? t.projectManagement :
    screen === "supportAdmin" ? t.receivedRequests :
    t[navItems.find((item) => item.screen === screen)?.key ?? "dashboard"];
  const agentName = auth.profile?.displayName ?? t.visitor;
  const agentRole = roleLabel(auth.roles[0], t);
  const canManageProjects = CAGNOTTE_ENABLED && auth.roles.includes("fundraising_manager");
  const visibleNavItems = navItems.filter((item) =>
    item.screen !== "supportAdmin" || auth.roles.includes("functional_admin"));
  const handleLogout = async () => {
    await auth.signOut();
    router.replace("/connexion");
  };
  return (
    <div className="app-shell">
      <aside className={mobileMenu ? "sidebar open" : "sidebar"}>
        <Logo t={t} />
        <nav>
          {visibleNavItems.map((item) => (
            <button
              key={item.screen}
              className={isScreenActive(item.screen, screen) ? "nav-item active" : "nav-item"}
              onClick={() => { setMobileMenu(false); router.push(item.href); }}
            >
              <span>{item.icon}</span>{t[item.key]}
            </button>
          ))}
        </nav>
        <div className="agent-card">
          <span className="avatar">RA</span>
          <span><strong>{agentName}</strong><small>{agentRole}</small><small>{t.event}</small></span>
        </div>
        <button className="logout" onClick={() => void handleLogout()}>↪ {t.logout}</button>
      </aside>

      <main className="main">
        <header className="topbar">
          <button className="menu-button" aria-label={t.menu} onClick={() => setMobileMenu(!mobileMenu)}>☰</button>
          <div className="mobile-brand"><Logo t={t} /></div>
          <div className="top-title">
            <strong>{screenTitle}</strong>
            <small>{t.event} · {t.eventDate}</small>
          </div>
          <div className="top-actions">
            <div className="language" aria-label={t.language}>
              <button className={language === "mg" ? "active" : ""} onClick={() => changeLanguage("mg")}>MG</button>
              <span>|</span>
              <button className={language === "fr" ? "active" : ""} onClick={() => changeLanguage("fr")}>FR</button>
            </div>
          </div>
        </header>
        <div className="content">
          {screen === "dashboard" && <Dashboard language={language} agentName={agentName} />}
          {screen === "search" && <SearchScreen language={language} />}
          {screen === "new" && <PersonForm id={id} language={language} />}
          {screen === "person" && <PersonDetail id={id} language={language} />}
          {screen === "incomplete" && <IncompletePeopleScreen language={language} />}
          {screen === "reference" && <ReferenceScreen language={language} />}
          {screen === "validation" && <ValidationScreen language={language} />}
          {CAGNOTTE_ENABLED && screen === "projects" && <FundraisingProjectsScreen language={language} canManage={canManageProjects} />}
          {CAGNOTTE_ENABLED && screen === "projectDetail" && <FundraisingProjectDetailScreen language={language} id={id} />}
          {CAGNOTTE_ENABLED && screen === "projectAdmin" && <FundraisingProjectAdminScreen language={language} />}
          {screen === "admin" && <AdminScreen language={language} />}
          {screen === "supportAdmin" && <SupportAdminScreen language={language} currentProfileId={auth.profile?.id ?? ""} />}
          {screen === "export" && <ExportScreen language={language} />}
        </div>
      </main>
      <nav className="bottom-nav">
        {bottomNavItems.map((item) => (
          <button key={item.screen} className={isScreenActive(item.screen, screen) ? "active" : ""} onClick={() => router.push(item.href)}>
            <span>{item.icon}</span><small>{t[item.key].split(" ")[0]}</small>
          </button>
        ))}
      </nav>
    </div>
  );
}

type AuthHook = ReturnType<typeof useAuthSession>;

function AuthStatePage({
  language,
  messageKey,
  detailKey,
  actionLabel,
  onAction,
}: {
  language: Language;
  messageKey: string;
  detailKey?: string;
  actionLabel?: string;
  onAction?: () => void;
}) {
  const t = messages[language];
  return (
    <main className="auth-state-page">
      <Logo t={t} />
      <section className="login-card">
        <span className="eyebrow orange">{t.appSubtitle}</span>
        <h1>{t[messageKey]}</h1>
        {detailKey && <p>{t[detailKey]}</p>}
        {actionLabel && onAction && <button className="primary wide" onClick={onAction}>{actionLabel}</button>}
      </section>
    </main>
  );
}

function Login({
  language,
  changeLanguage,
  auth,
}: {
  language: Language;
  changeLanguage: (l: Language) => void;
  auth: AuthHook;
}) {
  const router = useRouter();
  const t = messages[language];
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [feedback, setFeedback] = useState("");
  const [showPassword, setShowPassword] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setFeedback("");
    const next = await auth.signIn(email.trim(), password);
    if (next.status === "authenticated") {
      router.replace(next.profile?.mustChangePassword ? "/changer-mot-de-passe" : defaultRouteForRoles(next.roles));
      return;
    }
    if (next.status === "pending") router.replace("/attente-validation");
    else if (next.status === "inactive" || next.status === "unauthorized") setFeedback(t.inactiveAccount);
    else if (next.status === "unavailable") setFeedback(t.authUnavailable);
    else if (next.errorCode === "invalid_identifier") setFeedback(t.invalidLoginIdentifier);
    else if (next.errorCode === "invalid_credentials") setFeedback(t.invalidCredentials);
    else setFeedback(t.signInFailed);
  };

  const statusFeedback =
    auth.status === "inactive"
      ? t.inactiveAccount
      : auth.status === "unavailable"
        ? t.authUnavailable
        : auth.errorCode === "session_read_failed"
          ? t.sessionExpired
        : feedback;
  return (
    <div className="login-page">
      <section className="login-visual" aria-labelledby="login-brand-title">
        <header className="login-institution login-parish-name">
          <Image
            className="login-institution-banner"
            src="/fjkm-falimanjaka-banner.jpg"
            alt={t.appSubtitle + " — " + t.loginChurchName}
            width={1023}
            height={239}
            priority
            unoptimized
          />
        </header>

        <div className="login-brand-hero">
          <div className="login-brand-lockup" id="login-brand-title">
            <Image
              className="login-brand-banner"
              src="/pitikorana-brand-banner.jpg"
              alt={`${t.appName} — ${t.loginSlogan}`}
              width={576}
              height={117}
              priority
              unoptimized
            />
          </div>
          <div className="login-family-stage">
            <div className="login-family-people-frame">
              <Image className="login-family-people" src="/pitikorana-family-portrait.png" alt={t.loginFamilyAlt} width={1024} height={1536} priority unoptimized />
            </div>
            <div className="login-family-phone-frame" aria-hidden="true">
              <Image className="login-family-phone" src="/pitikorana-mobile-preview.png" alt="" width={1024} height={1536} priority unoptimized />
            </div>
          </div>
          <h2 className="login-welcome">
            {t.loginWelcome.split(/(TARANAKA|FALIMANJAKA)/g).map((part, index) =>
              part === "TARANAKA" || part === "FALIMANJAKA"
                ? <strong key={part + "-" + index}>{part}</strong>
                : part,
            )}
          </h2>
        </div>

        <div className="login-community-content">
          <div className="login-feature-list" aria-label={t.appName}>
            <span><i aria-hidden="true">♧</i>{t.loginFeatureGenealogy}</span>
            <span><i aria-hidden="true">●</i>{t.loginFeatureNews}</span>
            <span><i aria-hidden="true">◆</i>{t.loginFeatureSkills}</span>
            <span><i aria-hidden="true">▦</i>{t.loginFeatureProjects}</span>
            <span><i aria-hidden="true">♙</i>{t.loginFeatureParticipation}</span>
          </div>
          <div className="login-verses">
            <blockquote><p>{t.loginVerseOne}</p><cite>{t.loginVerseOneRef}</cite></blockquote>
            <blockquote><p>{t.loginVerseTwo}</p><cite>{t.loginVerseTwoRef}</cite></blockquote>
          </div>
        </div>

        <div className="login-assurances">
          <div className="login-privacy"><span aria-hidden="true">♢</span><strong>{t.loginPrivacy}</strong></div>
          <div className="login-community-growth"><span aria-hidden="true">♧</span><strong>{t.loginCommunityGrowth}</strong></div>
        </div>
        <small className="login-church-footer">{t.churchOrg}</small>
      </section>
      <section className="login-panel">
        <div className="language standalone">
          <button type="button" className={language === "mg" ? "active" : ""} onClick={() => changeLanguage("mg")}>MG</button><span>|</span>
          <button type="button" className={language === "fr" ? "active" : ""} onClick={() => changeLanguage("fr")}>FR</button>
        </div>
        <form className="login-card" onSubmit={(event) => void submit(event)}>
          <Logo t={t} showSubtitle={false} />
          <h2>{t.login}</h2>
          <label>{t.loginIdentifier}<input type="text" inputMode="email" autoComplete="username" value={email} onChange={(event) => setEmail(event.target.value)} required /></label>
          <label>{t.password}<span className="login-password-field"><input type={showPassword ? "text" : "password"} autoComplete="current-password" value={password} onChange={(event) => setPassword(event.target.value)} required /><button type="button" aria-label={showPassword ? t.loginHidePassword : t.loginShowPassword} aria-pressed={showPassword} onClick={() => setShowPassword((visible) => !visible)}>{showPassword ? "◉" : "◎"}</button></span></label>
          {statusFeedback && <div className="login-feedback" role="status">{statusFeedback}</div>}
          <button className="primary wide" type="submit" disabled={auth.status === "loading" || auth.status === "unavailable"}>
            {auth.status === "loading" ? t.authLoading : t.enterCollection} →
          </button>
          <a className="forgot-password" href="/mot-de-passe-oublie">{t.forgotPassword}</a>
          <a className="support-login-link" href="/aide">? {supportMessages[language].needHelp} · {supportMessages[language].contactUs}</a>
          <div className="login-note">{t.loginAuthManaged}</div>
          <div className="login-visitor">
            <p>{t.loginVisitorPrompt}</p>
            <a className="login-discover-button" href="/decouvrir">{t.loginVisitorDiscover}</a>
          </div>
        </form>
      </section>
    </div>
  );
}

function Dashboard({ language, agentName }: { language: Language; agentName: string }) {
  const router = useRouter();
  const t = messages[language];
  return (
    <>
      <section className="hero-row">
        <div><span className="eyebrow">{t.event.toUpperCase()} · {t.eventDate.toUpperCase()}</span><h1>{t.dashboard}</h1><p>{t.appSubtitle} · {t.agent} : {agentName}</p></div>
        <span className="date-chip">◫ {t.eventDate}</span>
      </section>
      <PeopleDashboardData language={language} />
      <section className="panel quick-panel">
        <div className="panel-heading"><div><span className="eyebrow">{t.quickActions.toUpperCase()}</span><h2>{t.priorityActions}</h2></div></div>
        <div className="quick-actions">
          <button className="primary" onClick={() => router.push("/fanisana/hikaroka")}>⌕ {t.search}</button>
          <button onClick={() => router.push("/fanisana/hikaroka")}>＋ {t.create}</button>
          <button onClick={() => router.push("/fanisana")}>☷ {t.records}</button>
          <button onClick={() => router.push("/fanisana/tsy-feno")}>✎ {t.resumeIncomplete}</button>
          <button onClick={() => router.push("/razambe-taranaka-sampana")}>♧ {t.reference}</button>
          <button onClick={() => router.push("/export")}>⇩ {t.export}</button>
        </div>
      </section>
      <div className="dashboard-foot">
        <div className="info-card"><strong>⛨ {t.remember}</strong><p>{t.rememberText}</p></div>
        <div className="info-card"><strong>◉ {t.dataStatus}</strong><p>{t.dataStatusText}</p></div>
      </div>
    </>
  );
}

function Records({ title, data, language, compact = false }: { title: string; data: Person[]; language: Language; compact?: boolean }) {
  const router = useRouter();
  const t = messages[language];
  return (
    <section className="panel">
      <div className="panel-heading"><div><span className="eyebrow">{t.allRecords.toUpperCase()}</span><h2>{title}</h2></div><Badge tone="blue">{data.length} {t.recordCount}</Badge></div>
      <div className="table-scroll">
        <table>
          <thead><tr><th>{t.name}</th><th>{t.taranakaSampana}</th><th>{t.agent} · {t.time}</th><th>{t.consent}</th><th>{t.completion}</th><th>{t.validation}</th><th>{t.duplicate}</th><th /></tr></thead>
          <tbody>{data.map((person) => (
            <tr key={person.id}>
              <td><div className="person-cell"><span className="mini-avatar">{person.name.slice(0, 1)}</span><strong>{person.name}</strong></div></td>
              <td><span>{person.taranaka}</span><small>{person.sampana}</small></td>
              <td><span>{person.agent}</span><small>{person.time}</small></td>
              <td><Badge tone={person.consent === "Nanaiky" ? "green" : person.consent === "Nodimandry" ? "gray" : "orange"}>{personLabel(person.consent, t)}</Badge></td>
              <td><Badge tone={person.completion === "Feno" ? "blue" : "orange"}>{personLabel(person.completion, t)}</Badge></td>
              <td><Badge tone={person.validation === "Voamarina" ? "green" : person.validation === "Misy fifanoherana" ? "red" : "orange"}>{personLabel(person.validation, t)}</Badge></td>
              <td><Badge tone={person.duplicate ? "red" : "green"}>{personLabel(person.duplicate, t)}</Badge></td>
              <td><button className="icon-button" aria-label={t.open} onClick={() => router.push(`/fanisana/olona/${person.id}`)}>→</button></td>
            </tr>
          ))}</tbody>
        </table>
      </div>
      {!compact && data.length === 0 && <div className="empty">{t.searchResults}: 0</div>}
    </section>
  );
}

void Records;

function CensusPersonTable({ records, language, title }: {
  records: CensusPerson[];
  language: Language;
  title: string;
}) {
  const router = useRouter();
  const t = messages[language];
  return <section className="panel persistent-records">
    <div className="panel-heading">
      <div><span className="eyebrow">{t.realData}</span><h2>{title}</h2></div>
      <Badge tone="blue">{records.length} {t.recordCount}</Badge>
    </div>
    {records.length === 0 ? <div className="reference-state">{t.noResults}</div> : <div className="table-scroll">
      <table>
        <thead><tr><th>{t.name}</th><th>{t.taranakaSampana}</th><th>{t.status}</th><th>{t.lastModified}</th><th /></tr></thead>
        <tbody>{records.map((person) => <tr key={person.id}>
          <td><div className="person-cell"><span className="mini-avatar">{person.familyName.slice(0, 1)}</span><strong>{person.familyName} {person.givenName}</strong></div></td>
          <td><span>{person.razambeName || "\u2014"}</span><small>{[person.taranakaName, person.sampanaName].filter(Boolean).join(" · ") || "—"}</small></td>
          <td><Badge tone={person.status === "submitted" ? "orange" : person.status === "validated" ? "green" : "blue"}>{censusStatusLabel(person.status, t)}</Badge></td>
          <td>{new Date(person.updatedAt).toLocaleString(language === "fr" ? "fr-FR" : "mg-MG")}</td>
          <td><button className="icon-button" aria-label={t.open} onClick={() => router.push(`/fanisana/olona/${person.id}`)}>→</button></td>
        </tr>)}</tbody>
      </table>
    </div>}
  </section>;
}

function PeopleDashboardData({ language }: { language: Language }) {
  const t = messages[language];
  const [records, setRecords] = useState<CensusPerson[]>([]);
  const [stats, setStats] = useState<PeopleStats | null>(null);
  const [state, setState] = useState<"loading" | "ready" | "error" | "unavailable">(
    isSupabaseConfigured ? "loading" : "unavailable",
  );

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setState("unavailable");
      return;
    }
    setState("loading");
    try {
      const repository = getCensusPersonRepository();
      const [recent, totals] = await Promise.all([
        repository.getRecentPersons(8),
        repository.getPeopleStats(),
      ]);
      setRecords(recent);
      setStats(totals);
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  if (state === "unavailable") return <section className="panel reference-state">! {t.databaseUnavailable}</section>;
  if (state === "loading") return <section className="panel reference-state"><span className="spinner" />{t.databaseLoading}</section>;
  if (state === "error" || !stats) return <section className="panel reference-state">! {t.databaseSaveFailed} <button onClick={() => void load()}>{t.retrySave}</button></section>;
  const cards = [
    { value: stats.total, label: t.peopleTotal, tone: "green" },
    { value: stats.draft, label: t.drafts, tone: "orange" },
    { value: stats.submitted, label: t.submittedRecords, tone: "blue" },
    { value: stats.validated, label: t.validatedRecords, tone: "purple" },
  ];
  return <>
    <section className="stat-grid">
      {cards.map((card) => <article className={`stat-card ${card.tone}`} key={card.label}><span className="stat-icon">●</span><div><strong>{card.value}</strong><small>{card.label}</small></div></article>)}
    </section>
    <CensusPersonTable records={records} language={language} title={t.latest} />
  </>;
}

function IncompletePeopleScreen({ language }: { language: Language }) {
  const t = messages[language];
  const [records, setRecords] = useState<CensusPerson[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error" | "unavailable">(
    isSupabaseConfigured ? "loading" : "unavailable",
  );
  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setState("unavailable");
      return;
    }
    setState("loading");
    try {
      setRecords(await getCensusPersonRepository().listIncompletePersons());
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  if (state === "unavailable") return <section className="panel reference-state">! {t.databaseUnavailable}</section>;
  if (state === "loading") return <section className="panel reference-state"><span className="spinner" />{t.databaseLoading}</section>;
  if (state === "error") return <section className="panel reference-state">! {t.databaseSaveFailed} <button onClick={() => void load()}>{t.retrySave}</button></section>;
  return <CensusPersonTable records={records} language={language} title={t.incomplete} />;
}

function censusStatusLabel(status: CensusRecordStatus, t: Record<string, string>): string {
  return status === "draft" ? t.draftSaved : status === "submitted" ? t.recordSubmittedShort : t.recordValidatedShort;
}

function SearchScreen({ language }: { language: Language }) {
  const router = useRouter();
  const t = messages[language];
  const [searched, setSearched] = useState(false);
  const [personQuery, setPersonQuery] = useState("");
  const [birthYearQuery, setBirthYearQuery] = useState("");
  const [referenceOptions, setReferenceOptions] = useState<FamilyReferenceRecord[]>([]);
  const [razambeQuery, setRazambeQuery] = useState("");
  const [taranakaQuery, setTaranakaQuery] = useState("");
  const [sampanaQuery, setSampanaQuery] = useState("");
  const [advanced, setAdvanced] = useState(false);
  const [results, setResults] = useState<CensusPerson[]>([]);
  const [state, setState] = useState<"idle" | "loading" | "ready" | "error" | "unavailable">(
    isSupabaseConfigured ? "idle" : "unavailable",
  );
  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    void getFamilyRepository().listReferenceNodes()
      .then((nodes) => { if (!cancelled) setReferenceOptions(nodes); })
      .catch(() => { if (!cancelled) setReferenceOptions([]); });
    return () => { cancelled = true; };
  }, []);
  const razambeOptions = referenceOptions.filter((node) => node.type === "Razambe");
  const taranakaOptions = referenceOptions.filter((node) => node.type === "Taranaka" && (!razambeQuery || node.parentId === razambeQuery));
  const sampanaOptions = referenceOptions.filter((node) => node.type === "Sampana" && (!taranakaQuery || node.parentId === taranakaQuery));
  const search = async () => {
    setSearched(true);
    if (!isSupabaseConfigured) {
      setState("unavailable");
      return;
    }
    setState("loading");
    try {
      const birthYear = /^\d{4}$/.test(birthYearQuery.trim()) ? Number(birthYearQuery) : null;
      setResults(await getCensusPersonRepository().searchPersons({
        query: personQuery,
        birthYear,
        razambeId: razambeQuery || null,
        taranakaId: taranakaQuery || null,
        sampanaId: sampanaQuery || null,
      }));
      setState("ready");
    } catch {
      setResults([]);
      setState("error");
    }
  };
  const reset = () => {
    setPersonQuery("");
    setBirthYearQuery("");
    setRazambeQuery("");
    setTaranakaQuery("");
    setSampanaQuery("");
    setResults([]);
    setSearched(false);
    setState(isSupabaseConfigured ? "idle" : "unavailable");
  };
  const launchCreate = () => {
    window.sessionStorage.setItem("pitik-search-completed", "true");
    router.push("/fanisana/vaovao");
  };
  return (
    <>
      <section className="page-heading"><div><span className="eyebrow">{t.mandatoryStep.toUpperCase()}</span><h1>{t.search}</h1><p>{t.searchHelp}</p></div></section>
      <section className="panel search-panel">
        <div className="search-grid">
          <label className="span-2">{t.personSearchTerms}<input value={personQuery} onChange={(event) => setPersonQuery(event.target.value)} placeholder={t.personSearchPlaceholder} /></label>
        </div>
        <button className="link-button" onClick={() => setAdvanced(!advanced)}>{advanced ? "−" : "+"} {t.advancedCriteria}</button>
        {advanced && <div className="search-grid advanced">
          <label>{t.birthYear}<input value={birthYearQuery} onChange={(event) => setBirthYearQuery(event.target.value)} inputMode="numeric" maxLength={4} placeholder="1985" /></label>
          <label>{t.razambe}<select value={razambeQuery} onChange={(event) => { setRazambeQuery(event.target.value); setTaranakaQuery(""); setSampanaQuery(""); }}><option value="">{t.choose}</option>{razambeOptions.map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}</select></label>
          <label>{t.taranaka}<select value={taranakaQuery} disabled={!razambeQuery} onChange={(event) => { setTaranakaQuery(event.target.value); setSampanaQuery(""); }}><option value="">{t.choose}</option>{taranakaOptions.map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}</select></label>
          <label>{t.sampana}<select value={sampanaQuery} disabled={!taranakaQuery} onChange={(event) => setSampanaQuery(event.target.value)}><option value="">{t.choose}</option>{sampanaOptions.map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}</select></label>
        </div>}
        <div className="form-actions"><button onClick={reset}>{t.reset}</button><button className="primary" disabled={state === "loading"} onClick={() => void search()}>⌕ {state === "loading" ? t.databaseLoading : t.searchButton}</button></div>
      </section>
      {searched && (
        <>
          {state === "unavailable" && <section className="panel reference-state">! {t.databaseUnavailable}</section>}
          {state === "error" && <section className="panel reference-state">! {t.databaseSaveFailed} <button onClick={() => void search()}>{t.retrySave}</button></section>}
          {state === "ready" && <CensusPersonTable title={`${t.searchResults} — ${results.length} ${t.peopleFound}`} records={results} language={language} />}
          {state === "ready" && <div className="create-gate"><div><strong>{t.notFound}</strong><small>{t.searchCompleted}</small></div><button className="orange-button" onClick={launchCreate}>＋ {t.createNewRecord}</button></div>}
        </>
      )}
    </>
  );
}

export type EntryValues = Record<string, string>;
type FamilyLinkSaveState = "idle" | "pending" | "saved" | "error";

const FAMILY_LINK_FIELDS = new Set([
  "father",
  "mother",
  "spouse",
  "childrenForAttachment",
  "siblingsForAttachment",
]);

const ENTRY_MODE_KEY = "pitik-entry-mode";
const DEFAULT_GROUPED_SECTIONS: Record<string, boolean> = {
  groupedIdentity: true,
  groupedFamily: true,
  groupedProfile: true,
  groupedPhoto: false,
  groupedCheck: false,
  moreFamily: false,
};

function migrateEntryValues(values: EntryValues = {}): EntryValues {
  const migrated = {
    ...values,
    sex: normalizeGenderValue(values.sex),
    father: values.father ?? values["genealogy-0"] ?? "",
    mother: values.mother ?? values["genealogy-1"] ?? "",
    razambeIdentificationStatus: values.razambeIdentificationStatus ?? (values.ancestryIdentificationStatus === "known" || values.razambe ? "known" : values.ancestryIdentificationStatus === "to_identify" ? "to_identify" : ""),
    taranakaIdentificationStatus: values.taranakaIdentificationStatus ?? (values.ancestryIdentificationStatus === "known" || values.taranaka ? "known" : values.ancestryIdentificationStatus === "to_identify" ? "to_identify" : ""),
    proposedRazambeName: values.proposedRazambeName ?? "",
    proposedTaranakaName: values.proposedTaranakaName ?? "",
    paternalGrandfather: values.paternalGrandfather ?? values["genealogy-2"] ?? "",
    paternalGrandmother: values.paternalGrandmother ?? values["genealogy-3"] ?? "",
    maternalGrandfather: values.maternalGrandfather ?? values["genealogy-4"] ?? "",
    maternalGrandmother: values.maternalGrandmother ?? values["genealogy-5"] ?? "",
    spouse: values.spouse ?? values["genealogy-6"] ?? "",
    childrenForAttachment: values.childrenForAttachment ?? values["genealogy-7"] ?? "",
    siblingsForAttachment: values.siblingsForAttachment ?? values["genealogy-8"] ?? "",
    preferredContact: values.preferredContact ?? values["step-2-0"] ?? "",
    phoneVisibility: values.phoneVisibility ?? values["step-2-1"] ?? "",
    whatsappVisibility: values.whatsappVisibility ?? values["step-2-2"] ?? "",
    emailVisibility: values.emailVisibility ?? values["step-2-3"] ?? "",
    facebookVisibility: values.facebookVisibility ?? "",
    facebookName: values.facebookName ?? "",
    facebookUrl: values.facebookUrl ?? "",
    locationVisibility: values.locationVisibility ?? values["step-2-4"] ?? "",
    notifications: values.notifications ?? values["step-2-5"] ?? "",
    currentActivity: values.currentActivity ?? values["step-3-0"] ?? "",
    activityDomain: values.activityDomain ?? values["step-3-2"] ?? "",
    organizationWorkplace: values.organizationWorkplace ?? values["step-3-3"] ?? "",
    previousExperiences: values.previousExperiences ?? values["step-3-4"] ?? "",
    currentStudies: values.currentStudies ?? values["step-3-5"] ?? "",
    training: values.training ?? values["step-3-6"] ?? "",
    diplomasLearning: values.diplomasLearning ?? values["step-3-7"] ?? "",
    skills: values.skills ?? values["step-4-0"] ?? "",
    shareableSkills: values.shareableSkills ?? values["step-4-1"] ?? "",
    interests: values.interests ?? values["step-4-2"] ?? "",
    needDomain: values.needDomain ?? values["step-5-0"] ?? "",
    needNature: values.needNature ?? values["step-5-1"] ?? "",
    needType: values.needType ?? values["step-5-2"] ?? "",
    needVisibility: values.needVisibility ?? values["step-5-3"] ?? "",
    needDuration: values.needDuration ?? values["step-5-4"] ?? "",
    needContactConsent: values.needContactConsent ?? values["step-5-5"] ?? "",
    censusConsent: values.censusConsent ?? values["step-7-0"] ?? "",
    confirmInformation: values.confirmInformation ?? values["step-7-1"] ?? "",
    genealogyConsent: values.genealogyConsent ?? values["step-7-2"] ?? "",
    photoStorageConsent: values.photoStorageConsent ?? "",
    notificationConsent: values.notificationConsent ?? "",
    publicAuthorization: values.publicAuthorization ?? values["step-7-3"] ?? "",
    accountLinkConsent: values.accountLinkConsent ?? values["step-7-4"] ?? "",
  };
  return {
    ...migrated,
    personNeeds: values.personNeeds || serializePersonNeeds(legacyNeedToDraft(migrated)),
  };
}

function publicInitialValues(context?: PublicRegistrationPersonContext): EntryValues {
  return migrateEntryValues({
    familyName: context?.candidateDetails?.familyName ?? context?.candidate?.familyName ?? "",
    givenName: context?.candidateDetails?.givenName ?? context?.candidate?.givenNames ?? "",
    usageName: context?.candidateDetails?.usageName ?? context?.candidate?.usageName ?? "",
    lifeStatus: "living",
    country: "madagascar",
    phoneVisibility: "on_approved_request",
    whatsappVisibility: "on_approved_request",
    emailVisibility: "on_approved_request",
    facebookVisibility: "on_approved_request",
    locationVisibility: "verification_team",
    photoVisibility: "verification_team",
  });
}

function publicDateToIso(value: string): string {
  return parseDisplayDateToIso(value) ?? "";
}

function publicRelatives(values: EntryValues): PublicRegistrationInput["relatives"] {
  const fields = [
    ["father", "father"],
    ["mother", "mother"],
    ["spouse", "spouse"],
    ["siblingsForAttachment", "sibling"],
    ["childrenForAttachment", "child"],
  ] as const;
  return fields.flatMap(([field, kind]) => parseFamilyLinks(values[field] ?? "").map((record) => ({
    kind,
    query: record.sourceDescription?.trim() || `${record.familyName} ${record.givenName}`.trim(),
    existingCandidateToken: record.source === "existing" ? record.personId ?? null : null,
    provisionalName: record.source === "existing" ? "" : `${record.familyName} ${record.givenName}`.trim(),
  })));
}

function markPublicRegistrationSaved(setState: React.Dispatch<React.SetStateAction<RemoteSaveState>>) {
  setState("saved");
}

function publicFullRecordWithIsoDates(values: EntryValues): EntryValues {
  const normalized: EntryValues = {
    ...values,
    birthDate: publicDateToIso(values.birthDate ?? ""),
    deathDate: publicDateToIso(values.deathDate ?? ""),
  };
  for (const field of ["father", "mother", "spouse", "siblingsForAttachment", "childrenForAttachment"] as const) {
    normalized[field] = serializeFamilyLinks(parseFamilyLinks(values[field] ?? "").map((relative) => ({
      ...relative,
      deathDate: publicDateToIso(relative.deathDate ?? ""),
    })));
  }
  return normalized;
}
function entryValuesToPublicRegistration(
  values: EntryValues,
  context: PublicRegistrationPersonContext,
  clientRequestId: string,
): PublicRegistrationInput {
  const preferred = values.preferredContact === "email"
    ? "email"
    : values.preferredContact === "whatsapp"
      ? "whatsapp"
      : "sms";
  return {
    clientRequestId,
    searchQuery: context.searchQuery,
    existingCandidateToken: context.existingCandidateToken,
    familyName: values.familyName ?? "",
    givenNames: values.givenName ?? "",
    usageName: values.usageName ?? "",
    sex: normalizeGenderValue(values.sex),
    birthDate: publicDateToIso(values.birthDate ?? ""),
    birthYear: values.birthYear ?? "",
    birthPlace: values.placeOfBirth ?? "",
    lifeStatus: values.lifeStatus === "dead" ? "deceased" : values.lifeStatus === "living" ? "living" : "",
    phone: values.phone ?? values.whatsapp ?? "",
    email: values.email ?? "",
    currentAddress: values.address ?? "",
    preferredContact: preferred,
    razambeId: values.razambeIdentificationStatus === "known" ? values.razambe ?? "" : "",
    taranakaId: values.taranakaIdentificationStatus === "known" ? values.taranaka ?? "" : "",
    sampanaId: values.taranakaIdentificationStatus === "known" ? values.sampana ?? "" : "",
    razambeIdentificationStatus: values.razambeIdentificationStatus === "known" ? "known" : values.razambeIdentificationStatus === "to_identify" ? "to_identify" : "",
    taranakaIdentificationStatus: values.taranakaIdentificationStatus === "known" ? "known" : values.taranakaIdentificationStatus === "to_identify" ? "to_identify" : "",
    proposedRazambeName: values.proposedRazambeName ?? "",
    proposedTaranakaName: values.proposedTaranakaName ?? "",
    relatives: publicRelatives(values),
    consentVerification: values.censusConsent === "yes",
    consentFamilyLinks: values.genealogyConsent === "yes",
    consentReservedAccess: values.confirmInformation === "yes",
    fullRecord: publicFullRecordWithIsoDates(values),
    website: "",
  };
}
function sectionStatus(values: EntryValues, requiredKeys: string[], optionalKeys: string[] = [], verify = false): EntrySectionStatus {
  if (verify) return "verify";
  const relevant = [...requiredKeys, ...optionalKeys];
  const filled = relevant.filter((key) => Boolean(values[key])).length;
  if (filled === 0) return "not_started";
  if (requiredKeys.every((key) => Boolean(values[key]))) return "complete";
  return "in_progress";
}

function familyReferenceCatalog(references: FamilyReferenceRecord[]): ReferenceNode[] {
  return references.map((reference) => ({
    id: reference.id,
    name: reference.name,
    type: reference.type,
    aliases: reference.aliases.join(" / ") || "â€”",
    status: reference.status,
    count: reference.attachedPeople,
    note: reference.note,
    source: reference.source,
    confirmingPerson: reference.confirmingPerson,
    sex: reference.sex,
    spouseName: reference.spouseName,
    spousePersonId: reference.spousePersonId ?? undefined,
    spouseOriginVillage: reference.spouseOriginVillage,
    parentId: reference.parentId ?? undefined,
    children: [],
  }));
}

function familyReferencesToTree(references: FamilyReferenceRecord[]): ReferenceNode[] {
  const catalog = familyReferenceCatalog(references);
  const ids = new Set(catalog.map((reference) => reference.id));
  const childrenOf = (parentId: string): ReferenceNode[] => catalog
    .filter((reference) => reference.parentId === parentId)
    .map((reference) => ({ ...reference, children: childrenOf(reference.id) }));
  return catalog
    .filter((reference) => !reference.parentId || !ids.has(reference.parentId))
    .map((reference) => ({ ...reference, children: childrenOf(reference.id) }));
}

export type PublicRegistrationPersonContext = {
  searchQuery: string;
  existingCandidateToken: string | null;
  candidate?: PublicPersonCandidate;
  candidateDetails?: PublicPersonCandidateDetails;
  onSubmitted: (requestId: string) => void;
};

export function PersonForm({ id, language, context = "private", publicRegistration }: {
  id?: string;
  language: Language;
  context?: "private" | "public_registration";
  publicRegistration?: PublicRegistrationPersonContext;
}) {
  const isPublicRegistration = context === "public_registration";
  const router = useRouter();
  const t = messages[language];
  const [allowed, setAllowed] = useState(isPublicRegistration);
  const [hydrated, setHydrated] = useState(false);
  const [values, setValues] = useState<EntryValues>(() => isPublicRegistration ? publicInitialValues(publicRegistration) : {});
  const [personId, setPersonId] = useState(id ?? "");
  const [situation, setSituation] = useState("choice-0");
  const [mode, setMode] = useState<EntryMode>("guided");
  const [guidedStep, setGuidedStep] = useState(0);
  const [openSections, setOpenSections] = useState(DEFAULT_GROUPED_SECTIONS);
  const [lastSaved, setLastSaved] = useState("--:--");
  const [recordStatus, setRecordStatus] = useState<CensusRecordStatus>("draft");
  const [submissionState, setSubmissionState] = useState<SubmissionState>("idle");
  const [lastSaveKind, setLastSaveKind] = useState<"auto" | "manual" | null>(null);
  const [modeNotice, setModeNotice] = useState(false);
  const [referenceState, saveReferenceState] = useReferenceState();
  const [referenceCatalog, setReferenceCatalog] = useState<ReferenceNode[]>([]);
  const [newReference, setNewReference] = useState<{ type: ReferenceNode["type"]; parentId?: string } | null>(null);
  const [remoteSaveState, setRemoteSaveState] = useState<RemoteSaveState>(
    isSupabaseConfigured ? "idle" : "unavailable",
  );
  const [familyLinkSaveState, setFamilyLinkSaveState] = useState<FamilyLinkSaveState>("idle");
  const [derivedSiblings, setDerivedSiblings] = useState<DerivedSiblingRecord[]>([]);
  const [storedPhoto, setStoredPhoto] = useState<ProfilePhoto | null>(null);
  const [pendingPhoto, setPendingPhoto] = useState<File | null>(null);
  const [pendingPhotoPreview, setPendingPhotoPreview] = useState("");
  const [photoToArchiveId, setPhotoToArchiveId] = useState("");
  const [photoSaveState, setPhotoSaveState] = useState<"idle" | "pending" | "uploading" | "saved" | "error">("idle");
  const [photoSaveError, setPhotoSaveError] = useState("");
  const pendingPhotoPreviewRef = useRef("");
  const personIdRef = useRef(id ?? "");
  const publicRequestIdRef = useRef(crypto.randomUUID());
  const remoteQueueRef = useRef<Promise<void>>(Promise.resolve());
  const familyLinkPendingRef = useRef(false);
  const familyLinkVersionRef = useRef(0);
  const valuesVersionRef = useRef(0);
  const manualSaveInFlightRef = useRef(false);
  const submissionInFlightRef = useRef(false);
  const submitted = recordStatus === "submitted" || recordStatus === "validated" || submissionState === "submitted";

  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (isPublicRegistration) {
        setAllowed(true);
        setValues(publicInitialValues(publicRegistration));
        const preferredPublicMode = window.localStorage.getItem(ENTRY_MODE_KEY);
        setMode(preferredPublicMode === "grouped" ? "grouped" : "guided");
        setHydrated(true);
        return;
      }
      setAllowed(Boolean(id) || window.sessionStorage.getItem("pitik-search-completed") === "true");
      const preferred = window.localStorage.getItem(ENTRY_MODE_KEY);
      const saved = window.sessionStorage.getItem(PERSON_DRAFT_KEY);
      if (saved) {
        try {
          const parsed = JSON.parse(saved) as {
            values?: EntryValues;
            situation?: string;
            mode?: EntryMode;
            guidedStep?: number;
            step?: number;
            openSections?: Record<string, boolean>;
            lastSaved?: string;
            status?: string;
            personId?: string;
          };
          setValues(migrateEntryValues(parsed.values));
          if (!id && parsed.personId) {
            personIdRef.current = parsed.personId;
            setPersonId(parsed.personId);
            setAllowed(true);
          }
          setSituation(parsed.situation ?? "choice-0");
          setMode(parsed.mode ?? (preferred === "grouped" ? "grouped" : "guided"));
          setGuidedStep(parsed.guidedStep ?? Math.min(2, Math.floor((parsed.step ?? 0) / 3)));
          setOpenSections({ ...DEFAULT_GROUPED_SECTIONS, ...(parsed.openSections ?? {}) });
          setLastSaved(parsed.lastSaved ?? "--:--");
          if (parsed.status === "pending_validation") setRecordStatus("submitted");
        } catch {
          setValues({});
        }
      } else {
        setMode(preferred === "grouped" ? "grouped" : "guided");
      }
      setHydrated(true);
    }, 0);
    return () => window.clearTimeout(timer);
  }, [id, isPublicRegistration, publicRegistration]);

  useEffect(() => {
    if (!hydrated || !isSupabaseConfigured) return;
    let cancelled = false;
    const load = async () => {
      if (isPublicRegistration) {
        setRemoteSaveState("loading");
        try {
          const references = await getPublicRegistrationRepository().listFamilyReferences();
          if (cancelled) return;
          const catalog: ReferenceNode[] = references.map((reference) => ({
            id: reference.id,
            name: reference.name,
            type: (reference.type.charAt(0).toUpperCase() + reference.type.slice(1)) as ReferenceNode["type"],
            aliases: "", status: "Voamarina", count: 0,
            parentId: reference.parentId ?? undefined,
            children: [],
          }));
          const childrenOf = (parentId: string | null): ReferenceNode[] => catalog
            .filter((reference) => (reference.parentId ?? null) === parentId)
            .map((reference) => ({ ...reference, children: childrenOf(reference.id) }));
          setReferenceCatalog(catalog);
          saveReferenceState(createReferenceState(childrenOf(null)));
          setRemoteSaveState("idle");
        } catch {
          if (!cancelled) setRemoteSaveState("error");
        }
        return;
      }
      if (personId) setRemoteSaveState("loading");
      try {
        const familyRepository = getFamilyRepository();
        const [bundle, family, derivedFamilySiblings, references, needs, photo, validationState] = await Promise.all([
          personId ? getPersonContactRepository().loadPersonBundle(personId) : Promise.resolve(null),
          personId ? familyRepository.loadFamilyBundle(personId) : Promise.resolve(null),
          personId ? familyRepository.listDerivedSiblings(personId).catch(() => []) : Promise.resolve([]),
          familyRepository.listReferenceNodes(),
          personId ? getPersonNeedsRepository().listPersonNeeds(personId) : Promise.resolve([]),
          personId ? getProfilePhotoRepository().getPersonProfilePhoto(personId).catch(() => null) : Promise.resolve(null),
          personId ? getValidationRepository().getPersonRecordValidation(personId).catch(() => null) : Promise.resolve(null),
        ]);
        if (cancelled) return;
        setReferenceCatalog(familyReferenceCatalog(references));
        saveReferenceState(createReferenceState(familyReferencesToTree(references)));
        setStoredPhoto(photo);
        setDerivedSiblings(derivedFamilySiblings);
        setPhotoSaveState(photo ? "saved" : "idle");
        if (bundle) {
          personIdRef.current = bundle.person.id;
          setValues((current) => ({
            ...current,
            ...censusPersonToEntryValues(bundle.person),
            ...contactsAndConsentsToEntryValues(bundle.contacts, bundle.consents),
            ...(family ? familyBundleToEntryValues(family) : {}),
            personNeeds: serializePersonNeeds(needs.filter((need) => need.status === "active")),
            hasNeeds: needs.some((need) => need.status === "active") ? "yes" : "no",
            photoState: photo ? "stored" : "none",
            photoVisibility: photo?.visibility ?? current.photoVisibility ?? "verification_team",
          }));
          const restoredStatus = statusAfterReload(bundle.person.status, validationState?.status ?? null);
          setRecordStatus(restoredStatus);
          setSubmissionState(restoredStatus === "submitted" ? "submitted" : "idle");
          setLastSaved(new Intl.DateTimeFormat(language === "fr" ? "fr-FR" : "mg-MG", {
            hour: "2-digit",
            minute: "2-digit",
            hour12: false,
          }).format(new Date(bundle.person.updatedAt)));
          setRemoteSaveState("saved");
        } else {
          setRemoteSaveState("idle");
        }
      } catch {
        if (!cancelled) setRemoteSaveState("error");
      }
    };
    void load();
    return () => { cancelled = true; };
  }, [hydrated, isPublicRegistration, language, personId, saveReferenceState]);

  const persistRemote = useCallback(async (
    status: CensusRecordStatus,
    reportMissingName = false,
    includePhoto = false,
    saveKind: "auto" | "manual" = "auto",
  ): Promise<boolean> => {
    if (!isSupabaseConfigured) {
      setRemoteSaveState("unavailable");
      return false;
    }
    if (!values.familyName?.trim()) {
      if (reportMissingName) setRemoteSaveState("error");
      return false;
    }
    if (isPublicRegistration) {
      if (!publicRegistration) {
        setRemoteSaveState("error");
        return false;
      }
      setRemoteSaveState("saving");
      try {
        const input = entryValuesToPublicRegistration(values, publicRegistration, publicRequestIdRef.current);
        if (status === "submitted") {
          const requestId = await getPublicRegistrationRepository().submit(input);
          setRecordStatus("submitted");
          setSubmissionState("submitted");
          publicRegistration.onSubmitted(requestId);
        } else {
          await getPublicRegistrationRepository().saveDraft(input);
          setRecordStatus("draft");
        }
        setLastSaved(new Intl.DateTimeFormat(language === "fr" ? "fr-FR" : "mg-MG", {
          hour: "2-digit", minute: "2-digit", hour12: false,
        }).format(new Date()));
        setLastSaveKind(saveKind);
        markPublicRegistrationSaved(setRemoteSaveState);
        return true;
      } catch {
        setRemoteSaveState("error");
        return false;
      }
    }
    let succeeded = false;
    const requestedValuesVersion = valuesVersionRef.current;
    const operation = async () => {
      const familyLinkChangePending = familyLinkPendingRef.current;
      const familyLinkVersion = familyLinkVersionRef.current;
      setRemoteSaveState("saving");
      try {
        const savedBundle = await getFamilyRepository().savePersonFamilyBundle(
          entryValuesToCensusDraft(values, status, personIdRef.current || undefined),
          entryValuesToPersonContacts(values),
          entryValuesToPersonConsents(values),
          values,
        );
        const saved = savedBundle.person;
        const savedNeeds = await getPersonNeedsRepository().savePersonNeeds(
          saved.id,
          parsePersonNeeds(values.personNeeds),
        );
        const persistedFamilyValues = familyBundleToEntryValues(savedBundle.family);
        const refreshedSiblings = await getFamilyRepository().listDerivedSiblings(savedBundle.person.id).catch(() => []);
        setDerivedSiblings(refreshedSiblings);
        const persistedNeedValues = {
          personNeeds: serializePersonNeeds(savedNeeds),
          hasNeeds: savedNeeds.length > 0 ? "yes" : "no",
        };
        setValues((current) => ({
          ...mergePersistedFamilyValues(
            current,
            persistedFamilyValues,
            familyLinkVersion,
            familyLinkVersionRef.current,
          ),
          ...persistedNeedValues,
        }));
        personIdRef.current = saved.id;
        setPersonId(saved.id);
        const time = new Intl.DateTimeFormat(language === "fr" ? "fr-FR" : "mg-MG", {
          hour: "2-digit",
          minute: "2-digit",
          hour12: false,
        }).format(new Date(saved.updatedAt));
        setLastSaved(time);
        setLastSaveKind(saveKind);
        if (valuesVersionRef.current === requestedValuesVersion) setRecordStatus(saved.status);
        const url = new URL(window.location.href);
        url.searchParams.set("id", saved.id);
        window.history.replaceState(window.history.state, "", `${url.pathname}${url.search}`);
        if (valuesVersionRef.current === requestedValuesVersion) setRemoteSaveState("saved");
        else setRemoteSaveState("dirty");
        if (familyLinkChangePending && familyLinkVersionRef.current === familyLinkVersion) {
          familyLinkPendingRef.current = false;
          setFamilyLinkSaveState("saved");
        }
        succeeded = true;

        if (includePhoto && (pendingPhoto || photoToArchiveId)) {
          setPhotoSaveState("uploading");
          setPhotoSaveError("");
          try {
            const repository = getProfilePhotoRepository();
            if (pendingPhoto) {
              const photo = await repository.replacePersonProfilePhoto(
                saved.id,
                pendingPhoto,
                profilePhotoVisibilityFromForm(values.photoVisibility),
              );
              setStoredPhoto(photo);

              setPhotoToArchiveId("");
            } else if (photoToArchiveId) {
              await repository.archivePersonProfilePhoto(photoToArchiveId);
              setStoredPhoto(null);
              setPhotoToArchiveId("");
            }
            if (pendingPhotoPreviewRef.current) {
              URL.revokeObjectURL(pendingPhotoPreviewRef.current);
              pendingPhotoPreviewRef.current = "";
            }
            setPendingPhoto(null);
            setPendingPhotoPreview("");
            setValues((current) => ({ ...current, photoState: pendingPhoto ? "stored" : "none" }));
            setPhotoSaveState("saved");
          } catch {
            setPhotoSaveState("error");
            setPhotoSaveError(photoMessages[language].photoUploadFailed);
            succeeded = false;
          }
        }
        if (succeeded) window.sessionStorage.removeItem(PERSON_DRAFT_KEY);
      } catch {
        setRemoteSaveState("error");
        if (familyLinkChangePending) setFamilyLinkSaveState("error");
      }
    };
    const queued = remoteQueueRef.current.then(operation, operation);
    remoteQueueRef.current = queued.then(() => undefined, () => undefined);
    await queued;
    return succeeded;
  }, [isPublicRegistration, language, pendingPhoto, photoToArchiveId, publicRegistration, values]);

  useEffect(() => () => {
    if (pendingPhotoPreviewRef.current) URL.revokeObjectURL(pendingPhotoPreviewRef.current);
  }, []);

  useEffect(() => {
    if (!hydrated || submitted || isPublicRegistration) return;
    const timer = window.setTimeout(() => {
      window.sessionStorage.setItem(PERSON_DRAFT_KEY, JSON.stringify({
        values,
        situation,
        mode,
        guidedStep,
        openSections,
        lastSaved,
        status: "draft",
        personId: personIdRef.current || undefined,
      }));
    }, 650);
    return () => window.clearTimeout(timer);
  }, [guidedStep, hydrated, isPublicRegistration, lastSaved, mode, openSections, situation, submitted, values]);

  useEffect(() => {
    if (!hydrated || submitted || !isSupabaseConfigured || !values.familyName?.trim()) return;
    const timer = window.setTimeout(() => {
      void persistRemote("draft");
    }, 1600);
    return () => window.clearTimeout(timer);
  }, [hydrated, mode, persistRemote, submitted, values.familyName]);

  if (!allowed) return <section className="blocked"><span>⌕</span><h1>{t.requiredSearch}</h1><p>{t.requiredSearchText}</p><button className="primary" onClick={() => router.push("/fanisana/hikaroka")}>{t.search}</button></section>;

  const setValue = (key: string, value: string) => {
    valuesVersionRef.current += 1;
    setLastSaveKind(null);
    if (remoteSaveState !== "unavailable") setRemoteSaveState("dirty");
    if (FAMILY_LINK_FIELDS.has(key)) {
      familyLinkPendingRef.current = true;
      familyLinkVersionRef.current += 1;
      setFamilyLinkSaveState("pending");
    }
    setValues((current) => ({ ...current, [key]: value }));
  };
  const setSituationValue = (value: string) => {
    valuesVersionRef.current += 1;
    setLastSaveKind(null);
    if (remoteSaveState !== "unavailable") setRemoteSaveState("dirty");
    setSituation(value);
  };
  const allReferences = flattenReferences(referenceState.nodes);
  const selectedReferencePending = ["razambe", "taranaka", "sampana"].some((key) => allReferences.find((node) => node.id === values[key])?.status === "Mbola hohamarinina");
  const identityRequired = ["familyName", "givenName", "sex", "lifeStatus", "city", "region", "country", "falimanjakaLink"];
  const identityStatus = sectionStatus(values, identityRequired, ["birthDate", "birthYear", "phone", "whatsapp", "email", "facebookName", "facebookUrl"]);
  const familyLinksPending = ["childrenForAttachment", "siblingsForAttachment"].some((key) =>
    parseFamilyLinks(values[key] ?? "").some((record) => record.source === "provisional" || record.possibleDuplicate));
  const ancestryRequiredFields = [
    "razambeIdentificationStatus",
    "taranakaIdentificationStatus",
    ...(values.razambeIdentificationStatus === "known" && !values.proposedRazambeName ? ["razambe"] : []),
    ...(values.taranakaIdentificationStatus === "known" && !values.proposedTaranakaName ? ["taranaka"] : []),
  ];
  const familyStatus = sectionStatus(
    values,
    ancestryRequiredFields,
    ["sampana", "proposedRazambeName", "proposedTaranakaName", "father", "mother", "spouse", "childrenForAttachment", "siblingsForAttachment", "paternalGrandfather", "paternalGrandmother", "maternalGrandfather", "maternalGrandmother", "originVillage", "confirmingPerson"],
    selectedReferencePending || familyLinksPending,
  );
  const profileValues = ["currentActivity", "activityDomain", "currentStudies", "training", "previousExperiences", "diplomasLearning", "skills", "shareableSkills", "interests"];
  const profileStatus: EntrySectionStatus = profileValues.some((key) => Boolean(values[key]))
    ? "complete"
    : "optional_empty";
  const photoStatus = photoSaveState === "error"
    ? "verify"
    : (storedPhoto || pendingPhoto)
      ? "complete"
      : sectionStatus(values, [], ["photoVisibility"], false);
  const requiredContactVisibility = [
    values.phone && "phoneVisibility",
    values.whatsapp && "whatsappVisibility",
    values.email && "emailVisibility",
    (values.facebookName || values.facebookUrl) && "facebookVisibility",
  ].filter((key): key is string => Boolean(key));
  const consentStatus = sectionStatus(values, [...requiredContactVisibility, "censusConsent", "confirmInformation", "genealogyConsent"], ["preferredContact", "notifications"]);
  const invalidCompleteDates = [values.birthDate, values.lifeStatus === "dead" ? values.deathDate : ""]
    .filter((value) => Boolean(value) && !isValidDisplayDate(value ?? "" )).length;
  const privateMissingRequired = [...identityRequired, ...ancestryRequiredFields, ...requiredContactVisibility, "censusConsent", "confirmInformation", "genealogyConsent"].filter((key) => !values[key]).length + (!values.birthDate && !values.birthYear ? 1 : 0) + invalidCompleteDates;
  const missingConsents = ["censusConsent", "confirmInformation", "genealogyConsent"].filter((key) => values[key] !== "yes").length;
  const publicRequired = ["placeOfBirth", "phone", "email", "father", "mother"].filter((key) => !values[key]).length;
  const missingRequired = privateMissingRequired + (isPublicRegistration ? publicRequired + missingConsents : 0);
  const reviewStatus: EntrySectionStatus = missingRequired > 0 ? "in_progress" : selectedReferencePending ? "verify" : "complete";
  const sections = [
    { id: "groupedIdentity", title: t.groupedIdentitySection, status: identityStatus },
    { id: "groupedFamily", title: t.groupedFamilySection, status: familyStatus },
    { id: "groupedProfile", title: t.groupedProfileSection, status: profileStatus },
    { id: "groupedPhoto", title: t.groupedPhotoSection, status: photoStatus },
    { id: "groupedCheck", title: t.groupedCheckSection, status: reviewStatus },
  ];
  const persistDraft = (status: "draft" | "pending_validation") => {
    if (isPublicRegistration) return;
    window.sessionStorage.setItem(PERSON_DRAFT_KEY, JSON.stringify({
      values,
      situation,
      mode,
      guidedStep,
      openSections,
      lastSaved,
      status,
      personId: personIdRef.current || undefined,
    }));
  };
  const changeMode = (next: EntryMode) => {
    if (next === mode) return;
    persistDraft("draft");
    setMode(next);
    window.localStorage.setItem(ENTRY_MODE_KEY, next);
    void persistRemote("draft");
    setModeNotice(true);
    window.setTimeout(() => setModeNotice(false), 3200);
  };
  const saveDraftAndExit = async () => {
    if (manualSaveInFlightRef.current) return;
    manualSaveInFlightRef.current = true;
    persistDraft("draft");
    const status = recordStatus === "validated" ? "validated" : recordStatus === "submitted" ? "submitted" : "draft";
    try {
      await persistRemote(status, true, true, "manual");
    } finally {
      manualSaveInFlightRef.current = false;
    }
  };
  const finishForValidation = async () => {
    if (submissionInFlightRef.current || submissionState === "submitting" || remoteSaveState === "saving") return;
    if (missingRequired > 0) {
      if (mode === "guided") setGuidedStep(2);
      else setOpenSections((current) => ({ ...current, groupedCheck: true }));
      return;
    }
    submissionInFlightRef.current = true;
    persistDraft("draft");
    setSubmissionState("submitting");
    if (isPublicRegistration) {
      try {
        if (!await persistRemote("submitted", true, false, "manual")) setSubmissionState("error");
      } finally {
        submissionInFlightRef.current = false;
      }
      return;
    }
    try {
      if (!await persistRemote("draft", true, true, "manual")) {
        setSubmissionState("idle");
        return;
      }
      await getValidationRepository().submitValidation({
        personId: personIdRef.current,
        requestType: "person_record",
        targetType: "person",
        targetId: personIdRef.current,
        currentValue: { census_status: "submitted" },
        proposedValue: { census_status: "validated" },
      });
      setSubmissionState("submitted");
      setRecordStatus("submitted");
      await persistRemote("submitted", true, false, "manual");
    } catch {
      setSubmissionState("error");
    } finally {
      submissionInFlightRef.current = false;
    }
  };
  const addNewReference = async (input: NewReferenceInput) => {
    if (isPublicRegistration) {
      if (input.type === "Razambe") {
        setValue("razambeIdentificationStatus", "known");
        setValue("razambe", "");
        setValue("proposedRazambeName", input.name.trim());
      } else if (input.type === "Taranaka") {
        setValue("taranakaIdentificationStatus", "known");
        setValue("taranaka", "");
        setValue("sampana", "");
        setValue("proposedTaranakaName", input.name.trim());
      } else {
        setRemoteSaveState("error");
        return;
      }
      setNewReference(null);
      return;
    }
    try {
      const id = await getFamilyRepository().proposeReferenceNode(input);
      const references = await getFamilyRepository().listReferenceNodes();
      setReferenceCatalog(familyReferenceCatalog(references));
      saveReferenceState(createReferenceState(familyReferencesToTree(references)));
      setValue(input.type.toLocaleLowerCase(), id);
      setNewReference(null);
    } catch {
      setRemoteSaveState("error");
    }
  };
  const openGroupedSection = (id: string) => {
    setOpenSections((current) => ({ ...current, [id]: true }));
    window.setTimeout(() => document.getElementById(id)?.scrollIntoView({ behavior: "smooth", block: "start" }), 0);
  };
  const selectPhoto = (file: File, previewUrl: string) => {
    if (pendingPhotoPreviewRef.current) URL.revokeObjectURL(pendingPhotoPreviewRef.current);
    pendingPhotoPreviewRef.current = previewUrl;
    setPendingPhoto(file);
    setPendingPhotoPreview(previewUrl);
    setPhotoToArchiveId("");
    setPhotoSaveError("");
    setPhotoSaveState("pending");
    setValue("photoState", "pending");
    if (isPublicRegistration) {
      setValue("photoFileName", file.name);
      setValue("photoFileType", file.type);
      setValue("photoFileSize", String(file.size));
    }
  };
  const removePhoto = () => {
    if (pendingPhotoPreviewRef.current) {
      URL.revokeObjectURL(pendingPhotoPreviewRef.current);
      pendingPhotoPreviewRef.current = "";
    }
    setPendingPhoto(null);
    setPendingPhotoPreview("");
    if (storedPhoto) setPhotoToArchiveId(storedPhoto.id);
    setStoredPhoto(null);
    setPhotoSaveError("");
    setPhotoSaveState(storedPhoto ? "pending" : "idle");
    setValue("photoState", "none");
    if (isPublicRegistration) {
      setValue("photoFileName", "");
      setValue("photoFileType", "");
      setValue("photoFileSize", "");
    }
  };
  const shared = {
    language,
    publicRegistration: isPublicRegistration,
    derivedSiblings,
    t,
    values,
    setValue,
    situation,
    setSituation: setSituationValue,
    referenceState,
    setNewReference,
    openSections,
    setOpenSections,
    profilePhotoUrl: pendingPhotoPreview || storedPhoto?.signedUrl || "",
    hasStoredPhoto: Boolean(storedPhoto),
    photoSaveState,
    photoSaveError,
    selectPhoto,
    removePhoto,
  };

  const visualState = persistenceVisualState({ remoteSaveState, submissionState, recordStatus });
  const visualLabel = visualState === "validated"
    ? `${t.recordValidatedShort} · ${t.lastSaveLabel} : ${lastSaved}`
    : visualState === "submitted"
      ? `${t.recordSubmittedShort} · ${t.lastSaveLabel} : ${lastSaved}`
      : visualState === "submitting"
        ? t.submissionInProgress
        : visualState === "saved"
          ? `${lastSaveKind === "auto" ? t.autoSaved : t.recordSavedShort} · ${t.lastSaveLabel} : ${lastSaved}`
          : visualState === "saving"
            ? remoteSaveState === "loading" ? t.databaseLoading : t.databaseSaving
            : visualState === "submission_error"
              ? t.submissionFailed
              : visualState === "save_error"
                ? t.databaseSaveFailed
                : visualState === "unavailable"
                  ? t.databaseUnavailable
                  : t.unsavedChanges;
  const visualTone = visualState === "save_error" || visualState === "submission_error" || visualState === "unavailable"
    ? "red"
    : visualState === "submitted" || visualState === "submitting"
      ? "blue"
      : visualState === "saved" || visualState === "validated"
        ? "green"
        : "orange";
  const actionBusy = remoteSaveState === "saving" || submissionState === "submitting";

  return <>
    <section className="page-heading"><div><span className="eyebrow">{t.personRecordDraft.toUpperCase()}</span><h1>{t.create}</h1><p>{mode === "guided" ? t.guidedMode : t.groupedMode}</p></div><div className="badges"><Badge tone={visualTone}>{visualLabel}</Badge>{visualState === "unsaved" && recordStatus === "submitted" && <Badge tone="blue">{t.recordSubmittedShort}</Badge>}{visualState === "unsaved" && recordStatus === "validated" && <Badge tone="green">{t.recordValidatedShort}</Badge>}</div></section>
    <EntryModeSelector t={t} mode={mode} onChange={changeMode} />
    {remoteSaveState === "error" && <div className="reference-feedback error" role="alert">✕ {t.saveFailedDetails} <button onClick={() => void persistRemote(recordStatus, true, true, "manual")}>{t.retrySave}</button></div>}
    {remoteSaveState === "saved" && lastSaveKind === "manual" && submissionState !== "submitting" && submissionState !== "error" && <div className="reference-feedback" role="status"><strong>✓ {t.recordSavedSuccess}</strong><br />{t.recordSavedExplanation} {t.lastSaveLabel} : {lastSaved}</div>}
    {familyLinkSaveState === "saved" && <div className="reference-feedback" role="status">✓ {t.familyLinkSaved}</div>}
    {familyLinkSaveState === "error" && <div className="reference-feedback error" role="alert">! {t.familyLinkSaveFailed} <button onClick={() => void persistRemote("draft", true)}>{t.retrySave}</button></div>}
    {photoSaveState === "error" && <div className="reference-feedback error" role="alert">! {photoSaveError} <button onClick={() => void persistRemote("draft", true, true)}>{t.retrySave}</button></div>}
    {remoteSaveState === "unavailable" && <div className="reference-feedback error" role="alert">! {t.databaseUnavailable}</div>}
    {modeNotice && <div className="reference-feedback" role="status">✓ {t.modeChangeSaved}</div>}
    {submissionState === "error" && <div className="reference-feedback error" role="alert"><strong>✓ {t.recordSavedSuccess}</strong><br />✕ {t.submissionFailed}</div>}
    {submissionState === "submitted" && <div className="reference-feedback" role="status">✓ {t.submittedForValidation}</div>}
    {recordStatus === "validated" && <div className="reference-feedback" role="status">✓ {t.recordValidatedShort}</div>}
    {mode === "guided"
      ? <GuidedPersonEntry {...shared} step={guidedStep} setStep={setGuidedStep} identityStatus={identityStatus} familyStatus={familyStatus} profileStatus={profileStatus} photoStatus={photoStatus} consentStatus={consentStatus} reviewStatus={reviewStatus} sections={sections} missingRequired={missingRequired} missingConsents={missingConsents} submitted={submitted} busy={actionBusy} onDraft={saveDraftAndExit} onFinish={finishForValidation} />
      : <GroupedPersonEntry {...shared} sections={sections} missingRequired={missingRequired} missingConsents={missingConsents} submitted={submitted} busy={actionBusy} onOpenSection={openGroupedSection} onDraft={saveDraftAndExit} onFinish={finishForValidation} />}
    {newReference && <ReferenceProposalDialog language={language} initialType={newReference.type} initialParent={newReference.parentId} availableReferences={referenceCatalog} razambeId={values.razambe} lockType={isPublicRegistration} publicContext={isPublicRegistration} onClose={() => setNewReference(null)} onSave={addNewReference} />}
  </>;
}

type EntrySharedProps = {
  language: Language;
  publicRegistration: boolean;
  derivedSiblings: DerivedSiblingRecord[];
  t: Record<string, string>;
  values: EntryValues;
  setValue: (key: string, value: string) => void;
  situation: string;
  setSituation: (value: string) => void;
  referenceState: ReferenceState;
  setNewReference: (value: { type: ReferenceNode["type"]; parentId?: string } | null) => void;
  openSections: Record<string, boolean>;
  setOpenSections: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  profilePhotoUrl: string;
  hasStoredPhoto: boolean;
  photoSaveState: "idle" | "pending" | "uploading" | "saved" | "error";
  photoSaveError: string;
  selectPhoto: (file: File, previewUrl: string) => void;
  removePhoto: () => void;
};

function GuidedPersonEntry(props: EntrySharedProps & {
  step: number;
  setStep: (step: number) => void;
  identityStatus: EntrySectionStatus;
  familyStatus: EntrySectionStatus;
  profileStatus: EntrySectionStatus;
  photoStatus: EntrySectionStatus;
  consentStatus: EntrySectionStatus;
  reviewStatus: EntrySectionStatus;
  sections: Array<{ id: string; title: string; status: EntrySectionStatus }>;
  missingRequired: number;
  missingConsents: number;
  submitted: boolean;
  busy: boolean;
  onDraft: () => void;
  onFinish: () => void;
}) {
  const { t, step, setStep } = props;
  return <>
    <GuidedEntryStepper t={t} step={step} onChange={setStep} />
    <div className="guided-entry-screen">
      {step === 0 && <>
        <EntrySection id="guided-situation" t={t} title={t.situationIdentitySection} required status={props.identityStatus}><IdentityFields {...props} includeContacts={false} /></EntrySection>
        <EntrySection id="guided-contact" t={t} title={t.contactSection} required status={props.identityStatus}><ContactFields {...props} /></EntrySection>
        <EntrySection id="guided-family" t={t} title={t.familyAttachmentSection} required status={props.familyStatus}><FamilyFields {...props} /></EntrySection>
      </>}
      {step === 1 && <div className="guided-two-column">
        <EntrySection id="guided-profile" t={t} title={t.activityTrainingSection} required={false} status={props.profileStatus}><ProfileFields {...props} /></EntrySection>
        <EntrySection id="guided-skills" t={t} title={t.skillsInterestsSection} required={false} status={props.profileStatus}><SkillsFields {...props} /></EntrySection>
        <EntrySection id="guided-needs" t={t} title={t.needsSection} required={false} status={props.values.hasNeeds ? "in_progress" : "not_started"}><NeedsFields {...props} /></EntrySection>
        <EntrySection id="guided-photo" t={t} title={t.photoSection} required={false} status={props.photoStatus}><PhotoFields {...props} /></EntrySection>
      </div>}
      {step === 2 && <>
        <EntrySection id="guided-visibility" t={t} title={t.visibilityContactsSection} required status={props.consentStatus}><VisibilityFields {...props} /></EntrySection>
        <EntrySection id="guided-consents" t={t} title={t.consentSection} required status={props.consentStatus}><ConsentFields {...props} /></EntrySection>
        <EntrySection id="guided-review" t={t} title={t.finalCheckSection} required status={props.reviewStatus}><EntryReview t={t} sections={props.sections.slice(0, 3)} missingRequired={props.missingRequired} linksToVerify={props.familyStatus === "verify" ? 1 : 0} duplicate={false} missingConsents={props.missingConsents} optionalEmpty={[props.profileStatus, props.photoStatus].filter((status) => status === "not_started" || status === "optional_empty").length} /></EntrySection>
      </>}
      <div className="entry-footer-actions">
        <button disabled={step === 0} onClick={() => setStep(step - 1)}>← {t.previous}</button>
        <button disabled={props.busy} onClick={props.onDraft}>{t.saveAsDraft}</button>
        {step < 2 ? <button className="primary" onClick={() => setStep(step + 1)}>{t.next} →</button> : <button className="orange-button" disabled={props.busy || props.submitted || props.missingRequired > 0} onClick={props.onFinish}>{t.finishForValidation}</button>}
      </div>
    </div>
  </>;
}

function GroupedPersonEntry(props: EntrySharedProps & {
  sections: Array<{ id: string; title: string; status: EntrySectionStatus }>;
  missingRequired: number;
  missingConsents: number;
  submitted: boolean;
  busy: boolean;
  onOpenSection: (id: string) => void;
  onDraft: () => void;
  onFinish: () => void;
}) {
  const { t, openSections, setOpenSections } = props;
  const toggle = (id: string) => setOpenSections((current) => ({ ...current, [id]: !current[id] }));
  return <div className="grouped-entry">
    <GroupedEntrySummary t={t} sections={props.sections} onOpen={props.onOpenSection} />
    <EntrySection id="groupedIdentity" t={t} title={t.groupedIdentitySection} required status={props.sections[0].status} open={openSections.groupedIdentity} onToggle={() => toggle("groupedIdentity")} compact><IdentityFields {...props} includeContacts /><ContactFields {...props} /></EntrySection>
    <EntrySection id="groupedFamily" t={t} title={t.groupedFamilySection} required status={props.sections[1].status} open={openSections.groupedFamily} onToggle={() => toggle("groupedFamily")} compact><FamilyFields {...props} /></EntrySection>
    <EntrySection id="groupedProfile" t={t} title={t.groupedProfileSection} required={false} status={props.sections[2].status} open={openSections.groupedProfile} onToggle={() => toggle("groupedProfile")} compact><div className="guided-two-column"><ProfileFields {...props} /><SkillsFields {...props} /><NeedsFields {...props} /></div></EntrySection>
    <EntrySection id="groupedPhoto" t={t} title={t.groupedPhotoSection} required={false} status={props.sections[3].status} open={openSections.groupedPhoto} onToggle={() => toggle("groupedPhoto")} compact><PhotoFields {...props} /><VisibilityFields {...props} /></EntrySection>
    <EntrySection id="groupedCheck" t={t} title={t.groupedCheckSection} required status={props.sections[4].status} open={openSections.groupedCheck} onToggle={() => toggle("groupedCheck")} compact><ConsentFields {...props} /><EntryReview t={t} sections={props.sections} missingRequired={props.missingRequired} linksToVerify={props.sections[1].status === "verify" ? 1 : 0} duplicate={false} missingConsents={props.missingConsents} optionalEmpty={props.sections.filter((section) => section.status === "not_started" || section.status === "optional_empty").length} /></EntrySection>
    <div className="entry-footer-actions grouped"><span>ⓘ {t.autoSaveLast.replace("[ora]", "").replace("[heure]", "")}</span><button disabled={props.busy} onClick={props.onDraft}>{t.saveAsDraft}</button><button className="orange-button" disabled={props.busy || props.submitted || props.missingRequired > 0} onClick={props.onFinish}>{t.finishForValidation}</button></div>
  </div>;
}

function ChoiceRow({ options, value, onChange }: { options: readonly string[]; value: string; onChange: (value: string) => void }) {
  return <div className="choice-row">{options.map((option, index) => <label key={option}><input type="radio" name="situation" checked={value === `choice-${index}`} onChange={() => onChange(`choice-${index}`)} /><span>{option}</span></label>)}</div>;
}

function inputBinding(values: EntryValues, setValue: (key: string, value: string) => void, key: string) {
  return { value: values[key] ?? "", onChange: (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setValue(key, event.target.value) };
}

function SelectField({ label, value, onChange, options, disabled = false }: { label: string; value: string; onChange: (value: string) => void; options: Array<{ value: string; label: string }>; disabled?: boolean }) {
  return <label>{label}<select value={value} disabled={disabled} onChange={(event) => onChange(event.target.value)}>{options.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>;
}

function commonOptions(t: Record<string, string>) {
  return {
    empty: { value: "", label: t.choose },
    other: { value: "other", label: t.otherOption },
    confirm: { value: "confirm", label: t.lifeUnknown },
  };
}

function IdentityFields(props: EntrySharedProps & { includeContacts: boolean }) {
  const { t, values, setValue, situation, setSituation } = props;
  const option = commonOptions(t);
  return <>
    <ChoiceRow options={situationChoices[props.language]} value={situation} onChange={setSituation} />
    <div className="entry-field-grid">
      <label>{t.familyName}<input {...inputBinding(values, setValue, "familyName")} /></label>
      <label>{t.givenName}<input {...inputBinding(values, setValue, "givenName")} /></label>
      <label>{t.usageName}<input {...inputBinding(values, setValue, "usageName")} /></label>
      <label>{t.aliases}<input {...inputBinding(values, setValue, "alternateNames")} /></label>
      <SelectField label={t.sex} value={normalizeGenderValue(values.sex)} onChange={(value) => setValue("sex", value)} options={[option.empty, { value: "male", label: t.male }, { value: "female", label: t.female }]} />
      <SelectField label={t.lifeStatusField} value={values.lifeStatus ?? ""} onChange={(value) => {
        setValue("lifeStatus", value);
        if (value !== "dead") {
          setValue("deathDate", "");
          setValue("deathYear", "");
        }
      }} options={[option.empty, { value: "living", label: t.living }, { value: "dead", label: t.dead }, option.confirm]} />
      {values.lifeStatus === "dead" && <>
        <label>{t.deathDate}<DateInput title={t.birthDatePlaceholder} value={values.deathDate ?? ""} onValueChange={(value) => {
          setValue("deathDate", value);
          if (value.trim()) setValue("deathYear", "");
        }} /></label>
        <label>{t.deathYear}<input value={values.deathYear ?? ""} onChange={(event) => {
          setValue("deathYear", event.target.value);
          if (event.target.value.trim()) setValue("deathDate", "");
        }} inputMode="numeric" maxLength={4} placeholder="AAAA" /><small>{t.deathYearOnly}</small></label>
      </>}
      <label>{t.birthDate}<DateInput title={t.birthDatePlaceholder} value={values.birthDate ?? ""} onValueChange={(value) => setValue("birthDate", value)} /></label>
      <label>{t.birthYear}<input {...inputBinding(values, setValue, "birthYear")} inputMode="numeric" maxLength={4} placeholder="AAAA" /><small>{t.birthYearOnly}</small></label>
      <label>{t.placeOfBirth}<input {...inputBinding(values, setValue, "placeOfBirth")} /></label>
    </div>
    {props.includeContacts && null}
  </>;
}

function ContactFields({ t, values, setValue }: EntrySharedProps) {
  const option = commonOptions(t);
  return <div className="entry-field-grid">
    <label>{t.addressDistrict}<input {...inputBinding(values, setValue, "address")} /></label>
    <SelectField label={t.cityCommune} value={values.city ?? ""} onChange={(value) => setValue("city", value)} options={[option.empty, { value: "antananarivo", label: "Antananarivo" }, { value: "talata-volonondry", label: "Talata Volonondry" }, { value: "falimanjaka", label: "Falimanjaka" }, option.other]} />
    <SelectField label={t.region} value={values.region ?? ""} onChange={(value) => setValue("region", value)} options={[option.empty, { value: "analamanga", label: "Analamanga" }, { value: "atsinanana", label: "Atsinanana" }, option.other]} />
    <SelectField label={t.country} value={values.country ?? ""} onChange={(value) => setValue("country", value)} options={[option.empty, { value: "madagascar", label: propsLanguageCountry(t) }, option.other]} />
    <label>{t.phone}<input {...inputBinding(values, setValue, "phone")} inputMode="tel" /></label>
    <label>{t.whatsappNumber}<input {...inputBinding(values, setValue, "whatsapp")} inputMode="tel" /></label>
    <label>{t.email}<input {...inputBinding(values, setValue, "email")} type="email" /></label>
    <label>{t.facebookAccount}<input {...inputBinding(values, setValue, "facebookName")} /></label>
    <label>{t.facebookProfileUrl}<input {...inputBinding(values, setValue, "facebookUrl")} type="url" /></label>
    <SelectField label={t.falimanjakaLinkQuestion} value={values.falimanjakaLink ?? ""} onChange={(value) => setValue("falimanjakaLink", value)} options={[option.empty, { value: "descendant", label: t.falimanjakaDescendant }, { value: "spouse", label: t.falimanjakaSpouse }, { value: "born_lived", label: t.falimanjakaBornOrLived }, option.other, { value: "specify", label: t.falimanjakaSpecify }]} />
  </div>;
}

function propsLanguageCountry(t: Record<string, string>) {
  return t.country === "Pays" ? "Madagascar" : "Madagasikara";
}

function FamilyFields(props: EntrySharedProps) {
  const { t, values, setValue, referenceState, setNewReference, openSections, setOpenSections } = props;
  const newReferenceOption = t.addMissingReference || t.newReferenceOption;
  const allNodes = flattenReferences(referenceState.nodes);
  const razambe = allNodes.filter((node) => node.type === "Razambe");
  const taranaka = allNodes.filter((node) => node.type === "Taranaka" && (!values.razambe || node.parentId === values.razambe));
  const sampana = allNodes.filter((node) => node.type === "Sampana" && (!values.taranaka || node.parentId === values.taranaka));
  const searchPeople = useCallback(
    async (query: string): Promise<FamilySearchCandidate[]> => {
      if (!props.publicRegistration) return getFamilyRepository().searchPeople({
        query,
      });
      const candidates = await getPublicRegistrationRepository().searchPeople(query);
      return candidates.map((candidate) => ({
        id: candidate.candidateToken,
        familyName: candidate.familyName,
        givenName: candidate.givenNames,
        usageName: candidate.usageName,
        aliases: [], sex: "", birthYear: null, lifeStatus: "", deathDate: null, deathYear: null,
        razambeName: "", taranakaName: "", sampanaName: "", duplicatePossible: false, provisional: false,
      }));
    },
    [props.publicRegistration],
  );
  const selector = (type: ReferenceNode["type"], key: string, nodes: ReferenceNode[], parentId?: string, disabled = false) => <SelectField
    label={t[type.toLocaleLowerCase()]}
    value={values[key] ?? ""}
    disabled={disabled}
    onChange={(value) => {
      if (value === "__new__") setNewReference({ type, parentId });
      else {
        const next = updateReferenceCascade(values, type, value);
        Object.entries(next).forEach(([field, fieldValue]) => {
          if (values[field] !== fieldValue) setValue(field, fieldValue);
        });
        if (key === "razambe") setValue("proposedRazambeName", "");
        if (key === "taranaka") setValue("proposedTaranakaName", "");
      }
    }}
    options={[
      { value: "", label: t.choose },
      ...nodes.map((node) => ({ value: node.id, label: `${node.name}${node.status === "Mbola hohamarinina" ? ` \u00b7 ${t.pendingReferenceStatus}` : ""}` })),
      ...(!props.publicRegistration || type !== "Sampana" ? [{ value: "__new__", label: newReferenceOption }] : []),
    ]}
  />;
  const explicitSiblingIds = new Set(parseFamilyLinks(values.siblingsForAttachment ?? "").map((sibling) => sibling.personId).filter(Boolean));
  const displayedDerivedSiblings = props.derivedSiblings.filter((sibling) => !explicitSiblingIds.has(sibling.personId));
  const setIdentificationStatus = (kind: "razambe" | "taranaka", status: string) => {
    const key = kind === "razambe" ? "razambeIdentificationStatus" : "taranakaIdentificationStatus";
    setValue(key, status);
    if (status === "to_identify") {
      setValue(kind, "");
      setValue(kind === "razambe" ? "proposedRazambeName" : "proposedTaranakaName", "");
      if (kind === "taranaka") setValue("sampana", "");
    }
  };
  return <>
    <fieldset className="ancestry-choice"><legend>{t.razambeIdentificationQuestion}</legend>
      <label><input type="radio" name="razambe-identification" value="known" checked={values.razambeIdentificationStatus === "known"} onChange={() => setIdentificationStatus("razambe", "known")} /> {t.identificationKnown}</label>
      <label><input type="radio" name="razambe-identification" value="to_identify" checked={values.razambeIdentificationStatus === "to_identify"} onChange={() => setIdentificationStatus("razambe", "to_identify")} /> {t.identificationToIdentify}</label>
      {!values.razambeIdentificationStatus && <small>{t.identificationRequired}</small>}
    </fieldset>
    {values.razambeIdentificationStatus === "known" && <div className="family-cascade">
      {selector("Razambe", "razambe", razambe)}
      {values.proposedRazambeName && <p className="reference-feedback proposed-reference">{t.proposedReference}: <strong>{values.proposedRazambeName}</strong></p>}
    </div>}
    <fieldset className="ancestry-choice"><legend>{t.taranakaIdentificationQuestion}</legend>
      <label><input type="radio" name="taranaka-identification" value="known" checked={values.taranakaIdentificationStatus === "known"} onChange={() => setIdentificationStatus("taranaka", "known")} /> {t.identificationKnown}</label>
      <label><input type="radio" name="taranaka-identification" value="to_identify" checked={values.taranakaIdentificationStatus === "to_identify"} onChange={() => setIdentificationStatus("taranaka", "to_identify")} /> {t.identificationToIdentify}</label>
      {!values.taranakaIdentificationStatus && <small>{t.identificationRequired}</small>}
    </fieldset>
    {values.taranakaIdentificationStatus === "known" && <div className="family-cascade">
      {selector("Taranaka", "taranaka", taranaka, values.razambe)}
      {values.proposedTaranakaName && <p className="reference-feedback proposed-reference">{t.proposedReference}: <strong>{values.proposedTaranakaName}</strong></p>}
      {values.taranaka && selector("Sampana", "sampana", sampana, values.taranaka)}
    </div>}
    <div className="family-person-editors">
      <FamilyLinkEditor kind="father" t={t} value={values.father ?? ""} onChange={(value) => setValue("father", value)} searchPeople={searchPeople} allowPrivateNavigation={!props.publicRegistration} />
      <FamilyLinkEditor kind="mother" t={t} value={values.mother ?? ""} onChange={(value) => setValue("mother", value)} searchPeople={searchPeople} allowPrivateNavigation={!props.publicRegistration} />
      <FamilyLinkEditor kind="spouse" t={t} value={values.spouse ?? ""} onChange={(value) => setValue("spouse", value)} searchPeople={searchPeople} allowPrivateNavigation={!props.publicRegistration} />
    </div>
    <div className="entry-field-grid family-essential">
      <label>{t.originVillage}<input {...inputBinding(values, setValue, "originVillage")} /></label>
      <label>{t.confirmingPerson}<input {...inputBinding(values, setValue, "confirmingPerson")} /></label>
    </div>
    <div className="family-person-editors">
      <FamilyLinkEditor kind="child" t={t} value={values.childrenForAttachment ?? ""} onChange={(value) => setValue("childrenForAttachment", value)} searchPeople={searchPeople} allowPrivateNavigation={!props.publicRegistration} />
      {!props.publicRegistration && <DerivedSiblingsBlock siblings={displayedDerivedSiblings} t={t} />}
      <FamilyLinkEditor kind="sibling" t={{ ...t, siblingsToLink: t.addAnotherSibling, addSiblingPerson: t.addAnotherSibling }} value={values.siblingsForAttachment ?? ""} onChange={(value) => setValue("siblingsForAttachment", value)} searchPeople={searchPeople} allowPrivateNavigation={!props.publicRegistration} />
    </div>
    <button className="family-more-toggle" onClick={() => setOpenSections((current) => ({ ...current, moreFamily: !current.moreFamily }))}>{openSections.moreFamily ? "−" : "+"} {t.moreFamilyLinks}</button>
    {openSections.moreFamily && <div className="entry-field-grid family-more">
      <label>{t.paternalGrandfather}<input {...inputBinding(values, setValue, "paternalGrandfather")} /></label>
      <label>{t.paternalGrandmother}<input {...inputBinding(values, setValue, "paternalGrandmother")} /></label>
      <label>{t.maternalGrandfather}<input {...inputBinding(values, setValue, "maternalGrandfather")} /></label>
      <label>{t.maternalGrandmother}<input {...inputBinding(values, setValue, "maternalGrandmother")} /></label>
    </div>}
  </>;
}

function DerivedSiblingsBlock({ siblings, t }: { siblings: DerivedSiblingRecord[]; t: Record<string, string> }) {
  return <section className="derived-siblings-block">
    <div className="family-person-heading"><div><strong>{t.derivedSiblingsTitle}</strong><small>{t.parentChildSourceOfTruth}</small></div></div>
    {siblings.length === 0
      ? <p className="family-person-empty">{t.noDerivedSiblings}</p>
      : <div className="derived-siblings-list">{siblings.map((sibling) => <article key={sibling.personId}>
        <div className="family-person-avatar">{sibling.sex === "female" ? t.female.slice(0, 1) : sibling.sex === "male" ? t.male.slice(0, 1) : "â€”"}</div>
        <div><strong>{sibling.familyName} {sibling.givenName}</strong>{sibling.usageName && <small>{sibling.usageName}</small>}
          <span>{sibling.kind === "full" ? t.sameFatherMother : sibling.kind === "paternal_half" ? t.sameFatherOnly : t.sameMotherOnly}</span>
          <small>{sibling.sharedFather && sibling.sharedMother ? t.sharedFatherMotherOrigin : sibling.sharedFather ? t.sharedFatherOrigin : t.sharedMotherOrigin}</small>
        </div>
        <Badge tone={sibling.status === "verified" ? "green" : "orange"}>{sibling.status === "verified" ? t.confirmedRelationship : t.relationshipToVerify}</Badge>
      </article>)}</div>}
  </section>;
}

function ProfileFields({ language, t, values, setValue }: EntrySharedProps) {
  return <div className="profile-fields">
    <p className="optional-profile-note">ⓘ {t.completeLater}</p>
    <ProfileMultiSelect
      t={t}
      label={t.currentActivity}
      categories={activityCategories(language)}
      value={values.currentActivity ?? ""}
      onChange={(value) => setValue("currentActivity", value)}
      customValue={values.currentActivityOther ?? ""}
      onCustomChange={(value) => setValue("currentActivityOther", value)}
    />
    <ProfileMultiSelect
      t={t}
      label={t.activityDomain}
      categories={activityDomainCategories(language)}
      value={values.activityDomain ?? ""}
      onChange={(value) => setValue("activityDomain", value)}
      customValue={values.activityDomainOther ?? ""}
      onCustomChange={(value) => setValue("activityDomainOther", value)}
    />
    <div className="entry-field-grid profile-free-fields">
      <label>{t.organizationWorkplace}<input {...inputBinding(values, setValue, "organizationWorkplace")} /></label>
      <label>{t.currentStudies}<input {...inputBinding(values, setValue, "currentStudies")} /></label>
      <label>{t.training}<input {...inputBinding(values, setValue, "training")} /></label>
      <label>{t.previousExperiences}<textarea {...inputBinding(values, setValue, "previousExperiences")} /></label>
      <label>{t.diplomasLearning}<input {...inputBinding(values, setValue, "diplomasLearning")} /></label>
    </div>
  </div>;
}

function SkillsFields({ language, t, values, setValue }: EntrySharedProps) {
  const [shareableNotice, setShareableNotice] = useState(false);
  const skills = skillCategories(language);
  const selectedSkillIds = splitSelection(values.skills ?? "");
  const selectedSkillOptions = flattenTaxonomy(skills).filter((option) => selectedSkillIds.includes(option.id));
  const updateSkills = (value: string) => {
    const reconciled = reconcileShareableSkills(value, values.shareableSkills ?? "");
    setValue("skills", value);
    if (reconciled.removed) {
      setValue("shareableSkills", reconciled.value);
      setShareableNotice(true);
      window.setTimeout(() => setShareableNotice(false), 3200);
    }
  };

  return <div className="profile-fields">
    <ProfileMultiSelect
      t={t}
      label={t.skills}
      categories={skills}
      value={values.skills ?? ""}
      onChange={updateSkills}
      customValue={values.skillsOther ?? ""}
      onCustomChange={(value) => setValue("skillsOther", value)}
    />
    {shareableNotice && <p className="profile-select-notice" role="status">ⓘ {t.shareableChoiceRemoved}</p>}
    <ProfileMultiSelect
      t={t}
      label={t.shareableSkills}
      categories={selectedSkillOptions.length > 0 ? [{ id: "shareable.selected", label: t.selectedSkills, options: selectedSkillOptions }] : []}
      value={values.shareableSkills ?? ""}
      onChange={(value) => setValue("shareableSkills", value)}
      emptyMessage={t.selectSkillsFirst}
      allowNone
    />
    <ProfileMultiSelect
      t={t}
      label={t.interests}
      categories={interestCategories(language)}
      value={values.interests ?? ""}
      onChange={(value) => setValue("interests", value)}
      customValue={values.interestsOther ?? ""}
      onCustomChange={(value) => setValue("interestsOther", value)}
    />
  </div>;
}

function NeedsFields({ language, values, setValue }: EntrySharedProps) {
  return <PersonNeedsForm
    language={language}
    value={values.personNeeds ?? "[]"}
    onChange={(value) => {
      setValue("personNeeds", value);
      setValue("hasNeeds", parsePersonNeeds(value).length > 0 ? "yes" : "no");
    }}
  />;
}

function PhotoFields(props: EntrySharedProps) {
  return <ProfilePhotoField
    language={props.language}
    previewUrl={props.profilePhotoUrl}
    hasStoredPhoto={props.hasStoredPhoto}
    state={props.photoSaveState}
    error={props.photoSaveError}
    visibility={props.values.photoVisibility ?? "verification_team"}
    visibilityOptions={visibilityOptions(props.t)}
    visibilityLabel={props.t.photoVisibility}
    onSelect={props.selectPhoto}
    onRemove={props.removePhoto}
    onVisibilityChange={(value) => props.setValue("photoVisibility", value)}
  />;
}

function visibilityOptions(t: Record<string, string>) {
  return [{ value: "verification_team", label: t.managersVisibility }, { value: "taranaka", label: t.taranakaVisibility }, { value: "validated_members", label: t.validatedMembersVisibility }];
}

function contactVisibilityOptions(t: Record<string, string>) {
  return [
    { value: "", label: t.choose },
    { value: "taranaka", label: t.taranakaVisibility },
    { value: "validated_members", label: t.validatedMembersVisibility },
    { value: "on_approved_request", label: t.requestOnlyVisibility },
  ];
}

function consentOptions(t: Record<string, string>) {
  return [{ value: "", label: t.choose }, { value: "yes", label: t.yes }, { value: "no", label: t.no }, { value: "confirm", label: t.toVerifySection }];
}

function VisibilityFields({ t, values, setValue }: EntrySharedProps) {
  const visibility = contactVisibilityOptions(t);
  const option = commonOptions(t);
  return <div className="entry-field-grid">
    <SelectField label={t.phoneVisibility} value={values.phoneVisibility ?? ""} onChange={(value) => setValue("phoneVisibility", value)} options={visibility} />
    <SelectField label={t.whatsappVisibility} value={values.whatsappVisibility ?? ""} onChange={(value) => setValue("whatsappVisibility", value)} options={visibility} />
    <SelectField label={t.emailVisibility} value={values.emailVisibility ?? ""} onChange={(value) => setValue("emailVisibility", value)} options={visibility} />
    <SelectField label={t.facebookVisibility} value={values.facebookVisibility ?? ""} onChange={(value) => setValue("facebookVisibility", value)} options={visibility} />
    <SelectField label={t.locationVisibility} value={values.locationVisibility ?? ""} onChange={(value) => setValue("locationVisibility", value)} options={visibilityOptions(t)} />
    <SelectField label={t.preferredContact} value={values.preferredContact ?? ""} onChange={(value) => setValue("preferredContact", value)} options={[option.empty, { value: "phone", label: t.preferredPhone }, { value: "whatsapp", label: t.preferredWhatsapp }, { value: "facebook", label: t.preferredFacebook }, { value: "email", label: t.preferredEmail }]} />
    <SelectField label={t.notificationMode} value={values.notifications ?? ""} onChange={(value) => setValue("notifications", value)} options={[option.empty, { value: "phone", label: t.preferredPhone }, { value: "whatsapp", label: t.preferredWhatsapp }, { value: "facebook", label: t.preferredFacebook }, { value: "email", label: t.preferredEmail }, { value: "sms", label: t.preferredSms }, { value: "manual", label: t.notificationManual }]} />
  </div>;
}

function ConsentFields({ t, values, setValue }: EntrySharedProps) {
  const fields = [
    ["censusConsent", t.censusAgreement],
    ["confirmInformation", t.confirmInformationConsent],
    ["genealogyConsent", t.genealogyAppearanceConsent],
    ["photoStorageConsent", t.photoStorageConsent],
    ["notificationConsent", t.notificationConsent],
    ["publicAuthorization", t.publicAuthorizationConsent],
    ["accountLinkConsent", t.accountLinkConsent],
  ];
  return <div className="consent-cards">{fields.map(([key, label], index) => <label key={key} className={index < 3 ? "required-consent" : ""}><strong>{label}</strong><select value={values[key] ?? ""} onChange={(event) => setValue(key, event.target.value)}>{consentOptions(t).map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}</select></label>)}</div>;
}

function ReferenceProposalDialog({ language, initialType, initialParent = "", availableReferences, razambeId = "", lockType = false, publicContext = false, onClose, onSave }: {
  language: Language;
  initialType: ReferenceNode["type"];
  initialParent?: string;
  availableReferences: ReferenceNode[];
  razambeId?: string;
  lockType?: boolean;
  publicContext?: boolean;
  onClose: () => void;
  onSave: (input: NewReferenceInput) => void;
}) {
  const t = messages[language];
  const [type, setType] = useState<ReferenceNode["type"]>(initialType);
  const [name, setName] = useState("");
  const [alias, setAlias] = useState("");
  const [parentId, setParentId] = useState(initialParent);
  const [source, setSource] = useState("");
  const [confirmingPerson, setConfirmingPerson] = useState("");
  const [note, setNote] = useState("");
  const [sex, setSex] = useState<"" | "male" | "female">("");
  const [spouseName, setSpouseName] = useState("");
  const [spousePersonId, setSpousePersonId] = useState("");
  const [spouseOriginVillage, setSpouseOriginVillage] = useState("");
  const [error, setError] = useState(false);
  const parents = referenceParentOptions(availableReferences, type, razambeId);
  const parentLabel = type === "Taranaka" ? t.taranakaParentRazambe : t.sampanaParentTaranaka;
  const noParentMessage = type === "Taranaka" ? t.noRazambeParentOptions : t.noTaranakaParentOptions;
  const submit = () => {
    if (!name.trim() || (type !== "Razambe" && !parentId)) {
      setError(true);
      return;
    }
    onSave({
      type,
      name,
      alias,
      parentId: parentId || undefined,
      source,
      confirmingPerson,
      note,
      sex,
      spouseName,
      spousePersonId: spousePersonId || undefined,
      spouseOriginVillage,
    });
  };
  const [spouseMatches, setSpouseMatches] = useState<Awaited<ReturnType<ReturnType<typeof getFamilyRepository>["searchPeople"]>>>([]);
  useEffect(() => {
    if (publicContext) return;
    if (spouseName.trim().length < 2 || spousePersonId) return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      void getFamilyRepository().searchPeople({ query: spouseName, limit: 4 })
        .then((matches) => { if (!cancelled) setSpouseMatches(matches); })
        .catch(() => { if (!cancelled) setSpouseMatches([]); });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [publicContext, spouseName, spousePersonId]);
  const visibleSpouseMatches = spouseName.trim().length >= 2 && !spousePersonId ? spouseMatches : [];
  return <div className="modal-backdrop" role="presentation">
    <section className="reference-modal" role="dialog" aria-modal="true" aria-labelledby="new-reference-title">
      <div className="panel-heading"><h2 id="new-reference-title">{t.proposalTitle}</h2><button className="icon-button" aria-label={t.close} onClick={onClose}>×</button></div>
      {error && <div className="reference-feedback error">! {t.requiredFields}</div>}
      <div className="reference-form">
        <label>{t.referenceElementType}{lockType ? <strong>{type}</strong> : <select value={type} onChange={(event) => { setType(event.target.value as ReferenceNode["type"]); setParentId(""); }}><option>Razambe</option><option>Taranaka</option><option>Sampana</option></select>}</label>
        <label>{t.proposalName}<input value={name} onChange={(event) => setName(event.target.value)} /></label>
        <label>{t.proposalAlias}<input value={alias} onChange={(event) => setAlias(event.target.value)} /></label>
        <label>{t.sex}<select value={sex} onChange={(event) => setSex(event.target.value as "" | "male" | "female")}><option value="">{t.choose}</option><option value="male">{t.male}</option><option value="female">{t.female}</option></select></label>
        {type !== "Razambe" && (parents.length > 0 ? <label>{parentLabel}<select required aria-required="true" value={parentId} onChange={(event) => { setParentId(event.target.value); setError(false); }}><option value="">{t.choose}</option>{parents.map((node) => <option value={node.id} key={node.id}>{node.name}</option>)}</select></label> : <div className="reference-feedback" role="status">{noParentMessage}</div>)}
        <label className="spouse-reference-field">{t.spouseNameOptional}<input value={spouseName} onChange={(event) => { setSpouseName(event.target.value); setSpousePersonId(""); }} />
          {visibleSpouseMatches.length > 0 && <span className="reference-person-suggestions">{visibleSpouseMatches.map((person) => <button type="button" key={person.id} onClick={() => { setSpouseName(`${person.familyName} ${person.givenName}`.trim()); setSpousePersonId(person.id); }}>{person.familyName} {person.givenName}<small>{person.birthYear ?? "—"} · {person.sampanaName || "\u2014"}</small></button>)}</span>}
          {spousePersonId && <small className="linked-person-note">✓ {t.existingPersonLinked}</small>}
        </label>
        <label>{t.spouseOriginVillageOptional}<input value={spouseOriginVillage} onChange={(event) => setSpouseOriginVillage(event.target.value)} /></label>
        <label>{t.referenceSource}<input value={source} onChange={(event) => setSource(event.target.value)} /></label>
        <label>{t.referenceConfirmingPerson}<input value={confirmingPerson} onChange={(event) => setConfirmingPerson(event.target.value)} /></label>
        <label>{t.referenceNote}<textarea value={note} onChange={(event) => setNote(event.target.value)} /></label>
      </div>
      <div className="pending-reference-note"><Badge tone="orange">{t.pendingReferenceStatus}</Badge></div>
      <div className="form-actions"><button onClick={onClose}>{t.proposalCancel}</button><button className="primary" onClick={submit}>{t.proposalSubmit}</button></div>
    </section>
  </div>;
}

function PersonDetail({ id, language }: { id?: string; language: Language }) {
  if (!id) return <section className="panel reference-state">! {messages[language].noResults}</section>;
  return <PersistentPersonDetail id={id} language={language} />;
}

function PersistentPersonDetail({ id, language }: { id: string; language: Language }) {
  const router = useRouter();
  const t = messages[language];
  const [person, setPerson] = useState<CensusPerson | null>(null);
  const [contacts, setContacts] = useState<PersonContact[]>([]);
  const [consents, setConsents] = useState<PersonConsent[]>([]);
  const [family, setFamily] = useState<FamilyBundle | null>(null);
  const [derivedSiblings, setDerivedSiblings] = useState<DerivedSiblingRecord[]>([]);
  const [auditEntries, setAuditEntries] = useState<AuditLogRecord[]>([]);
  const [validationPanel, setValidationPanel] = useState<"correction" | "history" | null>(null);
  const [validationNotice, setValidationNotice] = useState("");
  const [state, setState] = useState<"loading" | "ready" | "error" | "unavailable">(
    isSupabaseConfigured ? "loading" : "unavailable",
  );

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setState("unavailable");
      return;
    }
    setState("loading");
    try {
      const [loaded, loadedFamily, loadedDerivedSiblings, loadedAudit] = await Promise.all([
        getPersonContactRepository().loadPersonBundle(id),
        getFamilyRepository().loadFamilyBundle(id),
        getFamilyRepository().listDerivedSiblings(id).catch(() => []),
        getValidationRepository().listPersonAudit(id),
      ]);
      setPerson(loaded?.person ?? null);
      setContacts(loaded?.contacts ?? []);
      setConsents(loaded?.consents ?? []);
      setFamily(loadedFamily);
      setDerivedSiblings(loadedDerivedSiblings);
      setAuditEntries(loadedAudit);
      setState(loaded ? "ready" : "error");
    } catch {
      setState("error");
    }
  }, [id]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  if (state === "loading") return <section className="panel reference-state"><span className="spinner" />{t.databaseLoading}</section>;
  if (state === "unavailable") return <section className="panel reference-state">! {t.databaseUnavailable}</section>;
  if (state === "error" || !person) return <section className="panel reference-state">! {t.databaseSaveFailed} <button onClick={() => void load()}>{t.retrySave}</button></section>;

  return <>
    {validationNotice && <div className="success-toast" role="status">{validationNotice}</div>}
    <section className="person-hero">
      <ProfilePhotoAvatar personId={person.id} fallback={person.familyName.slice(0, 1)} language={language} />
      <div>
        <span className="eyebrow">{t.realData} · {person.id}</span>
        <h1>{person.familyName} {person.givenName}</h1>
        <p>{person.sex === "male" ? t.male : person.sex === "female" ? t.female : t.sexNotProvided} · {formatIsoDateToDisplay(person.birthDate) || person.birthYear || "\u2014"} · {person.currentCity || "—"}</p>
        <div className="badges"><Badge tone={person.status === "submitted" ? "orange" : person.status === "validated" ? "green" : "blue"}>{censusStatusLabel(person.status, t)}</Badge></div>
      </div>
      <div className="hero-actions record-actions">
        <button onClick={() => setValidationPanel("correction")}>⇄ {t.proposeGenealogyCorrection}</button>
        <button onClick={() => setValidationPanel("history")}>◷ {t.viewChangeHistory}</button>
        <button className="primary" onClick={() => router.push(`/fanisana/vaovao?id=${person.id}`)}>✎ {t.editPersistentRecord}</button>
      </div>
    </section>
    <div className="detail-grid">
      <section className="panel"><div className="panel-heading"><h2>{t.identity}</h2></div><dl><dt>{t.familyName}</dt><dd>{person.familyName}</dd><dt>{t.givenName}</dt><dd>{person.givenName || "—"}</dd><dt>{t.placeOfBirth}</dt><dd>{person.birthPlace || "—"}</dd><dt>{t.lifeStatusField}</dt><dd>{person.lifeStatus === "deceased" ? t.dead : person.lifeStatus === "living" ? t.living : t.lifeUnknown}</dd>{person.lifeStatus === "deceased" && <><dt>{person.deathDate ? t.deathDate : person.deathYear ? t.deathYear : t.dead}</dt><dd>{person.deathDate ? censusPersonToEntryValues(person).deathDate : person.deathYear ?? t.deathDateUnknown}</dd></>}</dl></section>
      <section className="panel"><div className="panel-heading"><h2>{t.residence}</h2></div><dl><dt>{t.addressDistrict}</dt><dd>{person.currentAddress || "—"}</dd><dt>{t.cityCommune}</dt><dd>{person.currentCity || "—"}</dd><dt>{t.region}</dt><dd>{person.currentRegion || "—"}</dd><dt>{t.country}</dt><dd>{person.currentCountry || "—"}</dd></dl></section>
      <section className="panel"><div className="panel-heading"><h2>{t.contactsFilter}</h2></div>{contacts.length === 0 ? <p>{t.noContactRecorded}</p> : <dl>{contacts.map((contact) => <div key={contact.id ?? `${contact.type}-${contact.label}-${contact.value}`}><dt>{contact.type === "phone" ? t.phoneField : contact.type === "whatsapp" ? t.whatsappField : contact.type === "email" ? t.emailField : t.facebookAccount}</dt><dd>{contact.value} {contact.preferred && <Badge tone="blue">{t.preferredContactBadge}</Badge>}<small>{contact.visibility === "taranaka" ? t.taranakaVisibility : contact.visibility === "validated_members" ? t.validatedMembersVisibility : t.requestOnlyVisibility}</small></dd></div>)}</dl>}</section>
      <section className="panel"><div className="panel-heading"><h2>{t.consentsTitle}</h2></div>{consents.length === 0 ? <p>{t.noConsentRecorded}</p> : <div className="status-list">{consents.map((consent) => <p key={consent.id ?? consent.type}><Badge tone={consent.status === "granted" ? "green" : consent.status === "refused" ? "red" : "orange"}>{consent.status === "granted" ? t.yes : consent.status === "refused" ? t.no : consent.status === "deceased" ? t.deceased : t.consentPending}</Badge> {consent.type === "census_registration" ? t.censusAgreement : consent.type === "information_confirmation" ? t.confirmInformationConsent : consent.type === "member_genealogy" ? t.genealogyAppearanceConsent : consent.type === "photo_storage" ? t.photoStorageConsent : consent.type === "notifications" ? t.notificationConsent : consent.type === "public_authorization" ? t.publicAuthorizationConsent : t.accountLinkConsent}</p>)}</div>}</section>
      <section className="panel"><div className="panel-heading"><h2>{t.familyLinks}</h2></div><dl><dt>{t.razambeIdentificationStatus}</dt><dd>{person.razambeIdentificationStatus === "known" ? t.identificationKnown : t.identificationToIdentify}</dd><dt>{t.razambe}</dt><dd>{person.razambeName || "\u2014"}</dd><dt>{t.taranakaIdentificationStatus}</dt><dd>{person.taranakaIdentificationStatus === "known" ? t.identificationKnown : t.identificationToIdentify}</dd><dt>{t.taranaka}</dt><dd>{person.taranakaName || "\u2014"}</dd><dt>{t.sampana}</dt><dd>{person.sampanaName || "\u2014"}</dd><dt>{t.originVillage}</dt><dd>{person.originVillage || "\u2014"}</dd><dt>{t.confirmingPerson}</dt><dd>{person.confirmingPerson || "\u2014"}</dd></dl></section>
      <section className="panel"><div className="panel-heading"><h2>{t.parents} · {t.spouse}</h2></div><dl><dt>{t.father}</dt><dd>{family?.father.map((item) => `${item.familyName} ${item.givenName}`).join(", ") || "—"}</dd><dt>{t.mother}</dt><dd>{family?.mother.map((item) => `${item.familyName} ${item.givenName}`).join(", ") || "—"}</dd><dt>{t.spouse}</dt><dd>{family?.spouse.map((item) => `${item.familyName} ${item.givenName}`).join(", ") || "—"}</dd><dt>{t.childrenToLink}</dt><dd>{family?.children.map((item) => `${item.familyName} ${item.givenName}`).join(", ") || "—"}</dd><dt>{t.siblingsToLink}</dt><dd>{family?.siblings.map((item) => `${item.familyName} ${item.givenName}`).join(", ") || "—"}</dd></dl></section>
      <DerivedSiblingsBlock siblings={derivedSiblings.filter((sibling) => !family?.siblings.some((legacy) => legacy.personId === sibling.personId))} t={t} />
      <section className="panel"><div className="panel-heading"><h2>{t.activitySkills}</h2></div><dl><dt>{t.currentActivity}</dt><dd>{person.activityIds.join(", ") || "—"}</dd><dt>{t.skills}</dt><dd>{person.skillIds.join(", ") || "—"}</dd><dt>{t.interests}</dt><dd>{person.interestIds.join(", ") || "—"}</dd></dl></section>
      <PersonNeedsPanel personId={person.id} language={language} />
    </div>
    {validationPanel && <div className="modal-backdrop change-backdrop" role="presentation">
      {validationPanel === "correction" && <SupabaseCorrectionRequest
        language={language}
        personId={person.id}
        onClose={() => setValidationPanel(null)}
        onSaved={() => {
          setValidationPanel(null);
          setValidationNotice(t.correctionReceived);
          void load();
        }}
      />}
      {validationPanel === "history" && <SupabasePersonHistory
        language={language}
        entries={auditEntries}
        onClose={() => setValidationPanel(null)}
      />}
    </div>}
  </>;
}

function DemoPersonDetail({ id, language }: { id?: string; language: Language }) {
  const t = messages[language];
  const person = people.find((p) => p.id === id) ?? people[0];
  const personGender = normalizeGenderValue(person.sex);
  const [changeState, saveChangeState] = useChangeManagementState();
  const [panel, setPanel] = useState<"direct" | "correction" | "history" | null>(null);
  const [notice, setNotice] = useState("");
  const overrides = changeState.overrides[person.id] ?? {};
  const baseDirectValues: Partial<Record<DirectField, string>> = {
    phone: person.phone,
    whatsapp: person.phone,
    email: `${person.givenName.toLocaleLowerCase()}@pitikorana.demo`,
    city: person.residence,
    region: "Analamanga",
    country: "Madagasikara",
    activity: person.activity,
    employer: "",
    studies: "",
    training: "",
    experience: "",
    skills: person.skills.join(", "),
    shareableSkills: person.skills.join(", "),
    interests: person.interests.join(", "),
    needs: "",
    photo: "",
    photoVisibility: "verification_team",
    phoneVisibility: "taranaka",
    whatsappVisibility: "on_approved_request",
    emailVisibility: "on_approved_request",
    locationVisibility: "taranaka",
    preferredNotification: "WhatsApp",
    consent: person.consent,
  };
  const directValues = { ...baseDirectValues, ...overrides } as Partial<Record<DirectField, string>>;
  const sensitiveValues: Partial<Record<SensitiveField, string>> = {
    razambe: "RAZAFINIMANANA sy RAZAISOA",
    taranaka: person.taranaka,
    sampana: person.sampana,
    father: person.parents.split("&")[0]?.trim() ?? "",
    mother: person.parents.split("&")[1]?.trim() ?? "",
    spouse: person.spouse,
    child: "",
    sibling: "",
    removeParentChild: person.parents,
    removeSpouse: person.spouse,
    lifeStatus: person.consent === "Nodimandry" ? t.deceased : t.collectionActive,
    mergeDuplicates: person.duplicate ? t.possibleDuplicate : t.noDuplicate,
    splitMergedRecords: "",
    referenceRazambe: "RAZAFINIMANANA sy RAZAISOA",
    falimanjakaOrigin: person.residence,
    ...overrides,
  };
  const pendingRequests = changeState.requests.filter((request) => request.personId === person.id && request.status === "pending");
  const history = changeState.audit.filter((entry) => entry.personId === person.id);

  const saveDirect = (changes: Partial<Record<DirectField, string>>) => {
    saveChangeState(recordDirectChanges(changeState, person.id, directValues, changes, "RAKOTO Andry"));
    setPanel(null);
    setNotice(t.changesSaved);
  };
  const submitCorrection = (input: CorrectionInput) => {
    saveChangeState(submitCorrectionRequest(changeState, input));
    setPanel(null);
    setNotice(t.correctionReceived);
  };
  return (
    <>
      {notice && <div className="success-toast" role="status">✓ {notice}</div>}
      <section className="person-hero">
        <div className="profile-photo">{person.name.slice(0, 1)}</div>
        <div><span className="eyebrow">{t.personRecord.toUpperCase()} · {person.id}</span><h1>{person.name}</h1><p>{personGender === "male" ? t.male : personGender === "female" ? t.female : t.sexNotProvided} · {person.birth} · {directValues.city}</p><div className="badges"><Badge tone="blue">{personLabel(person.completion, t)}</Badge><Badge tone="orange">{personLabel(directValues.consent ?? person.consent, t)}</Badge><Badge tone={person.duplicate ? "red" : "green"}>{person.duplicate ? t.possibleDuplicate : t.noDuplicate}</Badge>{pendingRequests.length > 0 && <Badge tone="orange">{t.correctionPendingMention}</Badge>}</div></div>
        <div className="hero-actions record-actions"><button onClick={() => setPanel("direct")}>✎ {t.editPersonRecord}</button><button onClick={() => setPanel("correction")}>⇄ {t.proposeGenealogyCorrection}</button><button onClick={() => setPanel("history")}>◷ {t.viewChangeHistory}</button><button>{t.completeAction}</button><button className="primary">{t.addRelative}</button></div>
      </section>
      <div className="detail-grid">
        <section className="panel"><div className="panel-heading"><h2>{t.familyLinks}</h2><button onClick={() => setPanel("correction")}>{t.proposeCorrection}</button></div><dl><dt>{t.razambe}</dt><dd>{sensitiveValues.razambe}</dd><dt>{t.taranaka}</dt><dd>{sensitiveValues.taranaka}</dd><dt>{t.sampana}</dt><dd>{sensitiveValues.sampana} {pendingRequests.some((request) => request.field === "sampana") && <Badge tone="orange">{t.correctionPendingMention}</Badge>}</dd><dt>{t.parents}</dt><dd>{sensitiveValues.father} & {sensitiveValues.mother}</dd><dt>{t.spouse}</dt><dd>{sensitiveValues.spouse}</dd><dt>{t.calculatedGeneration}</dt><dd>{t.calculatedGenerationText} <Badge tone="blue">{t.calculated}</Badge></dd></dl></section>
        <section className="panel"><div className="panel-heading"><h2>{t.activitySkills}</h2><button onClick={() => setPanel("direct")}>{t.editSmall}</button></div><dl><dt>{t.work}</dt><dd>{directValues.activity || t.insufficientInformation}</dd><dt>{t.skills}</dt><dd>{directValues.skills || t.insufficientInformation}</dd><dt>{t.interests}</dt><dd>{directValues.interests || t.insufficientInformation}</dd></dl></section>
        <section className="panel"><div className="panel-heading"><h2>{t.contactsFilter}</h2><button onClick={() => setPanel("direct")}>{t.editSmall}</button></div><dl><dt>{t.phoneField}</dt><dd>{directValues.phone || "—"}</dd><dt>{t.whatsappField}</dt><dd>{directValues.whatsapp || "—"}</dd><dt>{t.emailField}</dt><dd>{directValues.email || "—"}</dd><dt>{t.cityField}</dt><dd>{directValues.city || "—"}</dd></dl></section>
        <section className="panel"><div className="panel-heading"><h2>{t.consentsTitle}</h2><button onClick={() => setPanel("direct")}>{t.editSmall}</button></div><div className="status-list"><p><Badge tone="green">{personLabel(directValues.consent ?? person.consent, t)}</Badge> {t.censusAgreement}</p><p><Badge tone="green">{t.yes}</Badge> {t.memberGenealogy}</p><p><Badge tone="gray">{t.no}</Badge> {t.publicPhoto}</p></div></section>
        <section className="panel"><div className="panel-heading"><h2>{t.historySources}</h2><button onClick={() => setPanel("history")}>{t.viewChangeHistory}</button></div><div className="timeline">{history.slice(0, 3).map((entry) => <p key={entry.id}><strong>{new Date(entry.createdAt).toLocaleString()} · {changeFieldLabel(entry.field, t)}</strong><small>{entry.actor} · {changeStatusLabel(entry.status, t)}</small></p>)}</div></section>
      </div>
      {panel && <div className="modal-backdrop change-backdrop" role="presentation">
        {panel === "direct" && <DirectEditPanel t={t} values={directValues} onSave={saveDirect} onClose={() => setPanel(null)} />}
        {panel === "correction" && <CorrectionRequestPanel t={t} personId={person.id} currentValues={sensitiveValues} onSubmit={submitCorrection} onClose={() => setPanel(null)} />}
        {panel === "history" && <HistoryPanel t={t} entries={history} onClose={() => setPanel(null)} />}
      </div>}
    </>
  );
}

void DemoPersonDetail;

type ReferenceTypeFilter = "" | ReferenceNode["type"];
type ReferenceStatusFilter = "" | ReferenceNode["status"];
type ConnectionFilter = "" | "with" | "without";
type ReferenceFeedback = "saved" | "correction" | "unauthorized" | "error" | null;

function ReferenceScreen({ language }: { language: Language }) {
  const t = messages[language];
  const [referenceState, saveReferenceState] = useReferenceState();
  const [open, setOpen] = useState<Record<string, boolean>>({ r1: true, t1: true });
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [typeFilter, setTypeFilter] = useState<ReferenceTypeFilter>("");
  const [statusFilter, setStatusFilter] = useState<ReferenceStatusFilter>("");
  const [connectionFilter, setConnectionFilter] = useState<ConnectionFilter>("");
  const [parentRazambeFilter, setParentRazambeFilter] = useState("");
  const [parentTaranakaFilter, setParentTaranakaFilter] = useState("");
  const [pendingOnly, setPendingOnly] = useState(false);
  const [loading, setLoading] = useState(false);
  const [sourceState, setSourceState] = useState<"loading" | "ready" | "error">("loading");
  const nodes = useMemo(
    () => sourceState === "ready" ? referenceState.nodes : [],
    [referenceState.nodes, sourceState],
  );
  const [peopleTotal, setPeopleTotal] = useState(0);
  const [feedback, setFeedback] = useState<ReferenceFeedback>(null);
  const [menuNode, setMenuNode] = useState<string | null>(null);
  const [proposalOpen, setProposalOpen] = useState(false);
  const [proposalType, setProposalType] = useState<ReferenceNode["type"]>("Razambe");
  const [proposalParent, setProposalParent] = useState("");
  const [actionDialog, setActionDialog] = useState<{ mode: "view" | "edit" | "alias" | "people" | "history"; nodeId: string } | null>(null);

  const reloadReferences = useCallback(async () => {
    setSourceState("loading");
    try {
      const [references, stats] = await Promise.all([
        getFamilyRepository().listReferenceNodes(),
        getCensusPersonRepository().getPeopleStats(),
      ]);
      saveReferenceState(createReferenceState(familyReferencesToTree(references)));
      setPeopleTotal(stats.total);
      setSourceState("ready");
    } catch {
      setSourceState("error");
    }
  }, [saveReferenceState]);

  useEffect(() => {
    const timer = window.setTimeout(() => void reloadReferences(), 0);
    return () => window.clearTimeout(timer);
  }, [reloadReferences]);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      setSearch(searchInput.trim().toLocaleLowerCase());
      setLoading(false);
    }, 180);
    return () => window.clearTimeout(timer);
  }, [searchInput, typeFilter, statusFilter, connectionFilter, pendingOnly]);

  const allNodes = useMemo(() => flattenReferences(nodes), [nodes]);
  const counts = useMemo(() => ({
    Razambe: allNodes.filter((node) => node.type === "Razambe").length,
    Taranaka: allNodes.filter((node) => node.type === "Taranaka").length,
    Sampana: allNodes.filter((node) => node.type === "Sampana").length,
    people: peopleTotal,
    pending: allNodes.filter((node) => node.status === "Mbola hohamarinina").length,
  }), [allNodes, peopleTotal]);

  const filteredNodes = useMemo(() => {
    const hasActiveFilter = Boolean(search || typeFilter || statusFilter || connectionFilter || pendingOnly || parentRazambeFilter || parentTaranakaFilter);
    if (!hasActiveFilter) return nodes;
    return allNodes.flatMap((node) => {
      const matchesSearch = !search || `${node.name} ${node.aliases}`.toLocaleLowerCase().includes(search);
      const matchesType = !typeFilter || node.type === typeFilter;
      const matchesStatus = !(pendingOnly || statusFilter) || node.status === (pendingOnly ? "Mbola hohamarinina" : statusFilter);
      const matchesConnection = !connectionFilter || (connectionFilter === "with" ? node.count > 0 : node.count === 0);
      const parent = allNodes.find((item) => item.id === node.parentId);
      const grandparent = parent ? allNodes.find((item) => item.id === parent.parentId) : undefined;
      const razambeId = node.type === "Razambe" ? node.id : parent?.type === "Razambe" ? parent.id : grandparent?.id;
      const taranakaId = node.type === "Taranaka" ? node.id : parent?.type === "Taranaka" ? parent.id : undefined;
      const matchesParent = (!parentRazambeFilter || razambeId === parentRazambeFilter)
        && (!parentTaranakaFilter || taranakaId === parentTaranakaFilter);
      return matchesSearch && matchesType && matchesStatus && matchesConnection && matchesParent ? [{ ...node, children: [] }] : [];
    });
  }, [nodes, allNodes, search, typeFilter, statusFilter, connectionFilter, pendingOnly, parentRazambeFilter, parentTaranakaFilter]);

  const setActionFeedback = (next: ReferenceFeedback) => {
    setFeedback(next);
    window.setTimeout(() => setFeedback(null), 2800);
  };

  const resetProposal = (type: ReferenceNode["type"] = "Razambe", parent = "") => {
    setProposalType(type);
    setProposalParent(parent);
    setFeedback(null);
  };

  const openProposal = (type: ReferenceNode["type"] = "Razambe", parent = "") => {
    resetProposal(type, parent);
    setProposalOpen(true);
  };

  const submitProposal = async (input: NewReferenceInput) => {
    try {
      await getFamilyRepository().proposeReferenceNode(input);
      await reloadReferences();
      if (input.parentId) setOpen((current) => ({ ...current, [input.parentId as string]: true }));
      setProposalOpen(false);
      setActionFeedback("saved");
    } catch {
      setActionFeedback("error");
    }
  };

  const handleRowAction = (action: string, node: ReferenceNode) => {
    setMenuNode(null);
    if (action === "child") {
      if (node.type === "Sampana") {
        setActionFeedback("unauthorized");
        return;
      }
      openProposal(node.type === "Razambe" ? "Taranaka" : "Sampana", node.id);
      return;
    }
    if (action === "pending") {
      try {
        void getFamilyRepository().markReferencePending(node.id)
          .then(reloadReferences)
          .then(() => setActionFeedback("saved"))
          .catch(() => setActionFeedback("unauthorized"));
      } catch {
        setActionFeedback("unauthorized");
      }
      return;
    }
    if (action === "view" || action === "edit" || action === "alias" || action === "people" || action === "history") {
      setActionDialog({ mode: action, nodeId: node.id });
    }
  };

  const saveReferenceEdit = (node: ReferenceNode, input: ReferenceEditInput) => {
    if (node.status === "Voamarina") {
      setActionDialog(null);
      setActionFeedback("correction");
      return;
    }
    void getFamilyRepository().updatePendingReferenceNode(node.id, input)
      .then(reloadReferences)
      .then(() => {
        setActionDialog(null);
        setActionFeedback("saved");
      })
      .catch(() => setActionFeedback("unauthorized"));
  };

  const saveAlias = (node: ReferenceNode, alias: string) => {
    if (node.status === "Voamarina") {
      setActionDialog(null);
      setActionFeedback("correction");
      return;
    }
    void getFamilyRepository().addReferenceAlias(node.id, alias)
      .then(reloadReferences)
      .then(() => {
        setActionDialog(null);
        setActionFeedback("saved");
      })
      .catch(() => setActionFeedback("unauthorized"));
  };

  const clearFilters = () => {
    setTypeFilter("");
    setStatusFilter("");
    setConnectionFilter("");
    setParentRazambeFilter("");
    setParentTaranakaFilter("");
    setPendingOnly(false);
  };

  return (
    <>
      <section className="page-heading"><div><span className="eyebrow">{t.referenceControlled.toUpperCase()}</span><h1>{t.reference}</h1><p>{t.referenceHelp}</p></div><button className="orange-button" onClick={() => openProposal()}>＋ {t.proposeNew}</button></section>
      {feedback && <div className={`reference-feedback ${feedback}`} role="status">{feedback === "saved" ? `✓ ${t.actionSaved}` : feedback === "correction" ? `✓ ${t.referenceCorrectionCreated}` : feedback === "unauthorized" ? `! ${t.actionUnauthorized}` : `! ${t.referenceError}`}</div>}
      <section className="stat-grid reference-stats">
        <button className={`stat-card green ${typeFilter === "Razambe" ? "selected" : ""}`} onClick={() => setTypeFilter(typeFilter === "Razambe" ? "" : "Razambe")}><span className="stat-icon">♧</span><div><strong>{counts.Razambe}</strong><small>{t.razambeRegistered}</small></div></button>
        <button className={`stat-card orange ${typeFilter === "Taranaka" ? "selected" : ""}`} onClick={() => setTypeFilter(typeFilter === "Taranaka" ? "" : "Taranaka")}><span className="stat-icon">♧</span><div><strong>{counts.Taranaka}</strong><small>{t.taranakaRegistered}</small></div></button>
        <button className={`stat-card blue ${typeFilter === "Sampana" ? "selected" : ""}`} onClick={() => setTypeFilter(typeFilter === "Sampana" ? "" : "Sampana")}><span className="stat-icon">♧</span><div><strong>{counts.Sampana}</strong><small>{t.sampanaRegistered}</small></div></button>
        <button className={`stat-card cyan ${connectionFilter === "with" ? "selected" : ""}`} onClick={() => setConnectionFilter(connectionFilter === "with" ? "" : "with")}><span className="stat-icon">●</span><div><strong>{counts.people}</strong><small>{t.peopleCounted}</small></div></button>
        <button className={`stat-card purple ${pendingOnly ? "selected" : ""}`} onClick={() => setPendingOnly(!pendingOnly)}><span className="stat-icon">?</span><div><strong>{counts.pending}</strong><small>{t.informationToVerify}</small></div></button>
      </section>
      <section className="panel">
        <div className="toolbar"><label className="searchbox">⌕<input value={searchInput} onChange={(event) => { setLoading(true); setSearchInput(event.target.value); }} placeholder={t.searchReference} /></label><button className={filtersOpen ? "active-filter" : ""} onClick={() => setFiltersOpen(!filtersOpen)}>☷ {t.filters}</button><label className="check-inline"><input type="checkbox" checked={pendingOnly} onChange={(event) => setPendingOnly(event.target.checked)} /> {t.pendingOnly}</label></div>
        {filtersOpen && <div className="reference-filter-panel">
          <label>{t.filterType}<select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value as ReferenceTypeFilter)}><option value="">{t.allTypes}</option><option>Razambe</option><option>Taranaka</option><option>Sampana</option></select></label>
          <label>{t.filterStatus}<select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value as ReferenceStatusFilter)}><option value="">{t.allStatuses}</option><option value="Voamarina">{t.verified}</option><option value="Mbola hohamarinina">{t.pendingReferenceStatus}</option></select></label>
          <label>{t.filterConnection}<select value={connectionFilter} onChange={(event) => setConnectionFilter(event.target.value as ConnectionFilter)}><option value="">{t.allConnections}</option><option value="with">{t.hasConnections}</option><option value="without">{t.hasNoConnections}</option></select></label>
          <label>{t.razambe}<select value={parentRazambeFilter} onChange={(event) => { setParentRazambeFilter(event.target.value); setParentTaranakaFilter(""); }}><option value="">{t.choose}</option>{allNodes.filter((node) => node.type === "Razambe").map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}</select></label>
          <label>{t.taranaka}<select value={parentTaranakaFilter} disabled={!parentRazambeFilter} onChange={(event) => setParentTaranakaFilter(event.target.value)}><option value="">{t.choose}</option>{allNodes.filter((node) => node.type === "Taranaka" && node.parentId === parentRazambeFilter).map((node) => <option key={node.id} value={node.id}>{node.name}</option>)}</select></label>
          <button onClick={clearFilters}>{t.clearFilters}</button>
        </div>}
        <div className="tree-table">
          <div className="tree-head"><span>{t.name}</span><span>{t.type}</span><span>{t.aliases}</span><span>{t.attachedPeople}</span><span>{t.informationToVerify}</span><span>{t.status}</span><span>{t.action}</span></div>
          {sourceState === "error" ? <div className="reference-state">! {t.referenceError} <button onClick={() => void reloadReferences()}>{t.retrySave}</button></div> :
            sourceState === "loading" || loading ? <div className="reference-state"><span className="spinner" />{t.loading}</div> :
            filteredNodes.length === 0 ? <div className="reference-state">{t.noResults}</div> :
            filteredNodes.map((node) => <TreeNode key={node.id} node={node} depth={0} open={open} setOpen={setOpen} language={language} menuNode={menuNode} setMenuNode={setMenuNode} onAction={handleRowAction} />)}
        </div>
      </section>
      {proposalOpen && <ReferenceProposalDialog language={language} initialType={proposalType} initialParent={proposalParent} availableReferences={allNodes} onClose={() => setProposalOpen(false)} onSave={submitProposal} />}
      {actionDialog && <ReferenceActionDialog
        language={language}
        mode={actionDialog.mode}
        node={allNodes.find((node) => node.id === actionDialog.nodeId) as ReferenceNode}
        state={referenceState}
        onClose={() => setActionDialog(null)}
        onEdit={saveReferenceEdit}
        onAlias={saveAlias}
      />}
    </>
  );
}

function referenceHistoryLabel(action: ReferenceHistoryAction, t: Record<string, string>) {
  const labels: Record<ReferenceHistoryAction, string> = {
    created: t.referenceCreatedAction,
    modified: t.referenceModifiedAction,
    alias_added: t.referenceAliasAction,
    parent_changed: t.referenceParentAction,
    status_changed: t.referenceStatusAction,
    correction_requested: t.referenceCorrectionAction,
  };
  return labels[action];
}

function ReferenceActionDialog({ language, mode, node, state, onClose, onEdit, onAlias }: {
  language: Language;
  mode: "view" | "edit" | "alias" | "people" | "history";
  node: ReferenceNode;
  state: ReferenceState;
  lockType?: boolean;
  onClose: () => void;
  onEdit: (node: ReferenceNode, input: ReferenceEditInput) => void;
  onAlias: (node: ReferenceNode, alias: string) => void;
}) {
  const t = messages[language];
  const [name, setName] = useState(node.name);
  const [aliases, setAliases] = useState(node.aliases);
  const [parentId, setParentId] = useState(node.parentId ?? "");
  const [source, setSource] = useState(node.source ?? "");
  const [confirmingPerson, setConfirmingPerson] = useState(node.confirmingPerson ?? "");
  const [note, setNote] = useState(node.note ?? "");
  const [newAlias, setNewAlias] = useState("");
  const [attached, setAttached] = useState<CensusPerson[]>([]);
  const [attachedState, setAttachedState] = useState<"idle" | "loading" | "ready" | "error">("idle");
  const allNodes = flattenReferences(state.nodes);
  const parentOptions = allNodes.filter((candidate) =>
    node.type === "Taranaka" ? candidate.type === "Razambe" :
    node.type === "Sampana" ? candidate.type === "Taranaka" : false);
  useEffect(() => {
    if (mode !== "people") return;
    let cancelled = false;
    const timer = window.setTimeout(() => {
      setAttachedState("loading");
      void getCensusPersonRepository().listPersonsByReference(node.type, node.id)
        .then((records) => {
          if (cancelled) return;
          setAttached(records);
          setAttachedState("ready");
        })
        .catch(() => {
          if (!cancelled) setAttachedState("error");
        });
    }, 0);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [mode, node.id, node.type]);
  const history = state.history.filter((entry) => entry.nodeId === node.id);
  const title =
    mode === "edit" ? t.referenceEditTitle :
    mode === "alias" ? t.referenceAliasTitle :
    mode === "people" ? t.referencePeopleTitle :
    mode === "history" ? t.referenceHistoryTitle :
    t.referenceDetails;
  return <div className="modal-backdrop" role="presentation">
    <section className="reference-modal" role="dialog" aria-modal="true" aria-labelledby="reference-action-title">
      <div className="panel-heading"><h2 id="reference-action-title">{title}</h2><button className="icon-button" aria-label={t.close} onClick={onClose}>×</button></div>
      {mode === "view" && <><dl className="reference-details"><dt>{t.name}</dt><dd>{node.name}</dd><dt>{t.type}</dt><dd>{node.type}</dd><dt>{t.aliases}</dt><dd>{node.aliases}</dd><dt>{t.status}</dt><dd>{personLabel(node.status, t)}</dd><dt>{t.referenceSource}</dt><dd>{node.source || "—"}</dd><dt>{t.referenceConfirmingPerson}</dt><dd>{node.confirmingPerson || "—"}</dd><dt>{t.referenceNote}</dt><dd>{node.note || "—"}</dd></dl>{node.type === "Taranaka" && <TaranakaReferentsBlock language={language} taranakaId={node.id} />}</>}
      {mode === "edit" && <>
        {node.status === "Voamarina" && <div className="consent-warning">{t.referenceCorrectionCreated}</div>}
        <div className="reference-form">
          <label>{t.name}<input value={name} onChange={(event) => setName(event.target.value)} /></label>
          <label>{t.aliases}<input value={aliases} onChange={(event) => setAliases(event.target.value)} /></label>
          {node.type !== "Razambe" && <label>{t.proposalParent}<select value={parentId} onChange={(event) => setParentId(event.target.value)}><option value="">{t.choose}</option>{parentOptions.map((parent) => <option value={parent.id} key={parent.id}>{parent.name}</option>)}</select></label>}
          <label>{t.referenceSource}<input value={source} onChange={(event) => setSource(event.target.value)} /></label>
          <label>{t.referenceConfirmingPerson}<input value={confirmingPerson} onChange={(event) => setConfirmingPerson(event.target.value)} /></label>
          <label>{t.referenceNote}<textarea value={note} onChange={(event) => setNote(event.target.value)} /></label>
        </div>
        <div className="form-actions"><button onClick={onClose}>{t.proposalCancel}</button><button className="primary" onClick={() => onEdit(node, { name, aliases, parentId: parentId || undefined, source, confirmingPerson, note })}>{t.saveChanges}</button></div>
      </>}
      {mode === "alias" && <><div className="reference-form single"><label>{t.proposalAlias}<input value={newAlias} onChange={(event) => setNewAlias(event.target.value)} /></label></div><div className="form-actions"><button onClick={onClose}>{t.proposalCancel}</button><button className="primary" disabled={!newAlias.trim()} onClick={() => onAlias(node, newAlias)}>{t.addAlias}</button></div></>}
      {mode === "people" && <div className="reference-dialog-list">
        {attachedState === "loading" ? <p>{t.databaseLoading}</p> :
          attachedState === "error" ? <p>! {t.referenceError}</p> :
          attached.length ? attached.map((person) => <article key={person.id}><strong>{person.familyName} {person.givenName}</strong><small>{person.taranakaName || "\u2014"} · {person.sampanaName || "\u2014"}</small></article>) :
          <p>{t.noAttachedPeople}</p>}
      </div>}
      {mode === "history" && <div className="reference-dialog-list history">{history.length ? history.map((entry) => <article key={entry.id}><div><strong>{referenceHistoryLabel(entry.action, t)}</strong><time>{new Date(entry.createdAt).toLocaleString(language === "fr" ? "fr-FR" : "mg-MG")}</time></div><small>{entry.actor}</small><p>{entry.oldValue} → {entry.newValue}</p></article>) : <p>{t.noHistory}</p>}</div>}
      {(mode === "view" || mode === "people" || mode === "history") && <div className="form-actions"><button onClick={onClose}>{t.close}</button></div>}
    </section>
  </div>;
}

function TreeNode({ node, depth, open, setOpen, language, menuNode, setMenuNode, onAction }: {
  node: ReferenceNode;
  depth: number;
  open: Record<string, boolean>;
  setOpen: React.Dispatch<React.SetStateAction<Record<string, boolean>>>;
  language: Language;
  menuNode: string | null;
  setMenuNode: React.Dispatch<React.SetStateAction<string | null>>;
  onAction: (action: string, node: ReferenceNode) => void;
}) {
  const t = messages[language];
  return <>
    <div className="tree-row" style={{ "--depth": depth } as React.CSSProperties}>
      <span className="tree-name"><button aria-label={`${open[node.id] ? "−" : "+"} ${node.name}`} disabled={!node.children.length} onClick={() => setOpen((value) => ({ ...value, [node.id]: !value[node.id] }))}>{node.children.length ? (open[node.id] ? "⌄" : "›") : "·"}</button><strong>{node.name}</strong></span>
      <span><Badge tone={node.type === "Razambe" ? "green" : node.type === "Taranaka" ? "orange" : "blue"}>{node.type}</Badge></span>
      <span>{node.aliases}</span><span>{node.count}</span><span>{node.status === "Voamarina" ? 0 : 1}</span>
      <span><Badge tone={node.status === "Voamarina" ? "green" : "orange"}>{personLabel(node.status, t)}</Badge></span>
      <span className="row-menu-wrap"><button className="icon-button" aria-label={`${t.rowActions} ${node.name}`} onClick={() => setMenuNode(menuNode === node.id ? null : node.id)}>⋯</button>
        {menuNode === node.id && <div className="row-action-menu">
          <button onClick={() => onAction("view", node)}>{t.viewRecord}</button>
          <button onClick={() => onAction("edit", node)}>{t.editRecord}</button>
          <button onClick={() => onAction("alias", node)}>{t.addAlias}</button>
          <button onClick={() => onAction("child", node)}>{t.addChild}</button>
          <button onClick={() => onAction("pending", node)}>{t.markToVerify}</button>
          <button onClick={() => onAction("people", node)}>{t.viewAttachedPeople}</button>
          <button onClick={() => onAction("history", node)}>{t.referenceHistory}</button>
        </div>}
      </span>
    </div>
    {open[node.id] && node.children.map((child) => <TreeNode key={child.id} node={child} depth={depth + 1} open={open} setOpen={setOpen} language={language} menuNode={menuNode} setMenuNode={setMenuNode} onAction={onAction} />)}
  </>;
}

function ValidationScreen({ language }: { language: Language }) {
  return <ValidationWorkspace language={language} />;
}

function ValidationScreenLegacy({ language }: { language: Language }) {
  const t = messages[language];
  const [selected, setSelected] = useState(people[2]);
  const [submittedPerson, setSubmittedPerson] = useState<Person | null>(null);
  const [recordStatuses, setRecordStatuses] = useState<Record<string, Person["validation"]>>({});
  const [mode, setMode] = useState<"records" | "corrections">("records");
  const [changeState, saveChangeState] = useChangeManagementState();
  const [selectedRequestId, setSelectedRequestId] = useState(changeState.requests[0]?.id ?? "");
  const [notice, setNotice] = useState("");
  const selectedRequest = changeState.requests.find((request) => request.id === selectedRequestId) ?? changeState.requests[0];
  useEffect(() => {
    const timer = window.setTimeout(() => {
      if (window.sessionStorage.getItem("pitik-new-person-validation-status") !== "pending") return;
      const saved = window.sessionStorage.getItem(PERSON_DRAFT_KEY);
      if (!saved) return;
      try {
        const draft = JSON.parse(saved) as { values?: Record<string, string> };
        const values = draft.values ?? {};
        const referenceSaved = window.sessionStorage.getItem(REFERENCE_STATE_KEY);
        const references = referenceSaved ? flattenReferences((JSON.parse(referenceSaved) as ReferenceState).nodes) : [];
        const referenceName = (id: string) => references.find((node) => node.id === id)?.name ?? t.pendingReferenceStatus;
        const person: Person = {
          id: "draft-new-person",
          name: [values.familyName, values.givenName].filter(Boolean).join(" ") || t.personRecordDraft,
          familyName: values.familyName ?? "",
          givenName: values.givenName ?? "",
          usageName: values.usageName ?? "",
          aliases: [],
          phone: values.phone ?? "",
          sex: values.sex === "male" ? "Lahy" : "Vavy",
          birth: values.birthDate || values.birthYear || "—",
          parents: [values["genealogy-0"], values["genealogy-1"]].filter(Boolean).join(" & ") || t.pendingValidation,
          spouse: values["genealogy-6"] || "—",
          taranaka: referenceName(values.taranaka),
          sampana: referenceName(values.sampana),
          residence: values.city || t.pendingValidation,
          agent: "RAKOTO Andry",
          time: new Intl.DateTimeFormat("fr-FR", { hour: "2-digit", minute: "2-digit", hour12: false }).format(new Date()),
          consent: "Miandry fanekena",
          completion: "Tsy feno",
          validation: "Miandry fanamarinana",
          duplicate: false,
          activity: "",
          skills: [],
          interests: [],
        };
        setSubmittedPerson(person);
        setSelected(person);
      } catch {
        setSubmittedPerson(null);
      }
    }, 0);
    return () => window.clearTimeout(timer);
  }, [t.pendingReferenceStatus, t.pendingValidation, t.personRecordDraft]);
  const validationPeople = submittedPerson ? [submittedPerson, ...people.slice(1)] : people.slice(1);
  const decideRecord = (status: Person["validation"]) => {
    setRecordStatuses((current) => ({ ...current, [selected.id]: status }));
    setSelected((current) => ({ ...current, validation: status }));
    if (selected.id === "draft-new-person") window.sessionStorage.setItem("pitik-new-person-validation-status", status === "Voamarina" ? "validated" : "pending");
    setNotice(t.recordDecisionSaved);
  };
  const decide = (decision: "validated" | "rejected" | "clarification" | "conflict", note: string) => {
    if (!selectedRequest) return;
    try {
      const next = decideCorrectionRequest(changeState, selectedRequest.id, decision, note, "ANDRIAMIH Aina");
      saveChangeState(next);
      setNotice(t.correctionDecisionSaved);
    } catch {
      setNotice(t.decisionNoteRequired);
    }
  };
  return (
    <>
      <section className="page-heading"><div><span className="eyebrow">{t.validationRole.toUpperCase()}</span><h1>{t.validation}</h1><p>{t.validationHelp}</p></div><div className="validation-tabs"><button className={mode === "records" ? "primary" : ""} onClick={() => setMode("records")}>{t.validationQueue}</button><button className={mode === "corrections" ? "primary" : ""} onClick={() => setMode("corrections")}>{t.correctionRequests}</button></div></section>
      {notice && <div className={notice === t.decisionNoteRequired ? "reference-feedback error" : "success-toast"} role="status">{notice}</div>}
      {mode === "records" ? <div className="validation-layout">
          <section className="panel queue"><div className="panel-heading"><h2>{t.validationQueue}</h2></div>{validationPeople.map((person) => <button key={person.id} className={selected.id === person.id ? "queue-item active" : "queue-item"} onClick={() => setSelected({ ...person, validation: recordStatuses[person.id] ?? person.validation })}><span className="mini-avatar">{person.name.slice(0, 1)}</span><span><strong>{person.name}</strong><small>{personLabel(recordStatuses[person.id] ?? person.validation, t)}</small></span><Badge tone={person.duplicate ? "red" : "orange"}>{person.duplicate ? t.duplicate : t.familyCheck}</Badge></button>)}</section>
          <section className="panel compare"><div className="panel-heading"><div><span className="eyebrow">{t.proposedRecord.toUpperCase()}</span><h2>{selected.name}</h2></div><Badge tone="red">{t.comparisonRequired}</Badge></div>
            <div className="compare-grid"><div><h3>{t.proposedInformation}</h3><dl><dt>{t.birth}</dt><dd>{selected.birth}</dd><dt>{t.parents}</dt><dd>{selected.parents}</dd><dt>{t.sampana}</dt><dd>{selected.sampana}</dd></dl></div><div><h3>{t.similarRecord}</h3><dl><dt>{t.birth}</dt><dd>1991</dd><dt>{t.parents}</dt><dd>{t.pendingValidation}</dd><dt>{t.sampana}</dt><dd>HONORÉ sy Fara</dd></dl></div></div>
            <label>{t.decisionNote}<textarea placeholder={t.decisionPlaceholder} /></label>
            <div className="form-actions"><button onClick={() => decideRecord("Miandry fanamarinana")}>{t.requestClarification}</button><button className="danger" onClick={() => decideRecord("Misy fifanoherana")}>{t.reportConflict}</button><button className="primary" onClick={() => decideRecord("Voamarina")}>{t.validateRecord}</button></div>
          </section>
        </div> :
        <div className="validation-layout">
          <section className="panel queue"><div className="panel-heading"><h2>{t.correctionRequests}</h2></div>{changeState.requests.map((request) => <button key={request.id} className={selectedRequest?.id === request.id ? "queue-item active" : "queue-item"} onClick={() => setSelectedRequestId(request.id)}><span className="mini-avatar">⇄</span><span><strong>{people.find((person) => person.id === request.personId)?.name ?? request.personId}</strong><small>{changeFieldLabel(request.field, t)}</small></span><Badge tone={request.status === "validated" ? "green" : request.status === "pending" ? "orange" : "red"}>{changeStatusLabel(request.status, t)}</Badge></button>)}</section>
          {selectedRequest ? <CorrectionValidationPanel t={t} request={selectedRequest} onDecision={decide} /> : <section className="panel empty">{t.noResults}</section>}
        </div>}
    </>
  );
}

void ValidationScreenLegacy;

function AdminScreen({ language }: { language: Language }) {
  return <div className="admin-sections">
    <AccessManagementPanel language={language} />
    <CommunityFunctionsAdminScreen language={language} />
    <NeedsAdminSummary language={language} />
  </div>;
}

function LegacyExportScreen({ language }: { language: Language }) {
  const t = messages[language];
  const [done, setDone] = useState(false);
  const exportCsv = () => {
    const headers = language === "mg"
      ? ["famantarana","anarana","velona_nodimandry","razambe","taranaka","sampana","ray_reny","vady","telefaonina","whatsapp","email","toeram_ponenana","asa","fahaiza_manao","zavatra_mahaliana","fanekena","fahafenoana","fanamarinana","doublon","agent","daty_ora","loharano"]
      : ["identifiant","identité","vivant_décédé","razambe","taranaka","sampana","parents","conjoint","téléphone","whatsapp","email","résidence","activité","compétences","intérêts","consentement","complétude","validation","doublon","agent","date_heure","source"];
    const rows = people.map((p) => [p.id,p.name,personLabel(p.consent, t),"RAZAFINIMANANA sy RAZAISOA",p.taranaka,p.sampana,p.parents,p.spouse,"","","",p.residence,p.activity,p.skills.join("|"),p.interests.join("|"),personLabel(p.consent, t),personLabel(p.completion, t),personLabel(p.validation, t),personLabel(p.duplicate, t),p.agent,`2026-08-01 ${p.time}`,t.sourceDemo]);
    const csv = [headers, ...rows].map((row) => row.map((v) => `"${String(v).replaceAll('"', '""')}"`).join(",")).join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    link.download = "pitikorana-export-demo.csv";
    link.click();
    URL.revokeObjectURL(link.href);
    setDone(true);
  };
  return (
    <>
      <section className="page-heading"><div><span className="eyebrow">{t.exportControl.toUpperCase()}</span><h1>{t.export}</h1><p>{t.exportHelp}</p></div><button className="primary" onClick={exportCsv}>⇩ {t.exportCsv}</button></section>
      {done && <div className="success-toast">✓ {t.exportCreated}</div>}
      <div className="export-grid">
        <section className="panel export-summary"><div className="panel-heading"><h2>{t.exportState}</h2></div><div className="export-score"><strong>78%</strong><span>{t.readyWarnings}</span></div><p>{t.lastExport} : <strong>31/07/2026 · 18:42</strong></p><p>5 {t.recordCount} · 22 · UTF-8</p></section>
        <section className="panel"><div className="panel-heading"><h2>{t.beforeExport}</h2></div><div className="check-list"><p><Badge tone="orange">2</Badge><span>{t.unfinishedDrafts}</span><button>{t.view}</button></p><p><Badge tone="green">0</Badge><span>{t.photosNotLoaded}</span><button>{t.view}</button></p><p><Badge tone="red">1</Badge><span>{t.missingConsent}</span><button>{t.view}</button></p><p><Badge tone="green">0</Badge><span>{t.blockingErrors}</span><button>{t.view}</button></p></div></section>
      </div>
      <section className="panel"><div className="panel-heading"><h2>{t.exportContent}</h2><Badge tone="blue">{t.csvFormat}</Badge></div><p className="columns">{t.identity} · {t.razambe} · {t.taranaka} · {t.sampana} · {t.parents} · {t.spouse} · {t.phone} · {t.whatsapp} · {t.email} · {t.residence} · {t.activity} · {t.skills} · {t.interests} · {t.consentsTitle} · {t.status} · {t.agent} · {t.time}.</p></section>
    </>
  );
}

void LegacyExportScreen;

function ExportScreen({ language }: { language: Language }) {
  const t = messages[language];
  const [records, setRecords] = useState<CensusPerson[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error" | "unavailable">(
    isSupabaseConfigured ? "loading" : "unavailable",
  );
  const [lastExportAt, setLastExportAt] = useState<Date | null>(null);

  const load = useCallback(async () => {
    if (!isSupabaseConfigured) {
      setState("unavailable");
      return;
    }
    setState("loading");
    try {
      setRecords(await getCensusPersonRepository().listPersons());
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const exportCsv = () => {
    if (state !== "ready") return;
    const headers = language === "mg"
      ? ["famantarana", "anarana", "fanampin_anarana", "velona_nodimandry", "daty_nahaterahana", "taona_nahaterahana", "daty_nahafatesana", "taona_nahafatesana", "razambe", "taranaka", "sampana", "toeram_ponenana", "tanana", "faritra", "firenena", "asa", "fahaiza_manao", "zavatra_mahaliana", "sata", "noforonina", "nohavaozina"]
      : ["identifiant", "nom", "prénoms", "vivant_décédé", "date_naissance", "année_naissance", "date_décès", "année_décès", "razambe", "taranaka", "sampana", "adresse", "ville", "région", "pays", "activités", "compétences", "intérêts", "statut", "créé_le", "modifié_le"];
    const rows = records.map((person) => [
      person.id,
      person.familyName,
      person.givenName,
      person.lifeStatus,
      person.birthDate ?? "",
      person.birthYear ?? "",
      person.deathDate ?? "",
      person.deathYear ?? "",
      person.razambeName,
      person.taranakaName,
      person.sampanaName,
      person.currentAddress,
      person.currentCity,
      person.currentRegion,
      person.currentCountry,
      person.activityIds.join("|"),
      person.skillIds.join("|"),
      person.interestIds.join("|"),
      person.status,
      person.createdAt,
      person.updatedAt,
    ]);
    const csv = [headers, ...rows]
      .map((row) => row.map((value) => `"${String(value).replaceAll('"', '""')}"`).join(","))
      .join("\n");
    const link = document.createElement("a");
    link.href = URL.createObjectURL(new Blob(["\uFEFF" + csv], { type: "text/csv;charset=utf-8" }));
    link.download = `pitikorana-export-${new Date().toISOString().slice(0, 10)}.csv`;
    link.click();
    URL.revokeObjectURL(link.href);
    setLastExportAt(new Date());
  };

  if (state === "unavailable") return <section className="panel reference-state">! {t.databaseUnavailable}</section>;
  if (state === "loading") return <section className="panel reference-state"><span className="spinner" />{t.databaseLoading}</section>;
  if (state === "error") return <section className="panel reference-state">! {t.databaseSaveFailed} <button onClick={() => void load()}>{t.retrySave}</button></section>;

  const draftCount = records.filter((person) => person.status === "draft").length;
  const validatedCount = records.filter((person) => person.status === "validated").length;
  const readiness = records.length === 0 ? 0 : Math.round((validatedCount / records.length) * 100);
  return <>
    <section className="page-heading">
      <div><span className="eyebrow">{t.exportControl.toUpperCase()}</span><h1>{t.export}</h1><p>{t.exportHelp}</p></div>
      <button className="primary" onClick={exportCsv}>⇩ {t.exportCsv}</button>
    </section>
    {lastExportAt && <div className="success-toast">✓ {t.exportCreated}</div>}
    <div className="export-grid">
      <section className="panel export-summary">
        <div className="panel-heading"><h2>{t.exportState}</h2></div>
        <div className="export-score"><strong>{readiness}%</strong><span>{t.readyWarnings}</span></div>
        <p>{t.lastExport} : <strong>{lastExportAt ? lastExportAt.toLocaleString(language === "fr" ? "fr-FR" : "mg-MG") : "—"}</strong></p>
        <p>{records.length} {t.recordCount} · UTF-8</p>
      </section>
      <section className="panel">
        <div className="panel-heading"><h2>{t.beforeExport}</h2></div>
        <div className="check-list"><p><Badge tone={draftCount > 0 ? "orange" : "green"}>{draftCount}</Badge><span>{t.unfinishedDrafts}</span></p></div>
      </section>
    </div>
    <section className="panel"><div className="panel-heading"><h2>{t.exportContent}</h2><Badge tone="blue">{t.csvFormat}</Badge></div><p className="columns">{t.identity} · {t.razambe} · {t.taranaka} · {t.sampana} · {t.residence} · {t.activity} · {t.skills} · {t.interests} · {t.status}.</p></section>
  </>;
}
