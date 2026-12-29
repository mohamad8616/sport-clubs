"use client";

import { useEffect, useState } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { api, DashboardSummary, SmartAlerts } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { formatDate, toEnglishDigits, toPersianDigits } from "@/lib/jalali";
import { formatToman } from "@/lib/money";
import { fullName } from "@/lib/names";
import { num } from "@/lib/time";
import { useErrorText } from "./common";
import { AmountToggleButton, HIDDEN_NUMBER } from "./AmountToggle";
import { BadDatesPanel } from "./DateFix";
import { Select } from "./Select";
import { useToast } from "./Toast";
import type { View } from "./Shell";

/** Home screen: live club counts, today's finances (managers), and an expiring-member call list. */
export function Dashboard({
  manager,
  onView,
}: {
  manager: boolean;
  onView?: (view: View) => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const toast = useToast();
  const [days, setDays] = useState(() => {
    try {
      const saved = Number(localStorage.getItem("gym:dash-days"));
      if ([7, 14, 30].includes(saved)) return saved;
    } catch {
      /* storage unavailable */
    }
    return 7;
  });
  const [data, setData] = useState<DashboardSummary | null>(null);
  const [alerts, setAlerts] = useState<SmartAlerts | null>(null);
  // Today's money amounts start hidden; the manager can show them with the button.
  const [hideNumbers, setHideNumbers] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const d = await api.dashboardSummary(days);
        if (cancelled) return;
        setData(d);
        setError("");
      } catch (e) {
        if (!cancelled) setError(errorText(e));
      }
    }
    load();
    if (manager) {
      api
        .smartAlerts()
        .then((a) => {
          if (!cancelled) setAlerts(a);
        })
        .catch(() => {});
    }
    const timer = setInterval(load, 30000);
    return () => {
      cancelled = true;
      clearInterval(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [days]);

  useEffect(() => {
    try {
      localStorage.setItem("gym:dash-days", String(days));
    } catch {
      /* storage unavailable */
    }
  }, [days]);

  const digit = (n: number) => (lang === "fa" ? toPersianDigits(n) : String(n));
  const reminderText = (r: DashboardSummary["expiring"][number]) =>
    t("reminder_message", {
      name: fullName(r.first_name, r.last_name),
      date: formatDate(r.end_date, lang),
    });

  async function copyText(text: string) {
    try {
      await navigator.clipboard.writeText(text);
      toast.success(t("toast_reminder_copied"));
    } catch {
      toast.error(t("toast_copy_failed"));
    }
  }

  async function sendWhatsApp(phone: string, text: string) {
    const digits = toEnglishDigits(phone).replace(/\D/g, "");
    if (!digits) {
      toast.error(t("err_phone"));
      return;
    }
    try {
      await openUrl(`https://wa.me/${digits}?text=${encodeURIComponent(text)}`);
    } catch {
      toast.error(t("toast_copy_failed"));
    }
  }

  async function sendSms(phone: string, text: string) {
    const clean = toEnglishDigits(phone).replace(/[^\d+]/g, "");
    if (!clean) {
      toast.error(t("err_phone"));
      return;
    }
    try {
      await openUrl(`sms:${clean}?body=${encodeURIComponent(text)}`);
    } catch {
      toast.error(t("toast_copy_failed"));
    }
  }

  return (
    <section className="section">
      <h1>{t("dash_title")}</h1>

      {error && <p className="error">{error}</p>}
      {!data ? (
        <p className="muted">{t("loading")}</p>
      ) : (
        <>
          <div className="stat-grid">
            <div className="stat">
              <span className="stat-label">{t("dash_active_members")}</span>
              <span className="stat-value">{num(data.active_members, lang)}</span>
              <span className="muted small">{t("dash_total_members", { n: num(data.total_members, lang) })}</span>
            </div>
            <div className="stat">
              <span className="stat-label">{t("checked_in_today")}</span>
              <span className="stat-value">{num(data.checked_in_today, lang)}</span>
            </div>
            {manager ? (
              <div className={`stat ${data.today_net >= 0 ? "stat-good" : "stat-bad"}`}>
                <div className="block-head">
                  <span className="stat-label">{t("dash_today_net")}</span>
                  <AmountToggleButton hidden={hideNumbers} onToggle={() => setHideNumbers((v) => !v)} />
                </div>
                <span className="stat-value">
                  {hideNumbers ? HIDDEN_NUMBER : formatToman(data.today_net, lang)}
                </span>
                <span className="muted small">
                  {t("income")}:{" "}
                  {hideNumbers
                    ? HIDDEN_NUMBER
                    : formatToman(data.today_income + data.today_product_sales, lang)}{" "}
                  · {t("expenses")}:{" "}
                  {hideNumbers ? HIDDEN_NUMBER : formatToman(data.today_expenses, lang)}
                </span>
                {data.today_product_profit !== 0 && (
                  <span className="muted small advanced-hint">
                    {t("dash_products_profit", {
                      amount: hideNumbers
                        ? HIDDEN_NUMBER
                        : formatToman(data.today_product_profit, lang),
                    })}
                  </span>
                )}
              </div>
            ) : (
              <div className="stat">
                <span className="stat-label">{t("status_ending")}</span>
                <span className="stat-value">{num(data.expiring.length, lang)}</span>
              </div>
            )}
          </div>

          {manager && <BadDatesPanel />}

          {manager && alerts && (
            <div className="panel">
              <div className="block-head">
                <h2 className="subtitle">{t("alerts_title")}</h2>
              </div>
              <p className="muted small">{t("alerts_note")}</p>
              <div className="alert-grid">
                <div className="stat">
                  <span className="stat-label">{t("alerts_old_debts")}</span>
                  <span className="stat-value">{num(alerts.old_debts.length, lang)}</span>
                  <button type="button" className="btn btn-small" onClick={() => onView?.("accounting")}>
                    {t("alerts_open")}
                  </button>
                </div>
                <div className="stat">
                  <span className="stat-label">{t("alerts_unrenewed")}</span>
                  <span className="stat-value">{num(alerts.unrenewed.length, lang)}</span>
                  <button type="button" className="btn btn-small" onClick={() => onView?.("members")}>
                    {t("alerts_open")}
                  </button>
                </div>
                <div className="stat">
                  <span className="stat-label">{t("alerts_low_stock")}</span>
                  <span className="stat-value">{num(alerts.low_stock.length, lang)}</span>
                  <button type="button" className="btn btn-small" onClick={() => onView?.("products")}>
                    {t("alerts_open")}
                  </button>
                </div>
              </div>
              {alerts.old_debts.length === 0 && alerts.unrenewed.length === 0 && alerts.low_stock.length === 0 && (
                <p className="muted small">{t("alerts_none")}</p>
              )}
              {alerts.old_debts.length > 0 && (
                <>
                  <h3 className="report-h3">{t("alerts_old_debts")}</h3>
                  <div className="list">
                    {alerts.old_debts.slice(0, 5).map((d) => (
                      <div key={d.id} className="list-item">
                        <span>
                          <strong>{d.member_name}</strong> · {d.title}
                        </span>
                        <span className="muted small">
                          {hideNumbers ? HIDDEN_NUMBER : formatToman(d.remaining, lang)} ·{" "}
                          {t("alerts_days_old", { n: digit(d.days_old) })}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {alerts.unrenewed.length > 0 && (
                <>
                  <h3 className="report-h3">{t("alerts_unrenewed")}</h3>
                  <div className="list">
                    {alerts.unrenewed.slice(0, 5).map((u) => (
                      <div key={u.member_id} className="list-item">
                        <span>
                          <strong>{u.member_name}</strong>
                          {u.phone ? ` · ${u.phone}` : ""}
                        </span>
                        <span className="muted small">
                          {u.end_date
                            ? t("alerts_overdue", { n: digit(Math.max(0, u.days_overdue)) })
                            : t("alerts_no_subscription")}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
              {alerts.low_stock.length > 0 && (
                <>
                  <h3 className="report-h3">{t("alerts_low_stock")}</h3>
                  <div className="list">
                    {alerts.low_stock.slice(0, 5).map((p) => (
                      <div key={p.id} className="list-item">
                        <strong>{p.name}</strong>
                        <span className="muted small">
                          {t("alerts_stock", {
                            stock: digit(p.stock_qty),
                            min: digit(p.min_stock),
                          })}
                        </span>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          )}

          <div className="panel">
            <div className="row">
              <h2 className="subtitle">{t("dash_expiring_title")}</h2>
              <div className="inline-form">
                {data.expiring.length > 0 && (
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => void copyText(data.expiring.map(reminderText).join("\n"))}
                  >
                    {t("reminder_copy_all")}
                  </button>
                )}
                <Select
                  ariaLabel={t("dash_expiring_title")}
                  value={String(days)}
                  onChange={(v) => setDays(Number(v))}
                  options={[7, 14, 30].map((d) => ({
                    value: String(d),
                    label: t("dash_next_days", { n: digit(d) }),
                  }))}
                />
              </div>
            </div>

            {data.expiring.length === 0 ? (
              <p className="muted">{t("dash_expiring_empty")}</p>
            ) : (
              <table className="table">
                <thead>
                  <tr>
                    <th>{t("dash_col_member")}</th>
                    <th>{t("dash_col_phone")}</th>
                    <th>{t("dash_col_end")}</th>
                    <th>{t("dash_col_left")}</th>
                    <th />
                  </tr>
                </thead>
                <tbody>
                  {data.expiring.map((r) => (
                    <tr key={r.member_id}>
                      <td>
                        <strong>{fullName(r.first_name, r.last_name)}</strong>
                      </td>
                      <td dir="ltr" className="num">
                        {r.phone || "—"}
                      </td>
                      <td>{formatDate(r.end_date, lang)}</td>
                      <td>
                        <span className="pill next">{t("dash_days_left", { n: digit(r.days_left) })}</span>
                      </td>
                      <td className="num">
                        <span className="actions">
                          <button
                            type="button"
                            className="btn btn-small"
                            onClick={() => void sendWhatsApp(r.phone, reminderText(r))}
                          >
                            {t("reminder_whatsapp")}
                          </button>
                          <button
                            type="button"
                            className="btn btn-small"
                            onClick={() => void sendSms(r.phone, reminderText(r))}
                          >
                            {t("reminder_sms")}
                          </button>
                          <button
                            type="button"
                            className="btn btn-small"
                            onClick={() => void copyText(reminderText(r))}
                          >
                            {t("reminder_copy")}
                          </button>
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </div>
        </>
      )}
    </section>
  );
}
