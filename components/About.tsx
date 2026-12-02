"use client";

import { openUrl } from "@tauri-apps/plugin-opener";
import { useI18n } from "@/lib/i18n";
import { DEVELOPER } from "@/lib/developer";

function webAddress(url: string): string {
  return /^https?:\/\//i.test(url) ? url : `https://${url}`;
}

async function open(url: string) {
  try {
    await openUrl(url);
  } catch (e) {
    console.error("Could not open the link:", e);
  }
}

/** Read-only page with the developer's details (edit lib/developer.ts to change them). */
export function About() {
  const { t, lang } = useI18n();
  const d = DEVELOPER;
  const name = d.name[lang] || d.name.en;
  const intro = d.intro[lang] || d.intro.en;

  return (
    <section className="section">
      <h1>{t("about_title")}</h1>
      <div className="panel about-card">
        <h2 className="subtitle">{name}</h2>
        {intro && <p className="about-intro">{intro}</p>}

        <dl className="about-list">
          {d.phone && (
            <div className="about-row">
              <dt>{t("about_phone")}</dt>
              <dd dir="ltr">{d.phone}</dd>
            </div>
          )}
          {d.email && (
            <div className="about-row">
              <dt>{t("about_email")}</dt>
              <dd>
                <button type="button" className="link-btn accent" dir="ltr" onClick={() => open(`mailto:${d.email}`)}>
                  {d.email}
                </button>
              </dd>
            </div>
          )}
          {d.website && (
            <div className="about-row">
              <dt>{t("about_website")}</dt>
              <dd>
                <button type="button" className="link-btn accent" dir="ltr" onClick={() => open(webAddress(d.website))}>
                  {d.website}
                </button>
              </dd>
            </div>
          )}
          {d.github && (
            <div className="about-row">
              <dt>{t("about_github")}</dt>
              <dd>
                <button type="button" className="link-btn accent" dir="ltr" onClick={() => open(webAddress(d.github))}>
                  {d.github.replace(/^https?:\/\//, "")}
                </button>
              </dd>
            </div>
          )}
        </dl>

        <p className="muted small">{t("about_feedback")}</p>
      </div>
    </section>
  );
}
