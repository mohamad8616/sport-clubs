"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, Lang } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { applyTheme, Theme } from "@/lib/theme";
import { useErrorText } from "./common";
import { Prices } from "./Prices";

export function Settings({
  manager,
  clubName,
  onClubName,
}: {
  manager: boolean;
  clubName: string;
  onClubName: (name: string) => void;
}) {
  const { t, lang, setLang } = useI18n();
  const errorText = useErrorText();
  const [theme, setThemeState] = useState<Theme>("dark");
  const [name, setName] = useState(clubName);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  useEffect(() => {
    api
      .getTheme()
      .then((th) => setThemeState(th === "light" ? "light" : "dark"))
      .catch(() => {});
  }, []);

  useEffect(() => {
    setName(clubName);
  }, [clubName]);

  async function saveName(e: FormEvent) {
    e.preventDefault();
    setError("");
    setNotice("");
    try {
      await api.updateClubName(name.trim());
      onClubName(name.trim());
      setNotice(t("saved"));
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function chooseTheme(th: Theme) {
    try {
      await api.setTheme(th);
      setThemeState(th);
      applyTheme(th);
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function chooseLang(l: Lang) {
    try {
      await api.setLanguage(l);
      setLang(l);
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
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
        {notice && <p className="success">{notice}</p>}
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

      <div className="panel">
        <h2 className="subtitle">{t("theme_title")}</h2>
        <div className="cards">
          <button
            type="button"
            className={`theme-card ${theme === "dark" ? "selected" : ""}`}
            onClick={() => chooseTheme("dark")}
          >
            <div className="swatch">
              <span className="sw sw-black" />
              <span className="sw sw-yellow" />
            </div>
            <strong>{t("theme_dark")}</strong>
          </button>
          <button
            type="button"
            className={`theme-card ${theme === "light" ? "selected" : ""}`}
            onClick={() => chooseTheme("light")}
          >
            <div className="swatch">
              <span className="sw sw-white" />
              <span className="sw sw-orange" />
            </div>
            <strong>{t("theme_light")}</strong>
          </button>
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
