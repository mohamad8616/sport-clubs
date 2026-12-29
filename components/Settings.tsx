"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, Lang } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { applyTheme, isTheme, THEMES, THEME_SWATCH, Theme } from "@/lib/theme";
import { applyFontSize, FONT_SIZES, FontSize, isFontSize } from "@/lib/fontSize";
import { applyUiMode, loadUiMode, UiMode } from "@/lib/uiMode";
import { useAction, useErrorText, useSaveShortcut } from "./common";
import { useToast } from "./Toast";
import { Prices } from "./Prices";
import { ServicesPanel } from "./ServicesPanel";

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
  const run = useAction();
  const toast = useToast();
  const [theme, setThemeState] = useState<Theme>("dark");
  const [fontSize, setFontSizeState] = useState<FontSize>("medium");
  const [uiMode, setUiModeState] = useState<UiMode>(() => loadUiMode());
  const [name, setName] = useState(clubName);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .getTheme()
      .then((th) => setThemeState(isTheme(th) ? th : "dark"))
      .catch(() => {});
  }, []);

  useEffect(() => {
    api
      .getFontSize()
      .then((s) => {
        const size = isFontSize(s) ? s : "medium";
        setFontSizeState(size);
        applyFontSize(size);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    setName(clubName);
  }, [clubName]);

  async function saveName(e?: FormEvent) {
    e?.preventDefault();
    if (busy || !manager) return;
    setBusy(true);
    const ok = await run(() => api.updateClubName(name.trim()), "toast_club_saved");
    setBusy(false);
    if (ok) onClubName(name.trim());
  }

  useSaveShortcut(() => void saveName(), busy || !manager);

  async function chooseTheme(th: Theme) {
    const ok = await run(() => api.setTheme(th), "toast_theme_changed");
    if (ok) {
      setThemeState(th);
      applyTheme(th);
    }
  }

  async function chooseFontSize(size: FontSize) {
    const ok = await run(() => api.setFontSize(size), "toast_font_size_changed");
    if (ok) {
      setFontSizeState(size);
      applyFontSize(size);
    }
  }

  function chooseUiMode(mode: UiMode) {
    setUiModeState(mode);
    applyUiMode(mode);
    toast.success(t("toast_ui_mode_changed"));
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
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {t("save")}
            </button>
          </div>
        )}
      </form>

      {manager && <Prices />}

      {manager && <ServicesPanel />}

      <ChangePasswordPanel />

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
        <h2 className="subtitle">{t("ui_mode_title")}</h2>
        <p className="muted small">{t("ui_mode_note")}</p>
        <div className="cards">
          {(["full", "simple"] as const).map((mode) => (
            <button
              key={mode}
              type="button"
              className={`btn ${uiMode === mode ? "btn-primary" : ""}`}
              aria-pressed={uiMode === mode}
              onClick={() => chooseUiMode(mode)}
            >
              {t(`ui_mode_${mode}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="panel">
        <h2 className="subtitle">{t("font_size_title")}</h2>
        <p className="muted small">{t("font_size_note")}</p>
        <div className="cards">
          {FONT_SIZES.map((size) => (
            <button
              key={size}
              type="button"
              className={`btn font-size-btn ${fontSize === size ? "btn-primary" : ""}`}
              aria-pressed={fontSize === size}
              onClick={() => chooseFontSize(size)}
            >
              <span className={`font-sample ${size}`} aria-hidden="true">
                Aa
              </span>
              {t(`font_size_${size}`)}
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
          <button
            type="button"
            className={`btn ${lang === "ku" ? "btn-primary" : ""}`}
            onClick={() => chooseLang("ku")}
          >
            {t("language_ku")}
          </button>
        </div>
      </div>
    </section>
  );
}

/** Self-service password change available to every signed-in role. */
function ChangePasswordPanel() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const toast = useToast();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [repeat, setRepeat] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setError("");
    if (next !== repeat) {
      setError(t("err_password_mismatch"));
      return;
    }
    setBusy(true);
    try {
      await api.changeMyPassword(current, next);
      toast.success(t("toast_password_changed"));
      setCurrent("");
      setNext("");
      setRepeat("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  useSaveShortcut(() => void submit(), busy || !current || !next || !repeat);

  return (
    <form className="panel" onSubmit={submit}>
      <h2 className="subtitle">{t("password_security_title")}</h2>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="cur-pass">{t("current_password")}</label>
          <input
            id="cur-pass"
            type="password"
            className="input"
            autoComplete="current-password"
            value={current}
            onChange={(e) => setCurrent(e.target.value)}
          />
        </div>
        <span />
        <div className="field">
          <label htmlFor="new-pass">{t("new_password")}</label>
          <input
            id="new-pass"
            type="password"
            className="input"
            autoComplete="new-password"
            value={next}
            onChange={(e) => setNext(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="rep-pass">{t("password_repeat")}</label>
          <input
            id="rep-pass"
            type="password"
            className="input"
            autoComplete="new-password"
            value={repeat}
            onChange={(e) => setRepeat(e.target.value)}
          />
        </div>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="row">
        <span />
        <button type="submit" className="btn btn-primary" disabled={busy || !current || !next || !repeat}>
          {t("change_password_btn")}
        </button>
      </div>
    </form>
  );
}
