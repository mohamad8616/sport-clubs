"use client";

import { FormEvent, useState } from "react";
import { api, ClubType, Lang } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText } from "./common";

export function LanguageStep({ onDone }: { onDone: () => void }) {
  const { t, setLang } = useI18n();
  const errorText = useErrorText();
  const [choice, setChoice] = useState<Lang | null>(null);
  const [error, setError] = useState("");

  async function confirm() {
    if (!choice) {
      setError(t("err_language"));
      return;
    }
    try {
      await api.setLanguage(choice);
      onDone();
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <main className="center">
      <div className="card">
        <h1>{t("language_title")}</h1>
        <div className="options">
          {(["en", "fa"] as Lang[]).map((l) => (
            <button
              key={l}
              type="button"
              className={`option ${choice === l ? "selected" : ""}`}
              onClick={() => {
                setChoice(l);
                setLang(l);
              }}
            >
              {l === "en" ? t("language_en") : t("language_fa")}
            </button>
          ))}
        </div>
        {error && <p className="error">{error}</p>}
        <div className="row">
          <span />
          <button type="button" className="btn btn-primary" onClick={confirm}>
            {t("continue")}
          </button>
        </div>
      </div>
    </main>
  );
}

export function SetupWizard({ onDone }: { onDone: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [step, setStep] = useState(0);
  const [clubType, setClubType] = useState<ClubType | null>(null);
  const [clubName, setClubName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  function next() {
    setError("");
    if (step === 0 && !clubType) {
      setError(t("err_club_type"));
      return;
    }
    if (step === 1 && !clubName.trim()) {
      setError(t("err_club_name"));
      return;
    }
    setStep(step + 1);
  }

  function back() {
    setError("");
    setStep(step - 1);
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (step < 2) {
      next();
      return;
    }
    if (!clubType) return;
    // Both password boxes must match before anything is saved.
    if (password.length < 8) {
      setError(t("err_password"));
      return;
    }
    if (password !== confirmPassword) {
      setError(t("err_password_mismatch"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.completeSetup({ club_type: clubType, club_name: clubName, username, password });
      onDone();
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
    }
  }

  const passwordsMatch = confirmPassword.length > 0 && confirmPassword === password;

  return (
    <main className="center">
      <form className="card" onSubmit={submit}>
        <p className="steps">{t("step_of", { current: step + 1, total: 3 })}</p>
        <h1>{t("setup_title")}</h1>

        {step === 0 && (
          <>
            <p className="subtitle">{t("club_type_title")}</p>
            <div className="options">
              {(["gym", "martial_arts"] as ClubType[]).map((ct) => (
                <button
                  key={ct}
                  type="button"
                  className={`option ${clubType === ct ? "selected" : ""}`}
                  onClick={() => setClubType(ct)}
                >
                  {ct === "gym" ? t("club_type_gym") : t("club_type_martial_arts")}
                </button>
              ))}
            </div>
          </>
        )}

        {step === 1 && (
          <div className="field">
            <label htmlFor="club-name">{t("club_name_title")}</label>
            <input
              id="club-name"
              className="input"
              value={clubName}
              onChange={(e) => setClubName(e.target.value)}
              placeholder={t("club_name_placeholder")}
              maxLength={100}
              autoFocus
            />
          </div>
        )}

        {step === 2 && (
          <>
            <p className="subtitle">{t("owner_title")}</p>
            <div className="field">
              <label htmlFor="owner-username">{t("username")}</label>
              <input
                id="owner-username"
                className="input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                autoComplete="username"
                autoFocus
              />
            </div>
            <div className="field">
              <label htmlFor="owner-password">{t("password")}</label>
              <input
                id="owner-password"
                type="password"
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete="new-password"
              />
            </div>
            <div className="field">
              <label htmlFor="owner-password-2">{t("password_repeat")}</label>
              <input
                id="owner-password-2"
                type="password"
                className={`input ${passwordsMatch ? "input-ok" : ""}`}
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                autoComplete="new-password"
              />
              <span className={`small ${passwordsMatch ? "success" : "muted"}`}>
                {passwordsMatch ? t("password_match") : t("password_hint")}
              </span>
            </div>
          </>
        )}

        {error && <p className="error">{error}</p>}

        <div className="row">
          {step > 0 ? (
            <button type="button" className="btn" onClick={back} disabled={busy}>
              {t("back")}
            </button>
          ) : (
            <span />
          )}
          {step < 2 ? (
            <button type="button" className="btn btn-primary" onClick={next}>
              {t("continue")}
            </button>
          ) : (
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {t("finish_setup")}
            </button>
          )}
        </div>
      </form>
    </main>
  );
}

