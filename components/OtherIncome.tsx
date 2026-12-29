"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, IncomeRow, Member, Service, ServiceIncome } from "@/lib/api";
import { useConfirm } from "@/lib/confirm";
import { useI18n } from "@/lib/i18n";
import { formatToman, parseMoneyInput } from "@/lib/money";
import { fullName } from "@/lib/names";
import { toIso } from "@/lib/period";
import { num } from "@/lib/time";
import { MoneyInput, useAction, useErrorText, useSaveShortcut } from "./common";
import { Select } from "./Select";
import { AmountToggleButton, HIDDEN_NUMBER } from "./AmountToggle";

/** Accounting: income that is not a subscription (private classes, tips, other services). */
export function OtherIncome({
  from,
  to,
  version,
  onChanged,
}: {
  from: string;
  to: string;
  version: number;
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const confirm = useConfirm();

  const [services, setServices] = useState<Service[]>([]);
  const [members, setMembers] = useState<Member[]>([]);
  const [rows, setRows] = useState<IncomeRow[]>([]);
  const [error, setError] = useState("");

  const [serviceId, setServiceId] = useState(""); // "" means a custom amount
  const [quantity, setQuantity] = useState(1);
  const [title, setTitle] = useState("");
  const [amount, setAmount] = useState("");
  const [memberId, setMemberId] = useState("");
  const [date, setDate] = useState(() => {
    const now = toIso(new Date());
    return now >= from && now <= to ? now : from;
  });
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  const shown = (text: string) => (hidden ? HIDDEN_NUMBER : text);

  useEffect(() => {
    api
      .listServices()
      .then(setServices)
      .catch((e) => setError(errorText(e)));
    api.listMembers("").then(setMembers).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    api
      .listIncome(from, to)
      .then((r) => {
        setRows(r);
        setError("");
      })
      .catch((e) => setError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [from, to, version]);

  const service = services.find((s) => s.active && String(s.id) === serviceId);
  const total = service ? service.price_toman * quantity : parseMoneyInput(amount);

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy || total <= 0) return;
    setBusy(true);
    const input = {
      income_on: date,
      service_id: service ? service.id : null,
      title: title.trim() || (service ? service.name : title),
      member_id: memberId === "" ? null : Number(memberId),
      quantity: service ? quantity : 1,
      amount: total,
    };
    const ok = await run(() => api.addIncome(input), "toast_income_added");
    setBusy(false);
    if (ok) {
      setTitle("");
      setAmount("");
      setQuantity(1);
      setMemberId("");
      onChanged();
    }
  }

  async function remove(r: IncomeRow) {
    if (!(await confirm(t("confirm_delete_income"), t("delete")))) return;
    const ok = await run(() => api.deleteIncome(r.id), "toast_income_deleted");
    if (ok) onChanged();
  }

  useSaveShortcut(() => void submit(), busy || total <= 0);

  // Totals per service title for the breakdown.
  const byService: ServiceIncome[] = Object.values(
    rows.reduce<Record<string, ServiceIncome>>((acc, r) => {
      const cur = acc[r.title] ?? { title: r.title, amount: 0, count: 0 };
      cur.amount += r.amount;
      cur.count += 1;
      acc[r.title] = cur;
      return acc;
    }, {}),
  ).sort((a, b) => b.amount - a.amount);

  const sum = rows.reduce((s, r) => s + r.amount, 0);

  return (
    <section className="section">
      <div className="block-head">
        <h2 className="subtitle">{t("income_section")}</h2>
        <AmountToggleButton hidden={hidden} onToggle={() => setHidden((v) => !v)} />
      </div>
      <p className="muted small">{t("income_note")}</p>

      <form className="panel" onSubmit={submit}>
        <div className="grid-2">
          <div className="field">
            <label htmlFor="inc-service">{t("income_service")}</label>
            <Select
              id="inc-service"
              value={serviceId}
              onChange={(v) => {
                setServiceId(v);
                setQuantity(1);
              }}
              options={[
                { value: "", label: t("income_custom") },
                ...services
                  .filter((x) => x.active)
                  .map((x) => ({
                    value: String(x.id),
                    label: hidden ? x.name : `${x.name} · ${formatToman(x.price_toman, lang)}`,
                  })),
              ]}
            />
          </div>

          <div className="field">
            <label htmlFor="inc-member">{t("income_member")}</label>
            <Select
              id="inc-member"
              value={memberId}
              onChange={setMemberId}
              options={[
                { value: "", label: t("income_no_member") },
                ...members.map((m) => ({ value: String(m.id), label: fullName(m.first_name, m.last_name) })),
              ]}
            />
          </div>

          {service ? (
            <div className="field">
              <label htmlFor="inc-qty">{t("income_quantity")}</label>
              <Select
                id="inc-qty"
                value={String(quantity)}
                onChange={(v) => setQuantity(Number(v))}
                options={Array.from({ length: 20 }, (_, i) => ({ value: String(i + 1), label: num(i + 1, lang) }))}
              />
            </div>
          ) : (
            <div className="field">
              <label htmlFor="inc-title">{t("income_description")}</label>
              <input
                id="inc-title"
                className="input"
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                required
              />
            </div>
          )}

          {!service && (
            <div className="field">
              <label htmlFor="inc-amount">{t("income_amount")}</label>
              <MoneyInput
                id="inc-amount"
                className="input"
                value={amount}
                onChange={setAmount}
              />
            </div>
          )}

          <div className="field">
            <label htmlFor="inc-date">{t("income_date")}</label>
            <input
              id="inc-date"
              type="date"
              dir="ltr"
              className="input"
              value={date}
              min={from}
              max={to}
              onChange={(e) => setDate(e.target.value)}
            />
          </div>
        </div>

        <div className="duration-chip">
          {t("income_total")}: {total > 0 ? shown(formatToman(total, lang)) : "—"}
        </div>

        {error && <p className="error">{error}</p>}
        <div className="row">
          <span />
          <button type="submit" className="btn btn-primary" disabled={busy || total <= 0}>
            {t("income_add")}
          </button>
        </div>
      </form>

      {rows.length === 0 ? (
        <p className="muted">{t("income_none")}</p>
      ) : (
        <>
          <div className="panel">
            <div className="block-head">
              <h3 className="block-title">{t("income_breakdown")}</h3>
            </div>
            <table className="table">
              <tbody>
                {byService.map((s) => (
                  <tr key={s.title}>
                    <td>{s.title}</td>
                    <td className="muted small">{t("sales_count", { n: num(s.count, lang) })}</td>
                    <td className="num">{shown(formatToman(s.amount, lang))}</td>
                  </tr>
                ))}
                <tr>
                  <td>
                    <strong>{t("income_total")}</strong>
                  </td>
                  <td />
                  <td className="num">
                    <strong>{shown(formatToman(sum, lang))}</strong>
                  </td>
                </tr>
              </tbody>
            </table>
          </div>

          <div className="list">
            {rows.map((r) => (
              <div key={r.id} className="list-item">
                <div>
                  <strong>{r.title}</strong>
                  <div className="muted small">
                    {r.income_on}
                    {r.member ? ` · ${r.member}` : ""}
                    {r.quantity > 1 ? ` · ${num(r.quantity, lang)}×` : ""}
                  </div>
                </div>
                <div className="actions">
                  <span className="num">{shown(formatToman(r.amount, lang))}</span>
                  <button type="button" className="btn btn-small btn-danger" onClick={() => remove(r)}>
                    {t("delete")}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </>
      )}
    </section>
  );
}
