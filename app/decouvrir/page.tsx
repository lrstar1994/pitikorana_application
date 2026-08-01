"use client";

import Image from "next/image";
import { useEffect, useState } from "react";
import { messages, type Language } from "../i18n";

const availableFeatures = [
  { icon: "♧", title: "loginFeatureGenealogy", description: "discoverGenealogyDescription" },
  { icon: "●", title: "loginFeatureNews", description: "discoverNewsDescription" },
  { icon: "◆", title: "loginFeatureSkills", description: "discoverSkillsDescription" },
  { icon: "▦", title: "loginFeatureProjects", description: "discoverProjectsDescription" },
  { icon: "♙", title: "loginFeatureParticipation", description: "discoverParticipationDescription" },
] as const;

const upcomingFeatures = [
  { icon: "◫", label: "discoverUpcomingAgenda" },
  { icon: "◎", label: "discoverUpcomingDirectory" },
  { icon: "✉", label: "discoverUpcomingMessaging" },
  { icon: "▥", label: "discoverUpcomingReports" },
  { icon: "✦", label: "discoverUpcomingMore" },
] as const;

const communityCounters = [
  { icon: "♣", label: "Razambe", tone: "green" },
  { icon: "♧", label: "Taranaka", tone: "purple" },
  { icon: "◇", label: "Sampana", tone: "orange" },
  { icon: "●", label: "Mpikambana", tone: "blue" },
] as const;

export default function DiscoverPage() {
  const [language, setLanguage] = useState<Language>("mg");
  const t = messages[language];

  useEffect(() => {
    const timer = window.setTimeout(() => {
      const saved = window.localStorage.getItem("pitik-language");
      if (saved === "mg" || saved === "fr") setLanguage(saved);
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  const changeLanguage = (next: Language) => {
    setLanguage(next);
    window.localStorage.setItem("pitik-language", next);
    document.documentElement.lang = next;
  };

  return (
    <main className="discover-page">
      <header className="discover-hero">
        <div className="discover-topbar">
          <a className="discover-back" href="/connexion">← {t.discoverBackHome}</a>
          <div className="language discover-language" aria-label={t.language}>
            <button type="button" className={language === "mg" ? "active" : ""} onClick={() => changeLanguage("mg")}>MG</button>
            <span>|</span>
            <button type="button" className={language === "fr" ? "active" : ""} onClick={() => changeLanguage("fr")}>FR</button>
          </div>
        </div>

        <div className="discover-official-banner">
          <Image
            src="/fjkm-falimanjaka-banner.jpg"
            alt={t.discoverOfficialBannerAlt}
            width={1023}
            height={239}
            priority
            unoptimized
          />
        </div>

        <div className="discover-hero-grid">
          <div className="discover-introduction">
            <Image
              className="discover-brand-banner"
              src="/pitikorana-brand-banner.jpg"
              alt={`${t.appName} — ${t.loginSlogan}`}
              width={576}
              height={117}
              priority
              unoptimized
            />
            <h1>{t.discoverTitle}</h1>
            <p>{t.discoverIntroduction}</p>
          </div>
          <div className="discover-family-frame">
            <Image
              src="/pitikorana-family-portrait.png"
              alt={t.discoverFamilyAlt}
              width={1024}
              height={1536}
              priority
              unoptimized
            />
          </div>
        </div>
      </header>

      <div className="discover-content">
        <section className="discover-section" aria-labelledby="available-title">
          <div className="discover-section-heading">
            <span>{t.discoverAvailableEyebrow}</span>
            <h2 id="available-title">{t.discoverAvailableTitle}</h2>
          </div>
          <div className="discover-feature-grid">
            {availableFeatures.map((feature) => (
              <article className="discover-feature-card" key={feature.title}>
                <span className="discover-feature-icon" aria-hidden="true">{feature.icon}</span>
                <h3>{t[feature.title]}</h3>
                <p>{t[feature.description]}</p>
              </article>
            ))}
          </div>
        </section>

        <section className="discover-section discover-upcoming" aria-labelledby="upcoming-title">
          <div className="discover-section-heading">
            <span>{t.discoverUpcomingEyebrow}</span>
            <h2 id="upcoming-title">{t.discoverUpcomingTitle}</h2>
          </div>
          <div className="discover-upcoming-grid">
            {upcomingFeatures.map((feature) => (
              <article key={feature.label}>
                <span aria-hidden="true">{feature.icon}</span>
                <strong>{t[feature.label]}</strong>
              </article>
            ))}
          </div>
        </section>

        <section className="discover-section" aria-labelledby="community-title">
          <div className="discover-section-heading">
            <span>{t.discoverCommunityEyebrow}</span>
            <h2 id="community-title">{t.discoverCommunityTitle}</h2>
          </div>
          <div className="discover-counter-grid">
            {communityCounters.map((counter) => (
              <article key={counter.label}>
                <span className={`discover-counter-icon ${counter.tone}`} aria-hidden="true">{counter.icon}</span>
                <div><strong>{counter.label}</strong><small>{t.discoverUpdating}</small></div>
              </article>
            ))}
          </div>
        </section>

        <section className="discover-section" aria-labelledby="razambe-title">
          <div className="discover-section-heading">
            <span>{t.discoverRazambeEyebrow}</span>
            <h2 id="razambe-title">{t.discoverRazambeTitle}</h2>
          </div>
          <div className="discover-razambe-empty">
            <span aria-hidden="true">♧</span>
            <p>{t.discoverRazambeUnavailable}</p>
          </div>
        </section>

        <section className="discover-signup" aria-labelledby="signup-title">
          <span className="discover-signup-icon" aria-hidden="true">♣</span>
          <div>
            <h2 id="signup-title">{t.discoverSignupTitle}</h2>
            <p>{t.discoverSignupText}</p>
          </div>
          <a className="discover-signup-button" href="/demande-inscription">
            <span>{t.discoverSignupButton}</span><b aria-hidden="true">→</b>
          </a>
          <small>♢ {t.discoverSignupNotice}</small>
        </section>
      </div>

      <footer className="discover-footer">
        <strong>{t.appName}</strong><span>•</span><em>{t.loginSlogan}</em>
      </footer>
    </main>
  );
}