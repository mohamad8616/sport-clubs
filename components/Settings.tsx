"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, Lang } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { applyTheme, isTheme, THEMES, THEME_SWATCH, Theme } from "@/lib/theme";
import { useAction, useErrorText } from "./common";
import { Prices } from "./Prices";
import { BackupPanel } from "./BackupPanel";
import { ServicesPanel } from "./ServicesPanel";

export function Settings({
  manager,
  clubName,
  onClubName,
  onRestored,
}: {
  manager: boolean;
  clubName: string;
  onClubName: (name: string) => void;
  onRestored: () => void;
}) {
  const { t, lang, setLang } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const [theme, setThemeState] = useState<Theme>("dark");
  const [name, setName] = useState(clubName);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .getTheme()
      .then((th) => setThemeState(isTheme(th) ? th : "dark"))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setName(clubName);
  }, [clubName]);

  async function saveName(e: FormEvent) {
    e.preventDefault();
    const ok = await run(() => api.updateClubName(name.trim()), "toast_club_saved");
    if (ok) onClubName(name.trim());
  }

  async function chooseTheme(th: Theme) {
    const ok = await run(() => api.setTheme(th), "toast_theme_changed");
    if (ok) {
      setThemeState(th);
      applyTheme(th);
    }
  }

  async function chooseLang(l: Lang) {
    const ok = await run(() => api.setLanguage(l), "toast_language_changed");
    if (ok) setLang(l);
  }

  return (
    <section className="section">
      <h1>{t("settings_title")}</h1>

      <form className="panel" onSubmit={saveName}>
        <h2 className="subtitle">{t("club_section")}</h2>
        <div className="field">
          <label htmlFor="club-name-edit">{t("club_name_label")}</label>
          <input
            id="club-name-edit"
            className="input"
            value={name}
            disabled={!manager}
            maxLength={100}
            onChange={(e) => setName(e.target.value)}
          />
        </div>
        {!manager && <p className="muted small">{t("club_read_only")}</p>}
        {error && <p className="error">{error}</p>}
        {manager && (
          <div className="row">
            <span />
            <button type="submit" className="btn btn-primary">
              {t("save")}
            </button>
          </div>
        )}
      </form>

      {manager && <Prices />}

      {manager && <ServicesPanel />}

      {manager && <BackupPanel onRestored={onRestored} />}

      <div className="panel">
        <h2 className="subtitle">{t("theme_title")}</h2>
        <div className="theme-grid">
          {THEMES.map((th) => (
            <button
              key={th}
              type="button"
              className={`theme-card ${theme === th ? "selected" : ""}`}
              onClick={() => chooseTheme(th)}
              aria-pressed={theme === th}
            >
              <div className="swatch">
                <span className="sw" style={{ background: THEME_SWATCH[th][0] }} />
                <span className="sw" style={{ background: THEME_SWATCH[th][1] }} />
              </div>
              <strong>{t(`theme_${th}`)}</strong>
            </button>
          ))}
        </div>
      </div>

      <div className="panel">
        <h2 className="subtitle">{t("language_setting")}</h2>
        <div className="cards">
          <button
            type="button"
            className={`btn ${lang === "en" ? "btn-primary" : ""}`}
            onClick={() => chooseLang("en")}
          >
            {t("language_en")}
          </button>
          <button
            type="button"
            className={`btn ${lang === "fa" ? "btn-primary" : ""}`}
            onClick={() => chooseLang("fa")}
          >
            {t("language_fa")}
          </button>
        </div>
      </div>
    </section>
  );
}
