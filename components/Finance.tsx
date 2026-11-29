"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, Expense, Report } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { currentJalali, jalaliMonthBounds, toIso } from "@/lib/period";
import { formatToman } from "@/lib/money";
import { num } from "@/lib/time";
import { FA_MONTHS } from "@/lib/jalali";
import { useErrorText } from "./common";

const CATEGORIES = ["rent", "salary", "equipment", "utilities", "other"];

export function Finance() {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const today = currentJalali();
  const [jy, setJy] = useState(today.jy);
  const [jm, setJm] = useState(today.jm);
  const [report, setReport] = useState<Report | null>(null);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  const bounds = jalaliMonthBounds(jy, jm);

  useEffect(() => {
    let cancelled = false;
    Promise.all([api.report(bounds.from, bounds.to), api.listExpenses(bounds.from, bounds.to)])
      .then(([r, e]) => {
        if (cancelled) return;
        setReport(r);
        setExpenses(e);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(errorText(e));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [bounds.from, bounds.to, version]);

  async function removeExpense(e: Expense) {
    if (!window.confirm(t("confirm_delete_expense"))) return;
    try {
      await api.deleteExpense(e.id);
      setVersion((v) => v + 1);
    } catch (err) {
      setError(errorText(err));
    }
  }

  const monthName = (m: number) => (lang === "fa" ? FA_MONTHS[m - 1] : t(`jmonth_${m}`));

  return (
    <section className="section">
      <div className="row">
        <h1>{t("accounting_title")}</h1>
        <div className="inline-form">
          <select className="select" aria-label={t("month_label")} value={jm} onChange={(e) => setJm(Number(e.target.value))}>
            {Array.from({ length: 12 }, (_, i) => i + 1).map((m) => (
              <option key={m} value={m}>
                {monthName(m)}
              </option>
            ))}
          </select>
          <select className="select" aria-label={t("year_label")} value={jy} onChange={(e) => setJy(Number(e.target.value))}>
            {[today.jy - 2, today.jy - 1, today.jy, today.jy + 1].map((y) => (
              <option key={y} value={y}>
                {num(y, lang)}
              </option>
            ))}
          </select>
        </div>
      </div>

      {error && <p className="error">{error}</p>}

      {report && (
        <>
          <div className="stat-grid">
            <div className="stat">
              <span className="stat-label">{t("income")}</span>
              <span className="stat-value">{formatToman(report.income_total, lang)}</span>
              <span className="muted small">{t("sales_count", { n: num(report.sales_count, lang) })}</span>
            </div>
            <div className="stat">
              <span className="stat-label">{t("expenses")}</span>
              <span className="stat-value">{formatToman(report.expense_total, lang)}</span>
            </div>
            <div className={`stat ${report.net >= 0 ? "stat-good" : "stat-bad"}`}>
              <span className="stat-label">{t("net_profit")}</span>
              <span className="stat-value">{formatToman(report.net, lang)}</span>
            </div>
          </div>

          <div className="grid-2">
            <div className="panel">
              <h2 className="subtitle">{t("income_by_plan")}</h2>
              {report.income_by_plan.length === 0 ? (
                <p className="muted">{t("no_income")}</p>
              ) : (
                <table className="table">
                  <tbody>
                    {report.income_by_plan.map((p) => (
                      <tr key={p.plan_key}>
                        <td>{t(`plan_${p.plan_key}`)}</td>
                        <td className="muted small">{t("sales_count", { n: num(p.count, lang) })}</td>
                        <td className="num">{formatToman(p.amount, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="panel">
              <h2 className="subtitle">{t("expense_by_category")}</h2>
              {report.expense_by_category.length === 0 ? (
                <p className="muted">{t("no_expenses")}</p>
              ) : (
                <table className="table">
                  <tbody>
                    {report.expense_by_category.map((c) => (
                      <tr key={c.category}>
                        <td>{t(`cat_${c.category}`)}</td>
                        <td className="muted small">{t("sales_count", { n: num(c.count, lang) })}</td>
                        <td className="num">{formatToman(c.amount, lang)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}

      <ExpenseForm
        from={bounds.from}
        to={bounds.to}
        onSaved={() => setVersion((v) => v + 1)}
      />

      <h2 className="subtitle">{t("expenses")}</h2>
      {expenses.length === 0 ? (
        <p className="muted">{t("no_expenses")}</p>
      ) : (
        <div className="list">
          {expenses.map((e) => (
            <div key={e.id} className="list-item">
              <div>
                <strong>{e.title}</strong>
                <div className="muted small">
                  {t(`cat_${e.category}`)} · {e.spent_on}
                </div>
              </div>
              <div className="actions">
                <span className="num">{formatToman(e.amount, lang)}</span>
                <button type="button" className="btn btn-small btn-danger" onClick={() => removeExpense(e)}>
                  {t("delete")}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function ExpenseForm({ from, to, onSaved }: { from: string; to: string; onSaved: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("rent");
  const [amount, setAmount] = useState("");
  const [spentOn, setSpentOn] = useState(() => {
    const now = toIso(new Date());
    return now >= from && now <= to ? now : from;
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");
    setBusy(true);
    try {
      await api.addExpense({
        spent_on: spentOn,
        title,
        category,
        amount: Math.round(Number(amount)),
      });
      setTitle("");
      setAmount("");
      onSaved();
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h2 className="subtitle">{t("add_expense")}</h2>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="exp-title">{t("expense_title")}</label>
          <input id="exp-title" className="input" value={title} onChange={(e) => setTitle(e.target.value)} />
        </div>
        <div className="field">
          <label htmlFor="exp-category">{t("expense_category")}</label>
          <select id="exp-category" className="select" value={category} onChange={(e) => setCategory(e.target.value)}>
            {CATEGORIES.map((c) => (
              <option key={c} value={c}>
                {t(`cat_${c}`)}
              </option>
            ))}
          </select>
        </div>
        <div className="field">
          <label htmlFor="exp-amount">{t("expense_amount")}</label>
          <input
            id="exp-amount"
            type="number"
            min={1}
            dir="ltr"
            className="input"
            value={amount}
            onChange={(e) => setAmount(e.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="exp-date">{t("expense_date")}</label>
          <input
            id="exp-date"
            type="date"
            className="input"
            dir="ltr"
            min={from}
            max={to}
            value={spentOn}
            onChange={(e) => setSpentOn(e.target.value)}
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
  );
}
