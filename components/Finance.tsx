"use client";

import { FormEvent, useEffect, useMemo, useState } from "react";
import { useConfirm } from "@/lib/confirm";
import { api, DebtsOverview, Expense, Plan, RecurringExpense, Report } from "@/lib/api";
import { planLabelByKey } from "@/lib/plans";
import { useI18n } from "@/lib/i18n";
import { currentJalali, jalaliMonthBounds, toIso } from "@/lib/period";
import { formatToman, parseMoneyInput } from "@/lib/money";
import { num } from "@/lib/time";
import { FA_MONTHS } from "@/lib/jalali";
import { saveCsvFile } from "@/lib/csv";
import { saveExcelFile } from "@/lib/excel";
import { MoneyInput, useAction, useErrorText, useSaveShortcut } from "./common";
import { useToast } from "./Toast";
import { OtherIncome } from "./OtherIncome";
import { AccountingDebts } from "./Debts";
import { Select } from "./Select";
import { AmountToggleButton, HIDDEN_NUMBER } from "./AmountToggle";
import { BusinessReportsPanel } from "./Reports";

const CATEGORIES = ["rent", "salary", "equipment", "utilities", "other"];

export function Finance({ clubName }: { clubName: string }) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const confirm = useConfirm();
  const run = useAction();
  const today = currentJalali();
  const [savedPeriod] = useState(() => {
    try {
      const raw = localStorage.getItem("gym:finance-month");
      if (raw) {
        const p = JSON.parse(raw) as { jy?: number; jm?: number };
        if (
          Number.isInteger(p.jy) &&
          Number.isInteger(p.jm) &&
          (p.jm as number) >= 1 &&
          (p.jm as number) <= 12 &&
          (p.jy as number) >= today.jy - 5 &&
          (p.jy as number) <= today.jy + 2
        ) {
          return { jy: p.jy as number, jm: p.jm as number };
        }
      }
    } catch {
      /* storage unavailable */
    }
    return { jy: today.jy, jm: today.jm };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  });
  const [jy, setJy] = useState(savedPeriod.jy);
  const [jm, setJm] = useState(savedPeriod.jm);
  const [report, setReport] = useState<Report | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [overview, setOverview] = useState<DebtsOverview | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);
  const [exporting, setExporting] = useState(false);
  const [hideSummary, setHideSummary] = useState(true);
  const [hideByPlan, setHideByPlan] = useState(true);
  const [hideByCategory, setHideByCategory] = useState(true);
  const [hideProducts, setHideProducts] = useState(true);
  const [hideExpenses, setHideExpenses] = useState(true);
  const toast = useToast();

  async function exportReport(kind: "csv" | "excel") {
    if (!report || exporting) return;
    setExporting(true);
    try {
      const rows: (string | number)[][] = [
        [t("csv_col_section"), t("csv_col_item"), t("csv_col_count"), t("expense_amount")],
        ...report.income_by_plan.map((p) => [
          t("income_by_plan"),
          planLabelByKey(t, p.plan_key, plans),
          p.count,
          p.amount,
        ]),
        ...report.other_income_by_service.map((s) => [
          t("income_section"),
          s.title,
          s.count,
          s.amount,
        ]),
        ...expenses.map((e) => [t("expenses"), e.title, 1, e.amount]),
        [t("debts_title"), t("debt_collected_month"), report.debt_collected_count, report.debt_collected_total],
        ...(overview?.debts ?? [])
          .filter((d) => d.remaining > 0)
          .map((d) => [t("debt_outstanding"), `${d.member_name} — ${d.title}`, "", d.remaining]),
        [t("products_title"), t("report_revenue"), report.product_sales_count, report.product_sales_total],
        [t("products_title"), t("report_cogs"), "", report.product_cogs_total],
        [t("products_title"), t("report_gross_profit"), "", report.product_profit_total],
        [t("net_profit"), "", report.sales_count, report.net],
      ];
      if (kind === "excel") {
        const saved = await saveExcelFile(
          t("export_excel"),
          t("accounting_title"),
          `gym-report-${bounds.from}-to-${bounds.to}.xls`,
          rows,
        );
        if (saved) toast.success(t("toast_exported"));
      } else {
        const saved = await saveCsvFile(
          t("export_csv"),
          `gym-report-${bounds.from}-to-${bounds.to}.csv`,
          rows,
        );
        if (saved) toast.success(t("toast_exported"));
      }
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setExporting(false);
    }
  }

  const bounds = useMemo(() => jalaliMonthBounds(jy, jm), [jy, jm]);
  const prevBounds = useMemo(() => {
    return jm === 1 ? jalaliMonthBounds(jy - 1, 12) : jalaliMonthBounds(jy, jm - 1);
  }, [jy, jm]);

  useEffect(() => {
    try {
      localStorage.setItem("gym:finance-month", JSON.stringify({ jy, jm }));
    } catch {
      /* storage unavailable */
    }
  }, [jy, jm]);

  // Add monthly repeating expenses that are due when the accounting screen opens.
  useEffect(() => {
    api
      .applyRecurringExpenses()
      .then((n) => {
        if (n > 0) setVersion((v) => v + 1);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    let cancelled = false;
    Promise.all([
      api.report(bounds.from, bounds.to),
      api.listExpenses(bounds.from, bounds.to),
      api.debtsOverview(bounds.from, bounds.to),
      api.listPlans(),
    ])
      .then(([r, e, o, p]) => {
        if (cancelled) return;
        setReport(r);
        setExpenses(e);
        setOverview(o);
        setPlans(p);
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
    if (!(await confirm(t("confirm_delete_expense"), t("delete")))) return;
    const ok = await run(() => api.deleteExpense(e.id), "toast_expense_deleted");
    if (ok) setVersion((v) => v + 1);
  }

  const monthName = (m: number) => (lang === "fa" ? FA_MONTHS[m - 1] : t(`jmonth_${m}`));
  const shown = (hide: boolean, text: string) => (hide ? HIDDEN_NUMBER : text);

  return (
    <section className="section">
      <div className="row">
        <h1>{t("accounting_title")}</h1>
        {report && (
          <div className="inline-form">
            <button type="button" className="btn" disabled={exporting} onClick={() => void exportReport("excel")}>
              {t("export_excel")}
            </button>
            <button type="button" className="btn" disabled={exporting} onClick={() => void exportReport("csv")}>
              {t("export_csv")}
            </button>
          </div>
        )}
      </div>
      <div className="row">
        <span className="muted small">{t("month_label")}</span>
        <div className="inline-form">
          <Select
            ariaLabel={t("month_label")}
            value={String(jm)}
            onChange={(v) => setJm(Number(v))}
            options={Array.from({ length: 12 }, (_, i) => ({ value: String(i + 1), label: monthName(i + 1) }))}
          />
          <Select
            ariaLabel={t("year_label")}
            value={String(jy)}
            onChange={(v) => setJy(Number(v))}
            options={[today.jy - 2, today.jy - 1, today.jy, today.jy + 1].map((y) => ({ value: String(y), label: num(y, lang) }))}
          />
        </div>
      </div>

      {error && <p className="error">{error}</p>}
      {!report && !error && <p className="muted">{t("loading")}</p>}

      {report && (
        <>
          <div className="block-head">
            <h2 className="subtitle">{t("summary_section")}</h2>
            <AmountToggleButton hidden={hideSummary} onToggle={() => setHideSummary((v) => !v)} />
          </div>
          <div className="stat-grid">
            <div className="stat">
              <span className="stat-label">{t("income")}</span>
              <span className="stat-value">{shown(hideSummary, formatToman(report.income_total, lang))}</span>
              <span className="muted small">
                {t("sales_count", { n: num(report.sales_count, lang) })}
                {report.debt_collected_total > 0 && (
                  <> · {t("debt_collected_inline", { amount: shown(hideSummary, formatToman(report.debt_collected_total, lang)) })}</>
                )}
              </span>
            </div>
            <div className="stat">
              <span className="stat-label">{t("report_revenue")}</span>
              <span className="stat-value">{shown(hideSummary, formatToman(report.product_sales_total, lang))}</span>
              <span className="muted small">
                {t("report_cogs")}: {shown(hideSummary, formatToman(report.product_cogs_total, lang))} ·{" "}
                {t("report_gross_profit")}: {shown(hideSummary, formatToman(report.product_profit_total, lang))}
              </span>
            </div>
            <div className="stat">
              <span className="stat-label">{t("expenses")}</span>
              <span className="stat-value">{shown(hideSummary, formatToman(report.expense_total, lang))}</span>
            </div>
            <div className={`stat ${report.net >= 0 ? "stat-good" : "stat-bad"}`}>
              <span className="stat-label">{t("net_profit")}</span>
              <span className="stat-value">{shown(hideSummary, formatToman(report.net, lang))}</span>
            </div>
            <div className={`stat ${(overview?.outstanding_total ?? 0) > 0 ? "stat-bad" : ""}`}>
              <span className="stat-label">{t("debt_outstanding")}</span>
              <span className="stat-value">{shown(hideSummary, formatToman(overview?.outstanding_total ?? 0, lang))}</span>
              {overview && (
                <span className="muted small">
                  {t("debt_outstanding_sub", {
                    debtors: num(overview.debtor_count, lang),
                    debts: num(overview.outstanding_count, lang),
                  })}
                </span>
              )}
            </div>
          </div>

          <div className="grid-2 advanced-only">
            <div className="panel">
              <div className="block-head">
                <h2 className="subtitle">{t("income_by_plan")}</h2>
                <AmountToggleButton hidden={hideByPlan} onToggle={() => setHideByPlan((v) => !v)} />
              </div>
              {report.income_by_plan.length === 0 ? (
                <p className="muted">{t("no_income")}</p>
              ) : (
                <table className="table">
                  <tbody>
                    {report.income_by_plan.map((p) => (
                      <tr key={p.plan_key}>
                        <td>{planLabelByKey(t, p.plan_key, plans)}</td>
                        <td className="muted small">{t("sales_count", { n: num(p.count, lang) })}</td>
                        <td className="num">{shown(hideByPlan, formatToman(p.amount, lang))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>

            <div className="panel">
              <div className="block-head">
                <h2 className="subtitle">{t("expense_by_category")}</h2>
                <AmountToggleButton hidden={hideByCategory} onToggle={() => setHideByCategory((v) => !v)} />
              </div>
              {report.expense_by_category.length === 0 ? (
                <p className="muted">{t("no_expenses")}</p>
              ) : (
                <table className="table">
                  <tbody>
                    {report.expense_by_category.map((c) => (
                      <tr key={c.category}>
                        <td>{t(`cat_${c.category}`)}</td>
                        <td className="muted small">{t("sales_count", { n: num(c.count, lang) })}</td>
                        <td className="num">{shown(hideByCategory, formatToman(c.amount, lang))}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </div>
          </div>

          <div className="panel advanced-only">
            <div className="block-head">
              <h2 className="subtitle">{t("finance_product_panel")}</h2>
              <AmountToggleButton hidden={hideProducts} onToggle={() => setHideProducts((v) => !v)} />
            </div>
            <p className="muted small">{t("finance_product_note")}</p>
            <table className="table">
              <tbody>
                <tr>
                  <td>{t("report_revenue")}</td>
                  <td className="muted small">
                    {t("sales_count", { n: num(report.product_sales_count, lang) })}
                  </td>
                  <td className="num">{shown(hideProducts, formatToman(report.product_sales_total, lang))}</td>
                </tr>
                <tr>
                  <td>{t("report_cogs")}</td>
                  <td />
                  <td className="num">{shown(hideProducts, formatToman(report.product_cogs_total, lang))}</td>
                </tr>
                <tr>
                  <td>
                    <strong>{t("report_gross_profit")}</strong>
                  </td>
                  <td />
                  <td className="num">
                    <strong>{shown(hideProducts, formatToman(report.product_profit_total, lang))}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
        </>
      )}

      <BusinessReportsPanel
        clubName={clubName}
        from={bounds.from}
        to={bounds.to}
        prevFrom={prevBounds.from}
        prevTo={prevBounds.to}
        version={version}
      />

      <OtherIncome
        from={bounds.from}
        to={bounds.to}
        version={version}
        onChanged={() => setVersion((v) => v + 1)}
      />

      <AccountingDebts
        overview={overview}
        clubName={clubName}
        version={version}
        onChanged={() => setVersion((v) => v + 1)}
      />

      <ExpenseForm
        from={bounds.from}
        to={bounds.to}
        onSaved={() => setVersion((v) => v + 1)}
      />

      <div className="block-head">
        <h2 className="subtitle">{t("expenses")}</h2>
        <AmountToggleButton hidden={hideExpenses} onToggle={() => setHideExpenses((v) => !v)} />
      </div>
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
                <span className="num">{shown(hideExpenses, formatToman(e.amount, lang))}</span>
                <button type="button" className="btn btn-small btn-danger" onClick={() => removeExpense(e)}>
                  {t("delete")}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}

      <RecurringExpensesPanel onApplied={() => setVersion((v) => v + 1)} />
    </section>
  );
}

function ExpenseForm({ from, to, onSaved }: { from: string; to: string; onSaved: () => void }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("rent");
  const [amount, setAmount] = useState("");
  const [spentOn, setSpentOn] = useState(() => {
    const now = toIso(new Date());
    return now >= from && now <= to ? now : from;
  });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState<{ title?: boolean; amount?: boolean }>({});
  const parsedAmount = parseMoneyInput(amount);
  const titleError =
    touched.title && (title.trim() === "" || title.trim().length > 100) ? t("err_expense_title") : "";
  const amountError = touched.amount && parsedAmount <= 0 ? t("err_expense_amount") : "";

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    setError("");
    setTouched({ title: true, amount: true });
    if (title.trim() === "" || title.trim().length > 100 || parsedAmount <= 0) return;
    setBusy(true);
    const ok = await run(
      () =>
        api.addExpense({
          spent_on: spentOn,
          title,
          category,
          amount: parseMoneyInput(amount),
        }),
      "toast_expense_added",
    );
    setBusy(false);
    if (ok) {
      setTitle("");
      setAmount("");
      onSaved();
    }
  }

  useSaveShortcut(() => void submit(), busy);

  return (
    <form className="panel" onSubmit={submit}>
      <h2 className="subtitle">{t("add_expense")}</h2>
      <div className="grid-2">
        <div className="field">
          <label htmlFor="exp-title">{t("expense_title")}</label>
          <input
            id="exp-title"
            className="input"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => setTouched((p) => ({ ...p, title: true }))}
            aria-invalid={!!titleError}
            aria-describedby={titleError ? "exp-title-error" : undefined}
          />
          {titleError && (
            <p id="exp-title-error" className="field-error" role="alert">
              {titleError}
            </p>
          )}
        </div>
        <div className="field">
          <label htmlFor="exp-category">{t("expense_category")}</label>
          <Select
            id="exp-category"
            value={category}
            onChange={setCategory}
            options={CATEGORIES.map((c) => ({ value: c, label: t(`cat_${c}`) }))}
          />
        </div>
        <div className="field">
          <label htmlFor="exp-amount">{t("expense_amount")}</label>
          <MoneyInput
            id="exp-amount"
            className="input"
            value={amount}
            onChange={setAmount}
            onBlur={() => setTouched((p) => ({ ...p, amount: true }))}
          />
          {amountError && (
            <p className="field-error" role="alert">
              {amountError}
            </p>
          )}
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

/** Monthly repeating expense templates, for example rent on day 1 of every month. */
function RecurringExpensesPanel({ onApplied }: { onApplied: () => void }) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const confirm = useConfirm();
  const toast = useToast();
  const [rows, setRows] = useState<RecurringExpense[]>([]);
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("rent");
  const [amount, setAmount] = useState("");
  const [day, setDay] = useState("1");
  const [busy, setBusy] = useState(false);

  const load = () => {
    api
      .listRecurringExpenses()
      .then(setRows)
      .catch((e) => toast.error(errorText(e)));
  };

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const amt = parseMoneyInput(amount);
    const dom = Number(day);
    if (!title.trim() || amt <= 0 || !Number.isInteger(dom) || dom < 1 || dom > 28) {
      toast.error(t("err_recurring"));
      return;
    }
    setBusy(true);
    try {
      await api.addRecurringExpense({ title: title.trim(), category, amount: amt, day_of_month: dom });
      const n = await api.applyRecurringExpenses();
      setTitle("");
      setAmount("");
      toast.success(n > 0 ? t("toast_recurring_added_applied", { n: num(n, lang) }) : t("toast_recurring_added"));
      load();
      onApplied();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggle(r: RecurringExpense) {
    try {
      await api.setRecurringExpenseActive(r.id, !r.active);
      load();
    } catch (err) {
      toast.error(errorText(err));
    }
  }

  async function remove(r: RecurringExpense) {
    if (!(await confirm(t("confirm_delete_recurring"), t("delete")))) return;
    try {
      await api.deleteRecurringExpense(r.id);
      load();
    } catch (err) {
      toast.error(errorText(err));
    }
  }

  return (
    <div className="panel">
      <h2 className="subtitle">{t("recurring_title")}</h2>
      <p className="muted small">{t("recurring_note")}</p>
      <form className="inline-form" onSubmit={add}>
        <input
          className="input"
          aria-label={t("expense_title")}
          placeholder={t("expense_title")}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
        />
        <Select
          ariaLabel={t("expense_category")}
          value={category}
          onChange={setCategory}
          options={CATEGORIES.map((c) => ({ value: c, label: t(`cat_${c}`) }))}
        />
        <MoneyInput id="rec-amount" value={amount} onChange={setAmount} />
        <input
          className="input"
          style={{ maxWidth: 100 }}
          type="number"
          min={1}
          max={28}
          dir="ltr"
          aria-label={t("recurring_day")}
          value={day}
          onChange={(e) => setDay(e.target.value)}
        />
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {t("add_recurring")}
        </button>
      </form>
      <p className="muted small">{t("recurring_day_hint")}</p>
      {rows.length === 0 ? (
        <p className="muted small">{t("recurring_empty")}</p>
      ) : (
        <div className="list">
          {rows.map((r) => (
            <div key={r.id} className="list-item">
              <div>
                <strong>{r.title}</strong>
                <div className="muted small">
                  {t(`cat_${r.category}`)} ·{" "}
                  {t("recurring_each_month", {
                    day: num(r.day_of_month, lang),
                    amount: formatToman(r.amount, lang),
                  })}
                  {!r.active ? ` · ${t("status_inactive")}` : ""}
                </div>
              </div>
              <div className="actions">
                <button type="button" className="btn btn-small" onClick={() => toggle(r)}>
                  {r.active ? t("status_active") : t("status_inactive")}
                </button>
                <button type="button" className="btn btn-small btn-danger" onClick={() => remove(r)}>
                  {t("delete")}
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
