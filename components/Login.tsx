"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, AccountInfo } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useAction, useErrorText } from "./common";
import { Select } from "./Select";
import { useToast } from "./Toast";

export function Login({
  onDone,
  onAccountsChanged,
}: {
  onDone: () => void;
  onAccountsChanged: () => void;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const toast = useToast();
  const run = useAction();
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [accounts, setAccounts] = useState<AccountInfo[]>([]);

  useEffect(() => {
    api
      .listAccounts()
      .then(setAccounts)
      .catch((e) => setError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const activeId = accounts.find((a) => a.active)?.id ?? "";

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (!username.trim() || !password) {
      setError(t("err_missing_fields"));
      return;
    }
    setBusy(true);
    setError("");
    try {
      await api.login(username.trim(), password);
      toast.success(t("toast_login_ok"));
      onDone();
    } catch (err) {
      const msg = errorText(err);
      setError(msg);
      toast.error(msg);
      setBusy(false);
    }
  }

  // Switching only changes which account is open. Nothing is copied or changed.
  async function pickAccount(id: string) {
    if (id === activeId) return;
    const ok = await run(() => api.switchAccount(id), "toast_account_switched");
    if (ok) onAccountsChanged();
  }

  // A new account has its own empty database. The existing accounts are left as they are.
  async function createAccount() {
    setBusy(true);
    const ok = await run(() => api.createAccount(), "toast_account_created");
    if (ok) onAccountsChanged();
    else setBusy(false);
  }

  return (
    <main className="center">
      <div className="card">
        <h1>{t("login_title")}</h1>

        {accounts.length > 0 && (
          <div className="field">
            <label htmlFor="login-account">{t("login_account")}</label>
            <Select
              id="login-account"
              value={activeId}
              disabled={busy}
              ariaLabel={t("login_account")}
              options={accounts.map((a) => ({ value: a.id, label: a.name }))}
              onChange={pickAccount}
            />
          </div>
        )}

        <form className="stack" onSubmit={submit}>
          <div className="field">
            <label htmlFor="login-username">{t("username")}</label>
            <input
              id="login-username"
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="username"
              autoFocus
            />
          </div>
          <div className="field">
            <label htmlFor="login-password">{t("password")}</label>
            <input
              id="login-password"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
            />
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {t("login_button")}
          </button>
        </form>

        <div className="divider" />
        <p className="muted small">{t("login_new_hint")}</p>
        <button type="button" className="btn" disabled={busy} onClick={createAccount}>
          {t("login_create_account")}
        </button>
      </div>
    </main>
  );
}
