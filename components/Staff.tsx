"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, StaffUser } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useAction, useErrorText } from "./common";

export function Staff() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const [staff, setStaff] = useState<StaffUser[]>([]);
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");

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

  async function add(e: FormEvent) {
    e.preventDefault();
    setError("");
    const ok = await run(
      () => api.createReceptionist(username.trim(), password),
      "toast_receptionist_added",
    );
    if (ok) {
      setUsername("");
      setPassword("");
      await load();
    }
  }

  async function remove(id: number) {
    setError("");
    const ok = await run(() => api.removeReceptionist(id), "toast_receptionist_removed");
    if (ok) await load();
  }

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
          <button type="submit" className="btn btn-primary">
            {t("save")}
          </button>
        </div>
      </form>

      <div className="list">
        {staff.map((s) => (
          <div key={s.id} className="list-item">
            <div>
              <strong>{s.username}</strong>
              <div className="muted">{t(`role_${s.role}`)}</div>
            </div>
            {s.role === "receptionist" && (
              <button type="button" className="btn btn-small btn-danger" onClick={() => remove(s.id)}>
                {t("remove")}
              </button>
            )}
          </div>
        ))}
      </div>
    </section>
  );
}
