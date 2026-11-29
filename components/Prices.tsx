"use client";

import { useEffect, useState } from "react";
import { api, Plan } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { num } from "@/lib/time";
import { useErrorText } from "./common";

/** Manager-only editor for the monthly price of each subscription plan. */
export function Prices() {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [rawLoadError, setRawLoadError] = useState("");
  const [loaded, setLoaded] = useState(false);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    api
      .listPlans()
      .then((p) => {
        setPlans(p);
        setDrafts(Object.fromEntries(p.map((x) => [x.key, String(x.price_toman)])));
        setLoaded(true);
      })
      .catch((e) => {
        console.error("Load plans failed:", e);
        setError(errorText(e));
        setRawLoadError(String(e));
        setLoaded(true);
      });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(key: string) {
    const value = Math.round(Number(drafts[key]));
    if (!Number.isFinite(value) || value < 0) {
      setError(t("err_amount"));
      return;
    }
    try {
      await api.updatePlanPrice(key, value);
      setPlans((prev) => prev.map((p) => (p.key === key ? { ...p, price_toman: value } : p)));
      setError("");
      setNotice(t("saved"));
    } catch (e) {
      setError(errorText(e));
    }
  }

  return (
    <div className="panel">
      <h2 className="subtitle">{t("prices_title")}</h2>
      <p className="muted small">{t("price_note")}</p>
      {loaded && plans.length === 0 && !error && <p className="muted">{t("prices_empty")}</p>}
      <div className="list">
        {plans.map((p) => (
          <div key={p.key} className="list-item">
            <strong>{t(`plan_${p.key}`)}</strong>
            <div className="inline-form">
              <input
                className="input price-input"
                type="number"
                min={0}
                step={1000}
                dir="ltr"
                aria-label={t(`plan_${p.key}`)}
                value={drafts[p.key] ?? ""}
                onChange={(e) => setDrafts((prev) => ({ ...prev, [p.key]: e.target.value }))}
              />
              <span className="muted small">{t("toman")}</span>
              <button type="button" className="btn btn-small btn-primary" onClick={() => save(p.key)}>
                {t("save")}
              </button>
            </div>
            <span className="muted small">
              {t("price_monthly")}: {num(p.price_toman, lang)}
            </span>
          </div>
        ))}
      </div>
      {error && (
        <p className="error">
          {error}
          {rawLoadError && ` (${rawLoadError})`}
        </p>
      )}
      {notice && <p className="success">{notice}</p>}
    </div>
  );
}
