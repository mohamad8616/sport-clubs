"use client";

import { ReactNode, useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { api, BusinessReports, Plan } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { addDaysIso, FA_MONTHS, formatDate, KU_MONTHS } from "@/lib/jalali";
import { toIso } from "@/lib/period";
import { formatToman } from "@/lib/money";
import { num } from "@/lib/time";
import { planLabelByKey } from "@/lib/plans";
import { useErrorText } from "./common";
import { JalaliDatePicker } from "./JalaliDatePicker";

const KINDS = [
  "pnl",
  "income",
  "receivables",
  "products",
  "expenses",
  "cashflow",
  "members",
  "comparison",
] as const;

type ReportKind = (typeof KINDS)[number];

export function BusinessReportsPanel({
  clubName,
  from,
  to,
  prevFrom,
  prevTo,
  version,
}: {
  clubName: string;
  from: string;
  to: string;
  prevFrom: string;
  prevTo: string;
  version: number;
}) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [data, setData] = useState<BusinessReports | null>(null);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [error, setError] = useState("");
  const [active, setActive] = useState<ReportKind | null>(null);
  const [rangeFrom, setRangeFrom] = useState(from);
  const [rangeTo, setRangeTo] = useState(to);
  const today = toIso(new Date());

  // Follow the selected month unless the manager sets a custom date range.
  useEffect(() => {
    setRangeFrom(from);
    setRangeTo(to);
  }, [from, to]);

  const prev = useMemo(() => {
    if (!rangeFrom || !rangeTo || rangeFrom > rangeTo) return null;
    const days = Math.max(
      1,
      Math.round((Date.parse(rangeTo) - Date.parse(rangeFrom)) / 86400000) + 1,
    );
    const pTo = addDaysIso(rangeFrom, -1);
    const pFrom = addDaysIso(pTo, -(days - 1));
    return { from: pFrom, to: pTo };
  }, [rangeFrom, rangeTo]);
  const rangeInvalid = !!rangeFrom && !!rangeTo && rangeFrom > rangeTo;

  useEffect(() => {
    if (!prev) return;
    let cancelled = false;
    Promise.all([
      api.businessReports(rangeFrom, rangeTo, prev.from, prev.to),
      api.listPlans(),
    ])
      .then(([d, p]) => {
        if (cancelled) return;
        setData(d);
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
  }, [rangeFrom, rangeTo, prev?.from, prev?.to, version]);

  return (
    <>
      <div className="panel reports-panel">
        <h2 className="subtitle">{t("reports_title")}</h2>
        <p className="muted small advanced-hint">{t("reports_note")}</p>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="report-from">{t("report_date_from")}</label>
            <JalaliDatePicker id="report-from" value={rangeFrom} max={today} onChange={setRangeFrom} />
          </div>
          <div className="field">
            <label htmlFor="report-to">{t("report_date_to")}</label>
            <JalaliDatePicker id="report-to" value={rangeTo} max={today} onChange={setRangeTo} />
          </div>
        </div>
        {rangeInvalid && <p className="field-error">{t("err_end_date")}</p>}
        {error && <p className="error">{error}</p>}
        {!data && !error && !rangeInvalid && <p className="muted">{t("loading")}</p>}
        <div className="report-cards">
          {KINDS.map((k) => (
            <button
              key={k}
              type="button"
              className="report-card"
              disabled={!data || rangeInvalid}
              onClick={() => setActive(k)}
            >
              <strong>{t(`report_${k}_title`)}</strong>
              <span className="muted small advanced-hint">{t(`report_${k}_desc`)}</span>
            </button>
          ))}
        </div>
      </div>
      {active && data && !rangeInvalid && (
        <ReportModal
          kind={active}
          data={data}
          plans={plans}
          clubName={clubName}
          from={rangeFrom}
          to={rangeTo}
          onClose={() => setActive(null)}
        />
      )}
    </>
  );
}

function ReportModal({
  kind,
  data,
  plans,
  clubName,
  from,
  to,
  onClose,
}: {
  kind: ReportKind;
  data: BusinessReports;
  plans: Plan[];
  clubName: string;
  from: string;
  to: string;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!mounted) return null;

  return createPortal(
    <div
      className="report-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t(`report_${kind}_title`)}
      onClick={onClose}
    >
      <div className="report-modal" onClick={(e) => e.stopPropagation()}>
        <div className="report-toolbar report-actions">
          <span className="muted small">{t("report_print_hint")}</span>
          <span className="actions">
            <button type="button" className="btn" autoFocus onClick={onClose}>
              {t("close")}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => window.print()}>
              {t("report_print")}
            </button>
          </span>
        </div>
        <div className="report-sheet" dir={lang === "en" ? "ltr" : "rtl"}>
          <div className="report-head">
            <div className="report-club">{clubName}</div>
            <div className="report-title">{t(`report_${kind}_title`)}</div>
            <div className="report-period">
              {formatDate(from, lang)} — {formatDate(to, lang)}
            </div>
          </div>
          <ReportBody kind={kind} data={data} plans={plans} from={from} to={to} />
        </div>
      </div>
    </div>,
    document.body,
  );
}

function Table({ head, children }: { head: ReactNode[]; children: ReactNode }) {
  return (
    <table className="table report-table">
      <thead>
        <tr>
          {head.map((h, i) => (
            <th key={i} className={i === 0 ? "" : "num"}>
              {h}
            </th>
          ))}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  );
}

function ReportBody({
  kind,
  data,
  plans,
  from,
  to,
}: {
  kind: ReportKind;
  data: BusinessReports;
  plans: Plan[];
  from: string;
  to: string;
}) {
  const { t, lang } = useI18n();
  const money = (n: number) => formatToman(n, lang);
  const count = (n: number) => num(n, lang);
  const report = data.report;
  const monthName = (jy: number, jm: number) => {
    const m = lang === "fa" ? FA_MONTHS[jm - 1] : lang === "ku" ? KU_MONTHS[jm - 1] : t(`jmonth_${jm}`);
    return `${m} ${num(jy, lang)}`;
  };
  const change = (cur: number, prev: number) => {
    if (prev === 0) return cur === 0 ? "0%" : "—";
    const p = ((cur - prev) / Math.abs(prev)) * 100;
    const txt = Math.abs(p).toLocaleString(lang === "fa" ? "fa-IR" : "en-US", {
      maximumFractionDigits: 1,
    });
    return `${p > 0 ? "+" : p < 0 ? "−" : ""}${txt}%`;
  };
  const subscriptionIncome = report.income_by_plan.reduce((s, p) => s + p.amount, 0);
  const totalIncome = report.income_total + report.product_sales_total;

  if (kind === "pnl") {
    const cur = data.comparison.current;
    const prev = data.comparison.previous;
    return (
      <>
        <Table head={[t("report_item"), t("report_total")]}>
          <tr>
            <td>{t("report_subscription_income")}</td>
            <td className="num">{money(subscriptionIncome)}</td>
          </tr>
          <tr>
            <td>{t("income_section")}</td>
            <td className="num">{money(report.other_income_total)}</td>
          </tr>
          <tr>
            <td>{t("debt_collected_month")}</td>
            <td className="num">{money(report.debt_collected_total)}</td>
          </tr>
          <tr>
            <td>{t("report_revenue")}</td>
            <td className="num">{money(report.product_sales_total)}</td>
          </tr>
          <tr className="report-total-row">
            <td>
              <strong>{t("income")}</strong>
            </td>
            <td className="num">
              <strong>{money(totalIncome)}</strong>
            </td>
          </tr>
          <tr>
            <td>{t("report_cogs")}</td>
            <td className="num">{money(report.product_cogs_total)}</td>
          </tr>
          <tr>
            <td>{t("expenses")}</td>
            <td className="num">{money(report.expense_total)}</td>
          </tr>
          <tr className="report-total-row">
            <td>
              <strong>{t("net_profit")}</strong>
            </td>
            <td className="num">
              <strong>{money(report.net)}</strong>
            </td>
          </tr>
        </Table>

        <h3 className="report-h3">{t("report_comparison_title")}</h3>
        <Table head={[t("report_item"), t("report_current"), t("report_previous"), t("report_change")]}>
          <tr>
            <td>{t("income_total")}</td>
            <td className="num">{money(cur.income_total)}</td>
            <td className="num">{money(prev.income_total)}</td>
            <td className="num">{change(cur.income_total, prev.income_total)}</td>
          </tr>
          <tr>
            <td>{t("expenses")}</td>
            <td className="num">{money(cur.expense_total)}</td>
            <td className="num">{money(prev.expense_total)}</td>
            <td className="num">{change(cur.expense_total, prev.expense_total)}</td>
          </tr>
          <tr className="report-total-row">
            <td>
              <strong>{t("net_profit")}</strong>
            </td>
            <td className="num">
              <strong>{money(cur.net)}</strong>
            </td>
            <td className="num">{money(prev.net)}</td>
            <td className="num">{change(cur.net, prev.net)}</td>
          </tr>
        </Table>
      </>
    );
  }

  if (kind === "income") {
    return (
      <>
        <h3 className="report-h3">{t("income_by_plan")}</h3>
        {report.income_by_plan.length === 0 ? (
          <p className="muted">{t("report_no_items")}</p>
        ) : (
          <Table head={[t("subscription_plan"), t("report_count"), t("report_total")]}>
            {report.income_by_plan.map((p) => (
              <tr key={p.plan_key}>
                <td>{planLabelByKey(t, p.plan_key, plans)}</td>
                <td className="num">{count(p.count)}</td>
                <td className="num">{money(p.amount)}</td>
              </tr>
            ))}
            <tr className="report-total-row">
              <td colSpan={2}>
                <strong>{t("report_total")}</strong>
              </td>
              <td className="num">
                <strong>{money(subscriptionIncome)}</strong>
              </td>
            </tr>
          </Table>
        )}

        <h3 className="report-h3">{t("report_income_by_class")}</h3>
        {data.income_by_class.length === 0 ? (
          <p className="muted">{t("report_no_items")}</p>
        ) : (
          <Table head={[t("class_for_member"), t("report_member_count"), t("report_sales_count"), t("report_total")]}>
            {data.income_by_class.map((c) => (
              <tr key={c.class_id}>
                <td>{c.name}</td>
                <td className="num">{count(c.member_count)}</td>
                <td className="num">{count(c.count)}</td>
                <td className="num">{money(c.amount)}</td>
              </tr>
            ))}
          </Table>
        )}
      </>
    );
  }

  if (kind === "receivables") {
    const r = data.receivables;
    const bucketLabel = (b: string) =>
      b === "0_30" ? t("report_aging_0_30") : b === "31_60" ? t("report_aging_31_60") : t("report_aging_61_plus");
    return (
      <>
        <div className="report-stats">
          <div>
            <span>{t("debt_outstanding_total")}</span>
            <strong>{money(r.total)}</strong>
          </div>
          <div>
            <span>{t("report_debt_count")}</span>
            <strong>{count(r.count)}</strong>
          </div>
          <div>
            <span>{t("report_debtor_count")}</span>
            <strong>{count(r.debtors)}</strong>
          </div>
        </div>
        <h3 className="report-h3">{t("report_aging")}</h3>
        <Table head={[t("report_aging"), t("report_count"), t("report_total")]}>
          {r.aging.map((a) => (
            <tr key={a.bucket}>
              <td>{bucketLabel(a.bucket)}</td>
              <td className="num">{count(a.count)}</td>
              <td className="num">{money(a.amount)}</td>
            </tr>
          ))}
        </Table>
        <h3 className="report-h3">{t("report_debt_list")}</h3>
        {r.items.length === 0 ? (
          <p className="muted">{t("report_no_items")}</p>
        ) : (
          <Table
            head={[
              t("receipt_member"),
              t("debt_description"),
              t("debt_date"),
              t("report_days_old"),
              t("debt_remaining_amount"),
            ]}
          >
            {r.items.map((it) => (
              <tr key={it.debt_id}>
                <td>{it.member_name}</td>
                <td>{it.title}</td>
                <td>{formatDate(it.incurred_on, lang)}</td>
                <td className="num">{count(it.days_old)}</td>
                <td className="num">{money(it.remaining)}</td>
              </tr>
            ))}
          </Table>
        )}
      </>
    );
  }

  if (kind === "products") {
    const p = data.products;
    return (
      <>
        <Table head={[t("report_item"), t("report_total")]}>
          <tr>
            <td>{t("report_revenue")}</td>
            <td className="num">{money(p.revenue)}</td>
          </tr>
          <tr>
            <td>{t("report_cogs")}</td>
            <td className="num">{money(p.cogs)}</td>
          </tr>
          <tr className="report-total-row">
            <td>
              <strong>{t("report_gross_profit")}</strong>
            </td>
            <td className="num">
              <strong>{money(p.gross_profit)}</strong>
            </td>
          </tr>
          <tr>
            <td>{t("report_purchases")}</td>
            <td className="num">
              {money(p.purchases_total)} · {count(p.purchases_count)}
            </td>
          </tr>
          <tr>
            <td>{t("report_inventory_value")}</td>
            <td className="num">{money(p.inventory_value)}</td>
          </tr>
          <tr>
            <td>{t("report_inventory_retail")}</td>
            <td className="num">{money(p.inventory_retail_value)}</td>
          </tr>
        </Table>

        <h3 className="report-h3">{t("report_top_products")}</h3>
        {p.top_products.length === 0 ? (
          <p className="muted">{t("report_no_sales")}</p>
        ) : (
          <Table head={[t("product_name"), t("report_col_qty_sold"), t("report_revenue"), t("report_profit")]}>
            {p.top_products.map((x) => (
              <tr key={x.product_id}>
                <td>{x.name}</td>
                <td className="num">{count(x.quantity)}</td>
                <td className="num">{money(x.revenue)}</td>
                <td className="num">{money(x.profit)}</td>
              </tr>
            ))}
          </Table>
        )}

        <h3 className="report-h3">{t("report_low_stock_title")}</h3>
        {p.low_stock.length === 0 ? (
          <p className="muted">{t("report_no_low_stock")}</p>
        ) : (
          <Table head={[t("product_name"), t("report_col_stock"), t("report_col_min"), t("report_col_status")]}>
            {p.low_stock.map((x) => (
              <tr key={x.product_id}>
                <td>{x.name}</td>
                <td className="num">{count(x.stock_qty)}</td>
                <td className="num">{count(x.min_stock)}</td>
                <td>{x.stock_qty <= 0 ? t("product_out_of_stock") : t("product_low_stock")}</td>
              </tr>
            ))}
          </Table>
        )}
      </>
    );
  }

  if (kind === "expenses") {
    const e = data.expenses;
    return (
      <>
        <div className="report-stats">
          <div>
            <span>{t("expenses")}</span>
            <strong>{money(e.total)}</strong>
          </div>
          <div>
            <span>{t("report_count")}</span>
            <strong>{count(e.count)}</strong>
          </div>
        </div>
        <h3 className="report-h3">{t("expense_by_category")}</h3>
        {e.by_category.length === 0 ? (
          <p className="muted">{t("report_no_items")}</p>
        ) : (
          <Table head={[t("expense_category"), t("report_count"), t("report_total")]}>
            {e.by_category.map((c) => (
              <tr key={c.category}>
                <td>{t(`cat_${c.category}`)}</td>
                <td className="num">{count(c.count)}</td>
                <td className="num">{money(c.amount)}</td>
              </tr>
            ))}
          </Table>
        )}

        <h3 className="report-h3">{t("report_monthly_trend")}</h3>
        <Table head={[t("month_label"), t("report_count"), t("report_total")]}>
          {e.months.map((m) => (
            <tr key={`${m.jy}-${m.jm}`}>
              <td>{monthName(m.jy, m.jm)}</td>
              <td className="num">{count(m.count)}</td>
              <td className="num">{money(m.amount)}</td>
            </tr>
          ))}
        </Table>

        <h3 className="report-h3">{t("report_top_expenses")}</h3>
        {e.top.length === 0 ? (
          <p className="muted">{t("report_no_items")}</p>
        ) : (
          <Table head={[t("expense_date"), t("expense_title"), t("expense_category"), t("expense_amount")]}>
            {e.top.map((x) => (
              <tr key={x.id}>
                <td>{formatDate(x.spent_on, lang)}</td>
                <td>{x.title}</td>
                <td>{t(`cat_${x.category}`)}</td>
                <td className="num">{money(x.amount)}</td>
              </tr>
            ))}
          </Table>
        )}
      </>
    );
  }

  if (kind === "cashflow") {
    const c = data.cashflow;
    return (
      <>
        <div className="report-stats">
          <div>
            <span>{t("report_inflow")}</span>
            <strong>{money(c.inflow)}</strong>
          </div>
          <div>
            <span>{t("report_outflow")}</span>
            <strong>{money(c.outflow)}</strong>
          </div>
          <div>
            <span>{t("report_net_cashflow")}</span>
            <strong>{money(c.net)}</strong>
          </div>
        </div>
        <h3 className="report-h3">{t("report_monthly_trend")}</h3>
        <Table
          head={[t("month_label"), t("report_inflow"), t("report_outflow"), t("report_net_cashflow")]}
        >
          {c.months.map((m) => (
            <tr key={`${m.jy}-${m.jm}`}>
              <td>{monthName(m.jy, m.jm)}</td>
              <td className="num">{money(m.inflow)}</td>
              <td className="num">{money(m.outflow)}</td>
              <td className="num">{money(m.net)}</td>
            </tr>
          ))}
        </Table>
      </>
    );
  }

  if (kind === "members") {
    const m = data.members;
    return (
      <>
        <div className="report-stats">
          <div>
            <span>{t("report_new_members")}</span>
            <strong>{count(m.new_count)}</strong>
          </div>
          <div>
            <span>{t("report_renewed")}</span>
            <strong>{count(m.renewed_count)}</strong>
          </div>
          <div>
            <span>{t("report_active_members")}</span>
            <strong>{count(m.active_count)}</strong>
          </div>
          <div>
            <span>{t("report_inactive_members")}</span>
            <strong>{count(m.inactive_count)}</strong>
          </div>
          <div>
            <span>{t("report_expired_members")}</span>
            <strong>{count(m.expired_count)}</strong>
          </div>
          <div>
            <span>{t("report_expiring_30")}</span>
            <strong>{count(m.expiring.length)}</strong>
          </div>
        </div>

        <h3 className="report-h3">{t("report_new_members")}</h3>
        {m.new_members.length === 0 ? (
          <p className="muted">{t("report_no_items")}</p>
        ) : (
          <Table head={[t("receipt_member"), t("member_since")]}>
            {m.new_members.map((x) => (
              <tr key={x.member_id}>
                <td>{x.name}</td>
                <td>{formatDate(x.created_at, lang)}</td>
              </tr>
            ))}
          </Table>
        )}

        <h3 className="report-h3">{t("report_expiring_30")}</h3>
        {m.expiring.length === 0 ? (
          <p className="muted">{t("report_no_items")}</p>
        ) : (
          <Table
            head={[t("receipt_member"), t("member_phone"), t("receipt_end"), t("report_days_left")]}
          >
            {m.expiring.map((x) => (
              <tr key={x.member_id}>
                <td>{x.name}</td>
                <td dir="ltr">{x.phone}</td>
                <td>{formatDate(x.end_date, lang)}</td>
                <td className="num">{count(x.days_left)}</td>
              </tr>
            ))}
          </Table>
        )}
      </>
    );
  }

  // comparison
  const cur = data.comparison.current;
  const prev = data.comparison.previous;
  const rows: { label: string; key: keyof typeof cur }[] = [
    { label: t("income_total"), key: "income_total" },
    { label: t("report_revenue"), key: "product_sales_total" },
    { label: t("expenses"), key: "expense_total" },
    { label: t("report_gross_profit"), key: "product_profit_total" },
    { label: t("debt_collected_month"), key: "debt_collected_total" },
    { label: t("net_profit"), key: "net" },
  ];
  return (
    <>
      <p className="muted small">
        {t("report_previous_period")}: {formatDate(data.comparison.from, lang)} —{" "}
        {formatDate(data.comparison.to, lang)}
      </p>
      <Table head={[t("report_item"), t("report_current"), t("report_previous"), t("report_change")]}>
        {rows.map((r) => (
          <tr key={r.key} className={r.key === "net" ? "report-total-row" : ""}>
            <td>{r.label}</td>
            <td className="num">{money(cur[r.key])}</td>
            <td className="num">{money(prev[r.key])}</td>
            <td className="num">{change(cur[r.key], prev[r.key])}</td>
          </tr>
        ))}
      </Table>
      <p className="muted small">
        {t("report_current")}: {formatDate(from, lang)} — {formatDate(to, lang)}
      </p>
    </>
  );
}
