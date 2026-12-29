"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, Plan } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { formatMoneyInput, parseMoneyInput } from "@/lib/money";
import { planLabel } from "@/lib/plans";
import { num } from "@/lib/time";
import { MoneyInput, useAction, useErrorText } from "./common";
import { useToast } from "./Toast";

/** Manager-only editor for subscription plans: add a plan, set each plan's monthly price. */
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
  const [newName, setNewName] = useState("");
  const [newPrice, setNewPrice] = useState("");
  const [adding, setAdding] = useState(false);

  function applyPlans(list: Plan[]) {
    setPlans(list);
    setDrafts(Object.fromEntries(list.map((x) => [x.key, formatMoneyInput(String(x.price_toman))])));
  }

  useEffect(() => {
    api
      .listPlans()
      .then(applyPlans)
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

  async function addPlan(e: FormEvent) {
    e.preventDefault();
    if (adding) return;
    const name = newName.trim();
    if (!name) {
      toast.error(t("err_plan_name"));
      return;
    }
    const price = parseMoneyInput(newPrice);
    if (!Number.isFinite(price) || price < 0) {
      toast.error(t("err_amount"));
      return;
    }
    setAdding(true);
    let list: Plan[] | null = null;
    const ok = await run(async () => {
      await api.createPlan(name, price);
      list = await api.listPlans();
    }, "toast_plan_added");
    if (ok && list) {
      applyPlans(list);
      setNewName("");
      setNewPrice("");
    }
    setAdding(false);
  }

  return (
    <div className="panel">
      <h2 className="subtitle">{t("prices_title")}</h2>
      <p className="muted small">{t("price_note")}</p>
      {plans.length === 0 && !error && <p className="muted">{t("prices_empty")}</p>}
      <div className="list">
        {plans.map((p) => (
          <div key={p.key} className="list-item">
            <strong>{planLabel(t, p)}</strong>
            <div className="inline-form">
              <MoneyInput
                className="input price-input"
                ariaLabel={planLabel(t, p)}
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

      <form className="stack" onSubmit={addPlan}>
        <h3 className="block-title">{t("add_plan")}</h3>
        <div className="inline-form">
          <div className="field">
            <label htmlFor="new-plan-name">{t("plan_name")}</label>
            <input
              id="new-plan-name"
              className="input"
              value={newName}
              maxLength={40}
              onChange={(e) => setNewName(e.target.value)}
            />
          </div>
          <div className="field">
            <label htmlFor="new-plan-price">{t("plan_price")}</label>
            <MoneyInput
              id="new-plan-price"
              className="input price-input"
              ariaLabel={t("plan_price")}
              value={newPrice}
              onChange={setNewPrice}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={adding || !newName.trim()}>
            {t("add_plan")}
          </button>
        </div>
      </form>

      {error && <p className="error">{error}</p>}
      {notice && <p className="success">{notice}</p>}
    </div>
  );
}
