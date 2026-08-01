"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { useAuthSession } from "../hooks/use-auth-session";
import {
  defaultRouteForRoles,
  maskContact,
  parseLoginIdentifier,
  passwordRuleErrors,
} from "../../src/lib/access-control";
import { getSupportRepository } from "../../src/lib/support-repository";
import { getAccessRepository, type AccessAccount } from "../../src/lib/access-repository";
import type { Language } from "../i18n";

const copy = {
  fr: {
    back: "Retour à la connexion",
    discover: "Retour à la découverte",
    titleChange: "Changer mon mot de passe",
    changeHelp: "Votre mot de passe provisoire doit être remplacé avant d’accéder aux espaces privés.",
    newPassword: "Nouveau mot de passe",
    confirm: "Confirmation",
    save: "Enregistrer mon nouveau mot de passe",
    rules: "10 caractères minimum, avec une minuscule, une majuscule et un chiffre.",
    mismatch: "Les deux mots de passe ne correspondent pas.",
    invalidPassword: "Le mot de passe ne respecte pas les règles indiquées.",
    updateFailed: "Le mot de passe n’a pas pu être enregistré. Réessayez.",
    resetTitle: "Définir un nouveau mot de passe",
    resetHelp: "Choisissez votre nouveau mot de passe après avoir ouvert le lien sécurisé reçu.",
    invalidLink: "Ce lien de récupération est invalide ou a expiré.",
    forgotTitle: "Mot de passe oublié",
    forgotHelp: "Utilisez l’e-mail du compte ou transmettez une demande manuelle si vous utilisez seulement un téléphone.",
    emailTab: "J’ai un e-mail",
    phoneTab: "Je n’ai pas d’e-mail",
    email: "E-mail",
    sendInstructions: "Envoyer les instructions",
    neutralEmail: "Si un compte correspond à ces informations, les instructions de récupération seront envoyées.",
    phone: "Numéro de téléphone",
    fullName: "Nom et prénoms",
    taranaka: "Taranaka si connue",
    preferred: "Moyen de contact préféré",
    sms: "SMS",
    whatsapp: "WhatsApp",
    sendManual: "Transmettre ma demande",
    invalidPhone: "Saisissez un numéro malgache complet et non ambigu.",
    manualSent: "Votre demande a été transmise. Après vérification de votre identité, un nouveau mot de passe provisoire vous sera communiqué.",
    manualFailed: "La demande n’a pas pu être transmise. Réessayez plus tard.",
    waitingTitle: "Votre accès est en attente de validation",
    waitingBody: "Votre fiche a bien été reçue. Un responsable la vérifie avant l’ouverture des accès réservés.",
    waitingCredentials: "Vos identifiants seront transmis après validation par le moyen de contact choisi.",
    contact: "Contact choisi",
    logout: "Se déconnecter",
    show: "Afficher le mot de passe",
    hide: "Masquer le mot de passe",
    adminTitle: "État administratif des accès",
    adminHelp: "Comptes associés, statuts et demandes validées restant à rattacher.",
    loading: "Chargement…",
    unavailable: "L’état des accès sera disponible après application de la migration locale préparée.",
    noAccount: "Demandes validées sans compte Auth",
    active: "Actifs",
    disabled: "Désactivés",
    pending: "En attente",
    temporary: "Mot de passe à changer",
    role: "Rôle",
    noPassword: "Aucun mot de passe n’est affiché ou stocké ici.",
  },
  mg: {
    back: "Hiverina amin’ny fidirana",
    discover: "Hiverina amin’ny fampahafantarana",
    titleChange: "Hanova ny tenimiafiko",
    changeHelp: "Tsy maintsy soloina ny tenimiafina vonjimaika alohan’ny hidirana amin’ny faritra voatokana.",
    newPassword: "Tenimiafina vaovao",
    confirm: "Fanamafisana",
    save: "Hitahiry ny tenimiafina vaovao",
    rules: "Litera 10 farafahakeliny, misy litera kely, litera lehibe ary isa.",
    mismatch: "Tsy mitovy ireo tenimiafina roa.",
    invalidPassword: "Tsy manaraka ny fepetra voalaza ny tenimiafina.",
    updateFailed: "Tsy voatahiry ny tenimiafina. Andramo indray.",
    resetTitle: "Hametraka tenimiafina vaovao",
    resetHelp: "Fidio ny tenimiafina vaovao rehefa nosokafana ny rohy azo antoka.",
    invalidLink: "Tsy manankery na lany daty ity rohy ity.",
    forgotTitle: "Tenimiafina hadino",
    forgotHelp: "Ampiasao ny e-mail na mandefasa fangatahana raha telefaonina ihany no ampiasainao.",
    emailTab: "Manana e-mail aho",
    phoneTab: "Tsy manana e-mail aho",
    email: "E-mail",
    sendInstructions: "Handefa ny toromarika",
    neutralEmail: "Raha misy kaonty mifanaraka amin’izany dia halefa ny toromarika famerenana.",
    phone: "Laharan-telefaonina",
    fullName: "Anarana sy fanampin’anarana",
    taranaka: "Taranaka raha fantatra",
    preferred: "Fomba hifandraisana tiana",
    sms: "SMS",
    whatsapp: "WhatsApp",
    sendManual: "Handefa ny fangatahana",
    invalidPhone: "Ampidiro ny laharana malagasy feno sy mazava.",
    manualSent: "Voaray ny fangatahanao. Rehefa voamarina ny maha-ianao anao dia homena tenimiafina vonjimaika ianao.",
    manualFailed: "Tsy afaka nalefa ny fangatahana. Andramo indray afaka kelikely.",
    waitingTitle: "Miandry fanamarinana ny fidiranao",
    waitingBody: "Voaray ny mombamomba anao. Hamarinin’ny tompon’andraikitra izany alohan’ny hanokafana ny faritra voatokana.",
    waitingCredentials: "Rehefa voamarina dia halefa amin’ny fomba nofidinao ny mombamomba fidirana.",
    contact: "Fifandraisana voafidy",
    logout: "Hivoaka",
    show: "Hampiseho ny tenimiafina",
    hide: "Hanafina ny tenimiafina",
    adminTitle: "Toetry ny fahazoan-dalana",
    adminHelp: "Kaonty mifamatotra, sata ary fangatahana voamarina mbola tsy manana kaonty.",
    loading: "Miandry…",
    unavailable: "Ho hita eto ny sata rehefa ampiharina ny migration eo an-toerana.",
    noAccount: "Fangatahana voamarina tsy mbola manana kaonty",
    active: "Miasa",
    disabled: "Nakatona",
    pending: "Miandry",
    temporary: "Tenimiafina mbola hovaina",
    role: "Andraikitra",
    noPassword: "Tsy misy tenimiafina aseho na tehirizina eto.",
  },
} as const;

// function usePublicLanguage() {
//   const [language, setLanguage] = useState<Language>("mg");
//   useEffect(() => {
//     const saved = window.localStorage.getItem("pitik-language");
//     if (saved === "fr" || saved === "mg") setLanguage(saved);
//   }, []);
//   const changeLanguage = (next: Language) => {
//     setLanguage(next);
//     window.localStorage.setItem("pitik-language", next);
//     document.documentElement.lang = next;
//   };
//   return { language, changeLanguage, t: copy[language] };
// }

function usePublicLanguage() {
  const [language, setLanguage] = useState<Language>("mg");

  useEffect(() => {
    const saved = window.localStorage.getItem("pitik-language");

    if (saved !== "fr" && saved !== "mg") {
      document.documentElement.lang = "mg";
      return;
    }

    const timer = window.setTimeout(() => {
      setLanguage(saved);
      document.documentElement.lang = saved;
    }, 0);

    return () => window.clearTimeout(timer);
  }, []);

  const changeLanguage = (next: Language) => {
    setLanguage(next);
    window.localStorage.setItem("pitik-language", next);
    document.documentElement.lang = next;
  };

  return { language, changeLanguage, t: copy[language] };
}

function PublicAccessHeader({ language, onLanguage }: { language: Language; onLanguage: (next: Language) => void }) {
  return <header className="access-public-header">
    <Link className="access-brand" href="/decouvrir"><span>✦</span><strong>PITIK’ORANA</strong></Link>
    <div className="language">
      <button className={language === "mg" ? "active" : ""} onClick={() => onLanguage("mg")}>MG</button>
      <span>|</span>
      <button className={language === "fr" ? "active" : ""} onClick={() => onLanguage("fr")}>FR</button>
    </div>
  </header>;
}

function PasswordFields({ password, confirmation, onPassword, onConfirmation, language }: {
  password: string; confirmation: string; onPassword: (value: string) => void;
  onConfirmation: (value: string) => void; language: Language;
}) {
  const [visible, setVisible] = useState(false);
  const t = copy[language];
  return <>
    <label>{t.newPassword}<span className="access-password-field"><input type={visible ? "text" : "password"} autoComplete="new-password" value={password} onChange={(event) => onPassword(event.target.value)} required /><button type="button" aria-label={visible ? t.hide : t.show} onClick={() => setVisible((current) => !current)}>{visible ? "◉" : "◎"}</button></span></label>
    <label>{t.confirm}<input type={visible ? "text" : "password"} autoComplete="new-password" value={confirmation} onChange={(event) => onConfirmation(event.target.value)} required /></label>
    <p className="access-rules">{t.rules}</p>
  </>;
}

export function RequiredPasswordChangePage() {
  const router = useRouter();
  const auth = useAuthSession();
  const { language, changeLanguage, t } = usePublicLanguage();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (auth.status === "anonymous") router.replace("/connexion");
    if (auth.status === "pending") router.replace("/attente-validation");
    if (auth.status === "authenticated" && !auth.profile?.mustChangePassword) {
      router.replace(defaultRouteForRoles(auth.roles));
    }
  }, [auth.profile?.mustChangePassword, auth.roles, auth.status, router]);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (password !== confirmation) return setFeedback(t.mismatch);
    if (passwordRuleErrors(password).length) return setFeedback(t.invalidPassword);
    setBusy(true);
    setFeedback("");
    const completed = await auth.changeRequiredPassword(password);
    if (completed !== "completed") { setBusy(false); return setFeedback(t.updateFailed); }
    const next = await auth.refresh();
    router.replace(defaultRouteForRoles(next.roles));
  };

  return <main className="access-public-page">
    <PublicAccessHeader language={language} onLanguage={changeLanguage} />
    <section className="access-card"><Link href="/connexion">← {t.back}</Link><h1>{t.titleChange}</h1><p>{t.changeHelp}</p>
      <form onSubmit={(event) => void submit(event)}><PasswordFields {...{ password, confirmation, language }} onPassword={setPassword} onConfirmation={setConfirmation} />
        {feedback && <div className="access-feedback" role="alert">{feedback}</div>}
        <button className="primary wide" disabled={busy}>{t.save}</button>
      </form>
    </section>
  </main>;
}

export function ResetPasswordPage() {
  const router = useRouter();
  const auth = useAuthSession();
  const { language, changeLanguage, t } = usePublicLanguage();
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [feedback, setFeedback] = useState("");
  const [done, setDone] = useState(false);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!auth.session) return setFeedback(t.invalidLink);
    if (password !== confirmation) return setFeedback(t.mismatch);
    if (passwordRuleErrors(password).length) return setFeedback(t.invalidPassword);
    const result = auth.profile?.mustChangePassword
      ? await auth.changeRequiredPassword(password)
      : await auth.updatePassword(password);
    if (result !== "updated" && result !== "completed") return setFeedback(t.updateFailed);
    setDone(true);
    await auth.signOut();
    window.setTimeout(() => router.replace("/connexion"), 800);
  };

  return <main className="access-public-page"><PublicAccessHeader language={language} onLanguage={changeLanguage} />
    <section className="access-card"><Link href="/connexion">← {t.back}</Link><h1>{t.resetTitle}</h1><p>{t.resetHelp}</p>
      <form onSubmit={(event) => void submit(event)}><PasswordFields {...{ password, confirmation, language }} onPassword={setPassword} onConfirmation={setConfirmation} />
        {feedback && <div className="access-feedback" role="alert">{feedback}</div>}
        {done && <div className="access-success" role="status">✓</div>}
        <button className="primary wide">{t.save}</button>
      </form>
    </section>
  </main>;
}

export function ForgotPasswordPage() {
  const { language, changeLanguage, t } = usePublicLanguage();
  const auth = useAuthSession();
  const [mode, setMode] = useState<"email" | "phone">("email");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [fullName, setFullName] = useState("");
  const [taranaka, setTaranaka] = useState("");
  const [preferred, setPreferred] = useState<"sms" | "whatsapp">("sms");
  const [feedback, setFeedback] = useState("");
  const [busy, setBusy] = useState(false);

  const submitEmail = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault(); setBusy(true); await auth.resetPassword(email.trim()); setBusy(false); setFeedback(t.neutralEmail);
  };
  const submitPhone = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const parsed = parseLoginIdentifier(phone);
    if (!parsed || parsed.kind !== "phone") return setFeedback(t.invalidPhone);
    setBusy(true); setFeedback("");
    try {
      await getSupportRepository().submitPublicRequest({
        requesterName: fullName.trim(), phone: parsed.value, email: "", facebook: "",
        preferredChannel: preferred === "whatsapp" ? "whatsapp" : "phone",
        subject: "connection_problem",
        message: `[RECUPERATION_SANS_EMAIL] Taranaka: ${taranaka.trim() || "non renseignée"}. Canal souhaité: ${preferred}. Vérification manuelle requise.`,
      });
      setFeedback(t.manualSent);
    } catch { setFeedback(t.manualFailed); }
    finally { setBusy(false); }
  };

  return <main className="access-public-page"><PublicAccessHeader language={language} onLanguage={changeLanguage} />
    <section className="access-card access-card-wide"><Link href="/connexion">← {t.back}</Link><h1>{t.forgotTitle}</h1><p>{t.forgotHelp}</p>
      <div className="access-tabs"><button className={mode === "email" ? "active" : ""} onClick={() => { setMode("email"); setFeedback(""); }}>{t.emailTab}</button><button className={mode === "phone" ? "active" : ""} onClick={() => { setMode("phone"); setFeedback(""); }}>{t.phoneTab}</button></div>
      {mode === "email" ? <form onSubmit={(event) => void submitEmail(event)}><label>{t.email}<input type="email" autoComplete="email" value={email} onChange={(event) => setEmail(event.target.value)} required /></label><button className="primary wide" disabled={busy}>{t.sendInstructions}</button></form>
      : <form onSubmit={(event) => void submitPhone(event)}><div className="access-form-grid"><label>{t.phone}<input inputMode="tel" autoComplete="tel" value={phone} onChange={(event) => setPhone(event.target.value)} required /></label><label>{t.fullName}<input autoComplete="name" value={fullName} onChange={(event) => setFullName(event.target.value)} required /></label><label>{t.taranaka}<input value={taranaka} onChange={(event) => setTaranaka(event.target.value)} /></label><label>{t.preferred}<select value={preferred} onChange={(event) => setPreferred(event.target.value as "sms" | "whatsapp")}><option value="sms">{t.sms}</option><option value="whatsapp">{t.whatsapp}</option></select></label></div><button className="primary wide" disabled={busy}>{t.sendManual}</button></form>}
      {feedback && <div className="access-feedback" role="status">{feedback}</div>}
    </section>
  </main>;
}

export function PendingAccessPage() {
  const router = useRouter();
  const auth = useAuthSession();
  const { language, changeLanguage, t } = usePublicLanguage();
  const contact = useMemo(() => {
    const user = auth.session?.user;
    const preferred = auth.profile?.preferredContactChannel;
    return maskContact(preferred === "email" ? user?.email : user?.phone ?? user?.email);
  }, [auth.profile?.preferredContactChannel, auth.session?.user]);
  useEffect(() => {
    if (auth.status === "authenticated") {
      router.replace(auth.profile?.mustChangePassword ? "/changer-mot-de-passe" : defaultRouteForRoles(auth.roles));
    }
    if (auth.status === "inactive" || auth.status === "unauthorized") router.replace("/connexion");
  }, [auth.profile?.mustChangePassword, auth.roles, auth.status, router]);
  const logout = async () => { await auth.signOut(); router.replace("/connexion"); };
  return <main className="access-public-page"><PublicAccessHeader language={language} onLanguage={changeLanguage} />
    <section className="access-card access-waiting"><span className="access-waiting-icon">⌛</span><h1>{t.waitingTitle}</h1><p>{t.waitingBody}</p><p>{t.waitingCredentials}</p><div className="access-contact-hint"><strong>{t.contact}</strong><span>{contact}</span></div><div className="access-actions"><Link className="primary" href="/decouvrir">{t.discover}</Link>{auth.session && <button onClick={() => void logout()}>{t.logout}</button>}</div></section>
  </main>;
}

export function AccessManagementPanel({ language }: { language: Language }) {
  const t = copy[language];
  const [accounts, setAccounts] = useState<AccessAccount[]>([]);
  const [withoutAccount, setWithoutAccount] = useState(0);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  useEffect(() => {
    let active = true;
    void getAccessRepository().listOverview().then((result) => {
      if (!active) return;
      setAccounts(result.accounts); setWithoutAccount(result.validatedWithoutAccount.length); setState("ready");
    }).catch(() => { if (active) setState("error"); });
    return () => { active = false; };
  }, []);
  const count = (status: "active" | "pending" | "disabled") => accounts.filter((account) => account.accessStatus === status).length;
  return <section className="panel access-admin-panel"><div className="panel-heading"><div><h2>{t.adminTitle}</h2><p>{t.adminHelp}</p></div></div>
    {state === "loading" && <p>{t.loading}</p>}{state === "error" && <p>{t.unavailable}</p>}
    {state === "ready" && <><div className="access-admin-stats"><span><strong>{count("active")}</strong>{t.active}</span><span><strong>{count("pending")}</strong>{t.pending}</span><span><strong>{count("disabled")}</strong>{t.disabled}</span><span><strong>{accounts.filter((account) => account.mustChangePassword).length}</strong>{t.temporary}</span><span><strong>{withoutAccount}</strong>{t.noAccount}</span></div>
      <div className="access-account-list">{accounts.map((account) => <article key={account.id}><div><strong>{account.displayName}</strong><small>{account.id}</small></div><span className={`badge ${account.accessStatus === "active" ? "green" : account.accessStatus === "pending" ? "orange" : "red"}`}>{t[account.accessStatus]}</span><span>{t.role}: {account.roles.join(", ") || "—"}</span>{account.mustChangePassword && <span className="badge orange">{t.temporary}</span>}</article>)}</div><small>{t.noPassword}</small></>}
  </section>;
}
