"use client";

import { useI18n } from "@/lib/i18n";
import { HELP } from "@/lib/help";

/** Instructions and help. The text lives in lib/help.ts. */
export function Help() {
  const { t, lang } = useI18n();
  return (
    <section className="section">
      <h1>{t("help_title")}</h1>
      <p className="muted">{t("help_intro")}</p>
      <div className="help-grid">
        {HELP[lang].map((s) => (
          <article key={s.title} className="panel help-card">
            <h2 className="subtitle">{s.title}</h2>
            {s.paragraphs?.map((p, i) => (
              <p key={i} className="help-text">
                {p}
              </p>
            ))}
            {s.items && (
              <ul className="help-list">
                {s.items.map((it, i) => (
                  <li key={i}>{it}</li>
                ))}
              </ul>
            )}
          </article>
        ))}
      </div>
    </section>
  );
}
