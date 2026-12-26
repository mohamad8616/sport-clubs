"use client";

import { useEffect, useState } from "react";
import { api, Plan } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { formatMoneyInput, parseMoneyInput } from "@/lib/money";
import { num } from "@/lib/time";
import { MoneyInput, useAction, useErrorText } from "./common";
import { useToast } from "./Toast";

/** Manager-only editor for the monthly price of each subscription plan. */
export function Prices() {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const toast = useToast();
  const [plans, setPlans] = useState<Plan[]>([]);
  const [drafts, setDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busyKey, setBusyKey] = useState<string | null>(null);

  useEffect(() => {
    api
      .listPlans()
      .then((p) => {
        setPlans(p);
        setDrafts(Object.fromEntries(p.map((x) => [x.key, formatMoneyInput(String(x.price_toman))])));
      })
      .catch((e) => setError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(key: string) {
    if (busyKey) return;
    const value = parseMoneyInput(drafts[key] ?? "");
    if (!Number.isFinite(value) || value < 0) {
      toast.error(t("err_amount"));
      return;
    }
    setBusyKey(key);
    const ok = await run(() => api.updatePlanPrice(key, value), "toast_price_saved");
    setBusyKey(null);
    if (ok) setPlans((prev) => prev.map((p) => (p.key === key ? { ...p, price_toman: value } : p)));
  }

  return (
    <div className="panel">
      <h2 className="subtitle">{t("prices_title")}</h2>
      <p className="muted small">{t("price_note")}</p>
      {plans.length === 0 && !error && <p className="muted">{t("prices_empty")}</p>}
      <div className="list">
        {plans.map((p) => (
          <div key={p.key} className="list-item">
            <strong>{t(`plan_${p.key}`)}</strong>
            <div className="inline-form">
              <MoneyInput
                className="input price-input"
                ariaLabel={t(`plan_${p.key}`)}
                value={drafts[p.key] ?? ""}
                onChange={(v) => setDrafts((prev) => ({ ...prev, [p.key]: v }))}
              />
              <span className="muted small">{t("toman")}</span>
              <button
                type="button"
                className="btn btn-small btn-primary"
                disabled={busyKey !== null}
                onClick={() => save(p.key)}
              >
                {t("save")}
              </button>
            </div>
            <span className="muted small">
              {t("price_monthly")}: {num(p.price_toman, lang)}
            </span>
          </div>
        ))}
      </div>
      {error && <p className="error">{error}</p>}
      {notice && <p className="success">{notice}</p>}
    </div>
  );
}
