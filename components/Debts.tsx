"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, DebtPaymentRow, DebtRow, DebtsOverview, Member, Plan } from "@/lib/api";
import { useConfirm } from "@/lib/confirm";
import { useI18n } from "@/lib/i18n";
import { formatDate } from "@/lib/jalali";
import { formatMoneyInput, formatToman, parseMoneyInput } from "@/lib/money";
import { fullName } from "@/lib/names";
import { planLabel, planLabelByKey } from "@/lib/plans";
import { toIso } from "@/lib/period";
import { num } from "@/lib/time";
import { MoneyInput, useAction, useErrorText, useSaveShortcut } from "./common";
import { JalaliDatePicker } from "./JalaliDatePicker";
import { Select } from "./Select";
import { AmountToggleButton, HIDDEN_NUMBER } from "./AmountToggle";
import { useToast } from "./Toast";
import { PrintDialog } from "./PrintDialog";

/**
 * Form for recording a debt. With `members` it asks which member owes the money (Accounting);
 * without it the debt belongs to `memberId` (the open member's profile).
 * The amount can come from a plan's monthly price times the months, or be typed freely.
 */
export function DebtForm({
  members,
  memberId,
  plans,
  hidden = false,
  onSaved,
}: {
  members?: Member[];
  memberId?: number;
  plans: Plan[];
  hidden?: boolean;
  onSaved: () => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const toast = useToast();
  const today = toIso(new Date());
  const [picked, setPicked] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [title, setTitle] = useState("");
  const [source, setSource] = useState(""); // "" = custom amount, otherwise a plan key
  const [months, setMonths] = useState(1);
  const [amount, setAmount] = useState("");
  const [date, setDate] = useState(today);
  const [busy, setBusy] = useState(false);
  const [touched, setTouched] = useState<{ title?: boolean; amount?: boolean }>({});

  const plan = plans.find((p) => p.key === source);
  const total = plan ? plan.price_toman * months : parseMoneyInput(amount);
  const shown = (text: string) => (hidden ? HIDDEN_NUMBER : text);
  const targetId = members ? (picked === "" ? null : Number(picked)) : memberId ?? null;
  const titleError =
    touched.title && (title.trim() === "" || title.trim().length > 100) ? t("err_debt_title") : "";
  const amountError =
    touched.amount && !plan && total <= 0
      ? t("err_amount")
      : plan && total <= 0
        ? t("err_plan_price_not_set")
        : "";

  // Filter the member list by name or phone; the picked member stays in the list.
  const norm = (s: string) =>
    s.trim().toLowerCase().replace(/ي/g, "ی").replace(/ك/g, "ک").replace(/ى/g, "ی");
  const needle = norm(memberSearch);
  const matchedMembers = members
    ? needle === ""
      ? members
      : members.filter((m) =>
          norm(`${fullName(m.first_name, m.last_name)} ${m.phone ?? ""}`).includes(needle),
        )
    : [];
  const pickedMember = members?.find((m) => String(m.id) === picked);
  const memberOptions =
    pickedMember && !matchedMembers.includes(pickedMember)
      ? [pickedMember, ...matchedMembers]
      : matchedMembers;

  function pickMember(m: Member) {
    setPicked(String(m.id));
    setMemberSearch("");
  }

  async function submit(e?: FormEvent) {
    e?.preventDefault();
    if (busy) return;
    if (targetId === null) return;
    setTouched({ title: true, amount: true });
    if (!title.trim()) {
      toast.error(t("err_debt_title"));
      return;
    }
    if (plan && total <= 0) {
      toast.error(t("err_plan_price_not_set"));
      return;
    }
    if (!plan && total <= 0) {
      toast.error(t("err_amount"));
      return;
    }
    setBusy(true);
    try {
      await api.addDebt({
        member_id: targetId,
        title: title.trim(),
        amount: total,
        incurred_on: date,
        plan_key: plan ? plan.key : null,
        months: plan ? months : null,
      });
      toast.success(t("toast_debt_added"));
      setTitle("");
      setAmount("");
      onSaved();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  // Only take over Ctrl+S once the form has something to save, so other forms on the
  // Accounting page keep their shortcut.
  useSaveShortcut(() => void submit(), busy || targetId === null || !title.trim() || total <= 0);

  const monthOptions = Array.from({ length: 24 }, (_, i) => ({
    value: String(i + 1),
    label: t("month_option", { n: num(i + 1, lang) }),
  }));

  return (
    <form className="panel" onSubmit={submit}>
      <h3 className="block-title">{t("debt_add")}</h3>
      <div className="debt-form-grid">
        {members && (
          <div className="field">
            <label htmlFor="debt-member">{t("debt_member")}</label>
            <input
              id="debt-member-search"
              className="input"
              placeholder={t("debt_member_search")}
              aria-label={t("debt_member_search")}
              value={memberSearch}
              onChange={(e) => setMemberSearch(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && needle !== "" && matchedMembers.length > 0) {
                  e.preventDefault();
                  pickMember(matchedMembers[0]);
                }
              }}
            />
            {needle !== "" && matchedMembers.length > 0 && (
              <div className="member-results" role="listbox" aria-label={t("debt_member_search")}>
                {matchedMembers.map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    role="option"
                    aria-selected={String(m.id) === picked}
                    className="member-result"
                    onClick={() => pickMember(m)}
                  >
                    <span>{fullName(m.first_name, m.last_name)}</span>
                    {m.debt_total > 0 && (
                      <span className="muted small">
                        {t("debt_badge", { amount: shown(formatToman(m.debt_total, lang)) })}
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
            <Select
              id="debt-member"
              value={picked}
              ariaLabel={t("debt_member")}
              onChange={setPicked}
              options={[
                { value: "", label: t("debt_pick_member") },
                ...memberOptions.map((m) => ({
                  value: String(m.id),
                  label: `${fullName(m.first_name, m.last_name)}${m.debt_total > 0 ? ` · ${t("debt_badge", { amount: shown(formatToman(m.debt_total, lang)) })}` : ""}`,
                })),
              ]}
            />
            {needle !== "" && memberOptions.length === 0 && (
              <span className="muted small">{t("no_members_filtered")}</span>
            )}
          </div>
        )}

        <div className="field">
          <label htmlFor="debt-title">{t("debt_description")}</label>
          <input
            id="debt-title"
            className="input"
            placeholder={t("debt_description_ph")}
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            onBlur={() => setTouched((p) => ({ ...p, title: true }))}
            aria-invalid={!!titleError}
            aria-describedby={titleError ? "debt-title-error" : undefined}
          />
          {titleError && (
            <p id="debt-title-error" className="field-error" role="alert">
              {titleError}
            </p>
          )}
        </div>

        <div className="field">
          <label htmlFor="debt-source">{t("debt_amount_source")}</label>
          <Select
            id="debt-source"
            value={source}
            ariaLabel={t("debt_amount_source")}
            onChange={(v) => {
              setSource(v);
              setMonths(1);
            }}
            options={[
              { value: "", label: t("debt_custom_amount") },
              ...plans.map((p) => ({
                value: p.key,
                label: hidden
                  ? planLabel(t, p)
                  : `${planLabel(t, p)} · ${formatToman(p.price_toman, lang)}`,
              })),
            ]}
          />
        </div>

        {plan ? (
          <div className="field">
            <label htmlFor="debt-months">{t("months")}</label>
            <Select
              id="debt-months"
              value={String(months)}
              ariaLabel={t("months")}
              onChange={(v) => setMonths(Number(v))}
              options={monthOptions}
            />
          </div>
        ) : (
          <div className="field">
            <label htmlFor="debt-amount">{t("debt_amount")}</label>
            <MoneyInput
              id="debt-amount"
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
        )}

        <div className="field">
          <label htmlFor="debt-date">{t("debt_date")}</label>
          <JalaliDatePicker id="debt-date" value={date} max={today} onChange={setDate} />
        </div>

        <div className="field">
          <span className="label-text">{t("price_preview")}</span>
          <div className="duration-chip">
            {plan
              ? total > 0
                ? shown(formatToman(total, lang))
                : t("price_not_set")
              : total > 0
                ? shown(formatToman(total, lang))
                : "—"}
          </div>
        </div>
      </div>
      <div className="row">
        <span />
        <button type="submit" className="btn btn-primary" disabled={busy || targetId === null}>
          {t("debt_add")}
        </button>
      </div>
    </form>
  );
}

/** One debt with its payments, an inline "receive payment" form and void buttons. */
export function DebtItem({
  debt,
  manager,
  showMember,
  plans,
  hidden = false,
  clubName,
  onChanged,
}: {
  debt: DebtRow;
  manager: boolean;
  showMember: boolean;
  plans: Plan[];
  hidden?: boolean;
  clubName?: string;
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const confirm = useConfirm();
  const run = useAction();
  const toast = useToast();
  const today = toIso(new Date());
  const [printOpen, setPrintOpen] = useState(false);
  const [payOpen, setPayOpen] = useState(false);
  const [payAmount, setPayAmount] = useState("");
  const [payDate, setPayDate] = useState(today);
  const [busy, setBusy] = useState(false);

  const open = !debt.voided && !debt.settled;
  const shown = (text: string) => (hidden ? HIDDEN_NUMBER : text);

  function openPay() {
    setPayAmount(formatMoneyInput(String(debt.remaining)));
    setPayDate(today);
    setPayOpen(true);
  }

  async function submitPay(e: FormEvent) {
    e.preventDefault();
    if (busy) return;
    const amount = parseMoneyInput(payAmount);
    if (amount <= 0) {
      toast.error(t("err_amount"));
      return;
    }
    setBusy(true);
    try {
      const left = await api.recordDebtPayment({ debt_id: debt.id, amount, paid_on: payDate });
      toast.success(left === 0 ? t("toast_debt_settled") : t("toast_debt_payment_saved"));
      setPayOpen(false);
      onChanged();
    } catch (err) {
      toast.error(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  async function voidDebt() {
    if (!(await confirm(t("confirm_void_debt"), t("void")))) return;
    const ok = await run(() => api.voidDebt(debt.id), "toast_debt_voided");
    if (ok) onChanged();
  }

  async function voidPayment(p: DebtPaymentRow) {
    if (!(await confirm(t("confirm_void_debt_payment"), t("void")))) return;
    const ok = await run(() => api.voidDebtPayment(p.id), "toast_debt_payment_voided");
    if (ok) onChanged();
  }

  return (
    <div className={`debt-item ${debt.voided ? "voided" : debt.settled ? "settled" : ""}`}>
      <div className="debt-head">
        <div>
          <strong>{debt.title}</strong>{" "}
          {debt.voided ? (
            <span className="pill off">{t("voided")}</span>
          ) : debt.settled ? (
            <span className="pill settled">{t("debt_settled")}</span>
          ) : (
            <span className="pill debt">{t("debt_open")}</span>
          )}
          <div className="muted small">
            {showMember && <>{debt.member_name} · </>}
            {t("debt_date")}: {formatDate(debt.incurred_on, lang)}
            {debt.plan_key && debt.months
              ? ` · ${planLabelByKey(t, debt.plan_key, plans)} · ${t("month_option", { n: num(debt.months, lang) })}`
              : ""}
            {debt.created_by ? ` · ${t("debt_recorded_by", { name: debt.created_by })}` : ""}
          </div>
        </div>
        <div className="actions">
          <button type="button" className="btn btn-small" onClick={() => setPrintOpen(true)}>
            {t("print_debt_receipt")}
          </button>
          {open && (
            <button type="button" className="btn btn-small btn-primary" onClick={() => (payOpen ? setPayOpen(false) : openPay())}>
              {t("debt_receive_payment")}
            </button>
          )}
          {manager && !debt.voided && debt.paid === 0 && (
            <button type="button" className="btn btn-small btn-danger" onClick={voidDebt}>
              {t("void")}
            </button>
          )}
        </div>
      </div>

      <div className="debt-amounts small">
        <span>
          {t("debt_total_amount")}: <strong className="num">{shown(formatToman(debt.amount, lang))}</strong>
        </span>
        {debt.paid > 0 && (
          <span>
            {t("debt_paid_amount")}: <span className="num">{shown(formatToman(debt.paid, lang))}</span>
          </span>
        )}
        {open && (
          <span className="debt-remaining">
            {t("debt_remaining_amount")}: <span className="num">{shown(formatToman(debt.remaining, lang))}</span>
          </span>
        )}
      </div>

      {payOpen && open && (
        <form className="debt-pay-form" onSubmit={submitPay}>
          <div className="field">
            <label htmlFor={`debt-pay-amount-${debt.id}`}>{t("debt_payment_amount")}</label>
            <MoneyInput id={`debt-pay-amount-${debt.id}`} value={payAmount} onChange={setPayAmount} />
          </div>
          <div className="field">
            <label htmlFor={`debt-pay-date-${debt.id}`}>{t("debt_payment_date")}</label>
            <JalaliDatePicker
              id={`debt-pay-date-${debt.id}`}
              value={payDate}
              max={today}
              onChange={setPayDate}
            />
          </div>
          <button type="submit" className="btn btn-primary" disabled={busy}>
            {t("debt_payment_save")}
          </button>
        </form>
      )}

      {printOpen && (
        <PrintDialog title={t("print_debt_receipt")} clubName={clubName} onClose={() => setPrintOpen(false)}>
          <table className="table report-table">
            <tbody>
              <tr>
                <td>{t("receipt_member")}</td>
                <td>{debt.member_name}</td>
              </tr>
              <tr>
                <td>{t("debt_description")}</td>
                <td>{debt.title}</td>
              </tr>
              <tr>
                <td>{t("debt_date")}</td>
                <td>{formatDate(debt.incurred_on, lang)}</td>
              </tr>
              <tr>
                <td>{t("debt_total_amount")}</td>
                <td className="num">{shown(formatToman(debt.amount, lang))}</td>
              </tr>
              <tr>
                <td>{t("debt_paid_amount")}</td>
                <td className="num">{shown(formatToman(debt.paid, lang))}</td>
              </tr>
              <tr className="report-total-row">
                <td>{t("debt_remaining_amount")}</td>
                <td className="num">{shown(formatToman(debt.remaining, lang))}</td>
              </tr>
            </tbody>
          </table>
          {debt.payments.length > 0 && (
            <>
              <h3 className="report-h3">{t("debt_payments_title")}</h3>
              <table className="table report-table">
                <thead>
                  <tr>
                    <th>{t("debt_payment_date")}</th>
                    <th className="num">{t("debt_payment_amount")}</th>
                  </tr>
                </thead>
                <tbody>
                  {debt.payments.map((p) => (
                    <tr key={p.id}>
                      <td>
                        {formatDate(p.paid_on, lang)}
                        {p.voided ? ` (${t("voided")})` : ""}
                      </td>
                      <td className="num">{shown(formatToman(p.amount, lang))}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </>
          )}
        </PrintDialog>
      )}

      {debt.payments.length > 0 && (
        <ul className="debt-payments">
          {debt.payments.map((p) => (
            <li key={p.id} className={`debt-payment-row ${p.voided ? "struck" : ""}`}>
              <span>
                {formatDate(p.paid_on, lang)} · <span className="num">{shown(formatToman(p.amount, lang))}</span>
                {p.created_by ? <span className="muted"> · {t("debt_received_by", { name: p.created_by })}</span> : null}
                {p.voided && (
                  <>
                    {" "}
                    <span className="pill off">{t("voided")}</span>
                  </>
                )}
              </span>
              {manager && !p.voided && (
                <button type="button" className="btn btn-small btn-danger" onClick={() => voidPayment(p)}>
                  {t("void")}
                </button>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

/** Debts block inside a member's details: total owed, add form, list of debts. */
export function MemberDebts({
  memberId,
  manager,
  plans,
  clubName,
  version,
  onChanged,
}: {
  memberId: number;
  manager: boolean;
  plans: Plan[];
  clubName?: string;
  version: number;
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const [debts, setDebts] = useState<DebtRow[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    api
      .listMemberDebts(memberId)
      .then((rows) => {
        if (cancelled) return;
        setDebts(rows);
        setError("");
      })
      .catch((e) => {
        if (!cancelled) setError(errorText(e));
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId, version]);

  const total = debts.filter((d) => !d.voided).reduce((sum, d) => sum + d.remaining, 0);

  return (
    <div className="detail-block wide">
      <div className="block-head">
        <span className="block-title">{t("debts_title")}</span>
        {total > 0 ? (
          <span className="pill debt">{t("debt_badge", { amount: formatToman(total, lang) })}</span>
        ) : (
          <span className="pill settled">{t("debt_free")}</span>
        )}
      </div>

      <DebtForm memberId={memberId} plans={plans} onSaved={onChanged} />

      {debts.length === 0 ? (
        <p className="muted small">{t("debt_none")}</p>
      ) : (
        <div className="stack">
          {debts.map((d) => (
            <DebtItem key={d.id} debt={d} manager={manager} showMember={false} plans={plans} clubName={clubName} onChanged={onChanged} />
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

/** Accounting section: all debts, a form to add one, and this month's debt payments. */
export function AccountingDebts({
  overview,
  clubName,
  version,
  onChanged,
}: {
  overview: DebtsOverview | null;
  clubName?: string;
  version: number;
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const run = useAction();
  const confirm = useConfirm();
  const [members, setMembers] = useState<Member[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [hidden, setHidden] = useState(true);
  const shown = (text: string) => (hidden ? HIDDEN_NUMBER : text);

  useEffect(() => {
    api.listMembers("").then(setMembers).catch(() => {});
    api.listPlans().then(setPlans).catch(() => {});
    // Refresh the member list (debt totals in the picker) whenever something changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  async function voidPayment(p: DebtPaymentRow) {
    if (!(await confirm(t("confirm_void_debt_payment"), t("void")))) return;
    const ok = await run(() => api.voidDebtPayment(p.id), "toast_debt_payment_voided");
    if (ok) onChanged();
  }

  const titleOf = (debtId: number) => overview?.debts.find((d) => d.id === debtId)?.title ?? "";

  return (
    <section className="section">
      <div className="row">
        <h2 className="subtitle">{t("debts_title")}</h2>
        <div className="inline-form">
          {overview && (
            <span className="duration-chip">
              {t("debt_outstanding_total")}: {shown(formatToman(overview.outstanding_total, lang))}
            </span>
          )}
          <AmountToggleButton hidden={hidden} onToggle={() => setHidden((v) => !v)} />
        </div>
      </div>
      <p className="muted small">{t("debts_note")}</p>

      <DebtForm members={members} plans={plans} hidden={hidden} onSaved={onChanged} />

      {!overview ? (
        <p className="muted">{t("loading")}</p>
      ) : (
        <>
          {overview.debts.length === 0 ? (
            <p className="muted">{t("debt_none")}</p>
          ) : (
            <div className="stack">
              {overview.debts.map((d) => (
                <DebtItem key={d.id} debt={d} manager showMember plans={plans} hidden={hidden} clubName={clubName} onChanged={onChanged} />
              ))}
            </div>
          )}

          <div className="panel">
            <h3 className="block-title">{t("debt_collected_section")}</h3>
            {overview.collected.length === 0 ? (
              <p className="muted small">{t("debt_collected_none")}</p>
            ) : (
              <ul className="debt-payments">
                {overview.collected.map((p) => (
                  <li key={p.id} className="debt-payment-row">
                    <span>
                      <strong>{formatDate(p.paid_on, lang)}</strong> · {p.member_name} · {titleOf(p.debt_id)} ·{" "}
                      <span className="num">{shown(formatToman(p.amount, lang))}</span>
                      {p.created_by ? <span className="muted"> · {t("debt_received_by", { name: p.created_by })}</span> : null}
                    </span>
                    <button type="button" className="btn btn-small btn-danger" onClick={() => voidPayment(p)}>
                      {t("void")}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {overview.collected.length > 0 && (
              <div className="muted small">
                {t("debt_collected_summary", {
                  amount: shown(formatToman(overview.collected_total, lang)),
                  n: num(overview.collected_count, lang),
                })}
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
