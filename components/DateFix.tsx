"use client";

import { useEffect, useState } from "react";
import { api, BadDates } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/jalali";
import { toIso } from "@/lib/period";
import { num } from "@/lib/time";
import { useErrorText } from "./common";
import { JalaliDatePicker } from "./JalaliDatePicker";
import { useToast } from "./Toast";

function planText(t: (key: string) => string, key: string, name: string) {
  return name.trim() || t(`plan_${key}`);
}

function itemCount(d: BadDates) {
  return (
    (d.created_at_wrong ? 1 : 0) + d.subscriptions.length + d.debts.length + d.debt_payments.length
  );
}

/** Form that corrects the future dates of one member. Shown only when such dates exist. */
export function DateFixForm({ data, onFixed }: { data: BadDates; onFixed: () => void }) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const toast = useToast();
  const today = toIso(new Date());
  const [createdAt, setCreatedAt] = useState(today);
  const [subDates, setSubDates] = useState<Record<number, string>>(() =>
    Object.fromEntries(data.subscriptions.map((s) => [s.id, today])),
  );
  const [debtDates, setDebtDates] = useState<Record<number, string>>(() =>
    Object.fromEntries(data.debts.map((d) => [d.id, today])),
  );
  const [payDates, setPayDates] = useState<Record<number, string>>(() =>
    Object.fromEntries(data.debt_payments.map((p) => [p.id, today])),
  );
  const [busy, setBusy] = useState(false);

  async function submit() {
    if (busy) return;
    setBusy(true);
    try {
      await api.fixMemberDates({
        member_id: data.member_id,
        created_at: data.created_at_wrong ? createdAt : null,
        subscriptions: data.subscriptions.map((s) => ({ id: s.id, date: subDates[s.id] })),
        debts: data.debts.map((d) => ({ id: d.id, date: debtDates[d.id] })),
        debt_payments: data.debt_payments.map((p) => ({ id: p.id, date: payDates[p.id] })),
      });
      toast.success(t("toast_dates_fixed"));
      onFixed();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="detail-block wide date-fix">
      <div className="block-head">
        <span className="block-title">{t("fix_dates_title")}</span>
      </div>
      <p className="muted small">{t("fix_dates_note")}</p>
      <div className="grid-2">
        {data.created_at_wrong && (
          <div className="field">
            <label htmlFor={`fix-created-${data.member_id}`}>
              {t("membership_date")} — {formatDate(data.created_at.slice(0, 10), lang)}
            </label>
            <JalaliDatePicker
              id={`fix-created-${data.member_id}`}
              value={createdAt}
              min="2000-01-01"
              max={today}
              onChange={setCreatedAt}
            />
          </div>
        )}
        {data.subscriptions.map((s) => (
          <div key={`sub-${s.id}`} className="field">
            <label htmlFor={`fix-sub-${data.member_id}-${s.id}`}>
              {t("payment_date")} · {planText(t, s.plan_key, s.plan_name)} ·{" "}
              {t("month_option", { n: num(s.months, lang) })} — {formatDate(s.paid_on.slice(0, 10), lang)}
            </label>
            <JalaliDatePicker
              id={`fix-sub-${data.member_id}-${s.id}`}
              value={subDates[s.id] ?? today}
              min="2000-01-01"
              max={today}
              onChange={(v) => setSubDates((prev) => ({ ...prev, [s.id]: v }))}
            />
          </div>
        ))}
        {data.debts.map((d) => (
          <div key={`debt-${d.id}`} className="field">
            <label htmlFor={`fix-debt-${data.member_id}-${d.id}`}>
              {t("debt_date")} — {d.title} — {formatDate(d.incurred_on.slice(0, 10), lang)}
            </label>
            <JalaliDatePicker
              id={`fix-debt-${data.member_id}-${d.id}`}
              value={debtDates[d.id] ?? today}
              min="2000-01-01"
              max={today}
              onChange={(v) => setDebtDates((prev) => ({ ...prev, [d.id]: v }))}
            />
          </div>
        ))}
        {data.debt_payments.map((p) => (
          <div key={`dp-${p.id}`} className="field">
            <label htmlFor={`fix-dp-${data.member_id}-${p.id}`}>
              {t("debt_payment_date")} — {p.title} — {formatDate(p.paid_on.slice(0, 10), lang)}
            </label>
            <JalaliDatePicker
              id={`fix-dp-${data.member_id}-${p.id}`}
              value={payDates[p.id] ?? today}
              min="2000-01-01"
              max={today}
              onChange={(v) => setPayDates((prev) => ({ ...prev, [p.id]: v }))}
            />
          </div>
        ))}
      </div>
      <div className="row">
        <span />
        <button type="button" className="btn btn-primary" disabled={busy} onClick={submit}>
          {t("fix_dates_save")}
        </button>
      </div>
    </div>
  );
}

/** Self-contained date correction block for one member (used in the member edit form). */
export function MemberDateFix({ memberId, onFixed }: { memberId: number; onFixed?: () => void }) {
  const [data, setData] = useState<BadDates | null>(null);

  useEffect(() => {
    let cancelled = false;
    api
      .memberBadDates(memberId)
      .then((d) => {
        if (!cancelled) setData(d);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [memberId]);

  if (!data) return null;
  return (
    <DateFixForm
      key={data.member_id}
      data={data}
      onFixed={() => {
        setData(null);
        onFixed?.();
      }}
    />
  );
}

/** Dashboard panel for managers: members whose saved dates are in the future. */
export function BadDatesPanel() {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const [rows, setRows] = useState<BadDates[]>([]);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const [version, setVersion] = useState(0);

  useEffect(() => {
    let cancelled = false;
    api
      .badDatesOverview()
      .then((r) => {
        if (cancelled) return;
        setRows(r);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(errorText(e));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  if (rows.length === 0 && !error) return null;

  return (
    <div className="panel bad-dates-panel">
      <div className="block-head">
        <h2 className="subtitle">{t("dash_bad_dates_title")}</h2>
        {rows.length > 0 && <span className="pill off">{num(rows.length, lang)}</span>}
      </div>
      <p className="muted small">{t("dash_bad_dates_note")}</p>
      {error && <p className="error">{error}</p>}
      <div className="list">
        {rows.map((r) => (
          <div key={r.member_id} className="bad-dates-row">
            <div className="list-item">
              <strong>{r.member_name}</strong>
              <span className="actions">
                <span className="muted small">
                  {t("bad_dates_count", { n: num(itemCount(r), lang) })}
                </span>
                <button
                  type="button"
                  className="btn btn-small"
                  onClick={() => setOpenId(openId === r.member_id ? null : r.member_id)}
                >
                  {openId === r.member_id ? t("cancel") : t("fix_dates_action")}
                </button>
              </span>
            </div>
            {openId === r.member_id && (
              <DateFixForm
                key={r.member_id}
                data={r}
                onFixed={() => {
                  setOpenId(null);
                  setVersion((v) => v + 1);
                }}
              />
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
