"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, StaffUser } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useAction, useErrorText, useSaveShortcut } from "./common";
import { useToast } from "./Toast";

export function Staff() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const [staff, setStaff] = useState<StaffUser[]>([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [resetId, setResetId] = useState<number | null>(null);
  const [resetPass, setResetPass] = useState("");

  async function load() {
    try {
      setStaff(await api.listStaff());
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function add(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    const ok = await run(
      () => api.createReceptionist(username.trim(), password),
      "toast_receptionist_added",
    );
    setBusy(false);
    if (ok) {
      setUsername("");
      setPassword("");
      await load();
    }
  }

  async function remove(id: number) {
    if (busy) return;
    setBusy(true);
    setError("");
    const ok = await run(() => api.removeReceptionist(id), "toast_receptionist_removed");
    setBusy(false);
    if (ok) await load();
  }

  async function resetPassword(targetId: number) {
    if (busy || resetPass.length < 8) return;
    setBusy(true);
    const ok = await run(
      () => api.resetReceptionistPassword(targetId, resetPass),
      "toast_password_reset",
    );
    setBusy(false);
    if (ok) {
      setResetId(null);
      setResetPass("");
    }
  }

  useSaveShortcut(() => void add(), busy || !username || !password);

  return (
    <section className="section">
      <h1>{t("staff_title")}</h1>

      <form className="panel" onSubmit={add}>
        <h2 className="subtitle">{t("add_receptionist")}</h2>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="rec-user">{t("username")}</label>
            <input
              id="rec-user"
              className="input"
              value={username}
              onChange={(e) => setUsername(e.target.value)}
              autoComplete="off"
            />
          </div>
          <div className="field">
            <label htmlFor="rec-pass">{t("password")}</label>
            <input
              id="rec-pass"
              type="password"
              className="input"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="new-password"
            />
          </div>
        </div>
        {error && <p className="error">{error}</p>}
        <div className="row">
          <span />
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {t("save")}
          </button>
        </div>
      </form>

      <div className="list">
        {staff.map((s) => (
          <div key={s.id} className="stack-item">
            <div className="list-item">
              <div>
                <strong>{s.username}</strong>
                <div className="muted">{t(`role_${s.role}`)}</div>
              </div>
              {s.role === "receptionist" && (
                <div className="actions">
                  <button
                    type="button"
                    className="btn btn-small"
                    disabled={busy}
                    onClick={() => {
                      setResetId(resetId === s.id ? null : s.id);
                      setResetPass("");
                    }}
                  >
                    {t("reset_password")}
                  </button>
                  <button type="button" className="btn btn-small btn-danger" disabled={busy} onClick={() => remove(s.id)}>
                    {t("remove")}
                  </button>
                </div>
              )}
            </div>
            {resetId === s.id && (
              <div className="panel">
                <div className="inline-form">
                  <input
                    type="password"
                    className="input"
                    placeholder={t("new_password")}
                    aria-label={t("new_password")}
                    autoComplete="new-password"
                    value={resetPass}
                    onChange={(e) => setResetPass(e.target.value)}
                  />
                  <button
                    type="button"
                    className="btn btn-primary"
                    disabled={busy || resetPass.length < 8}
                    onClick={() => resetPassword(s.id)}
                  >
                    {t("save")}
                  </button>
                </div>
              </div>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
