"use client";

import { FormEvent, useEffect, useRef, useState } from "react";
import { api, Billing, ClassInfo, Member, Plan, SubscriptionRow } from "@/lib/api";
import { useConfirm } from "@/lib/confirm";
import { useI18n } from "@/lib/i18n";
import { formatDate, toPersianDigits } from "@/lib/jalali";
import { formatToman } from "@/lib/money";
import { fullName } from "@/lib/names";
import { formatTime } from "@/lib/time";
import { useAction, useErrorText } from "./common";
import { useToast } from "./Toast";
import { Select } from "./Select";
import { PaymentPill } from "./Payment";

export function Members({ martialArts, manager }: { martialArts: boolean; manager: boolean }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const [members, setMembers] = useState<Member[]>([]);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Member | "new" | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState("");
  const searchSeq = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function load(q: string) {
    const seq = ++searchSeq.current;
    try {
      const rows = await api.listMembers(q);
      if (seq !== searchSeq.current) return; // a newer search already finished
      setMembers(rows);
      setError("");
    } catch (e) {
      if (seq !== searchSeq.current) return;
      setError(errorText(e));
    }
  }

  useEffect(() => {
    load("");
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onSearch(value: string) {
    setSearch(value);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => load(value), 150);
  }

  async function toggleActive(m: Member) {
    const ok = await run(
      () => api.setMemberActive(m.id, !m.active),
      m.active ? "toast_member_deactivated" : "toast_member_activated",
    );
    if (ok) await load(search);
  }

  function closeForm() {
    setEditing(null);
    load(search);
  }

  return (
    <section className="section">
      <div className="row">
        <h1>{t("members_title")}</h1>
        <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
          {t("add_member")}
        </button>
      </div>

      {editing && (
        <MemberForm
          key={editing === "new" ? "new" : editing.id}
          member={editing === "new" ? null : editing}
          martialArts={martialArts}
          manager={manager}
          onDone={closeForm}
        />
      )}

      <input
        className="input"
        placeholder={t("search_members")}
        value={search}
        onChange={(e) => onSearch(e.target.value)}
      />

      {error && <p className="error">{error}</p>}

      {members.length === 0 ? (
        <p className="muted">{t("no_members")}</p>
      ) : (
        <div className="list">
          {members.map((m) => (
            <div key={m.id} className="stack-item">
              <div className={`list-item ${m.active ? "" : "inactive"}`}>
                <div>
                  <strong>{fullName(m.first_name, m.last_name)}</strong>{" "}
                  {m.is_guest && <span className="pill guest">{t("status_guest")}</span>}
                  {m.checked_in_today && <div className="muted small">{t("checked_in_today")}</div>}
                </div>
                <div className="actions">
                  <span className={`pill ${m.active ? "on" : "off"}`}>
                    {m.active ? t("status_active") : t("status_inactive")}
                  </span>
                  <button
                    type="button"
                    className="btn btn-small"
                    onClick={() => setOpenId(openId === m.id ? null : m.id)}
                  >
                    {openId === m.id ? t("hide_details") : t("details")}
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => setEditing(m)}>
                    {t("edit")}
                  </button>
                  <button type="button" className="btn btn-small" onClick={() => toggleActive(m)}>
                    {m.active ? t("deactivate") : t("activate")}
                  </button>
                </div>
              </div>
              {openId === m.id && (
                <MemberDetails member={m} martialArts={martialArts} manager={manager} />
              )}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

function MemberForm({
  member,
  martialArts,
  manager,
  onDone,
}: {
  member: Member | null;
  martialArts: boolean;
  manager: boolean;
  onDone: () => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const toast = useToast();
  const isNew = member === null;
  const [first, setFirst] = useState(member?.first_name ?? "");
  const [last, setLast] = useState(member?.last_name ?? "");
  const [guest, setGuest] = useState(member?.is_guest ?? false);

  // Data collected only when adding a new member.
  const [plans, setPlans] = useState<Plan[]>([]);
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [classId, setClassId] = useState("");
  const [paidNow, setPaidNow] = useState(false);
  const [planKey, setPlanKey] = useState("public");
  const [months, setMonths] = useState(1);

  // Set once the member has been created, so a retry never creates a second one.
  const [createdId, setCreatedId] = useState<number | null>(null);

  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (!isNew) return;
    api.listPlans().then(setPlans).catch(() => {});
    if (martialArts && manager) api.listClasses().then(setClasses).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const plan = plans.find((p) => p.key === planKey);
  const priceTotal = plan ? plan.price_toman * months : 0;
  const showSubscription = isNew && !guest;
  const showClass = isNew && martialArts && manager;
  const created = createdId !== null;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");

    if (member) {
      setBusy(true);
      const ok = await run(() => api.updateMember(member.id, first, last, guest), "toast_member_saved");
      if (ok) onDone();
      else setBusy(false);
      return;
    }

    if (showSubscription && paidNow && priceTotal <= 0) {
      setError(t("err_plan_price_not_set"));
      return;
    }

    setBusy(true);
    let id = createdId;
    if (id === null) {
      try {
        id = await api.createMember(first, last, guest);
        setCreatedId(id);
      } catch (err) {
        const msg = errorText(err);
        setError(msg);
        toast.error(msg);
        setBusy(false);
        return;
      }
    }

    // The member exists now; the extra steps run one by one and can be retried.
    try {
      if (showClass && classId !== "") {
        await api.setMemberClass(id, Number(classId));
      }
      if (showSubscription && paidNow) {
        await api.addSubscription(id, months, planKey);
      }
      toast.success(t("toast_member_saved"));
      onDone();
    } catch (err) {
      const msg = `${t("err_partial_member")} ${errorText(err)}`;
      setError(msg);
      toast.error(msg);
      setBusy(false);
    }
  }

  return (
    <form className="panel" onSubmit={submit}>
      <h2 className="subtitle">{isNew ? t("add_member") : t("edit")}</h2>

      <div className="grid-2">
        <div className="field">
          <label htmlFor="member-first">{t("first_name")}</label>
          <input
            id="member-first"
            className="input"
            value={first}
            onChange={(e) => setFirst(e.target.value)}
            autoFocus
            required
            disabled={created}
          />
        </div>
        <div className="field">
          <label htmlFor="member-last">{t("last_name_optional")}</label>
          <input
            id="member-last"
            className="input"
            value={last}
            onChange={(e) => setLast(e.target.value)}
            disabled={created}
          />
        </div>
      </div>

      <label className="toggle">
        <input
          type="checkbox"
          checked={guest}
          disabled={created}
          onChange={(e) => setGuest(e.target.checked)}
        />
        <span>
          <strong>{t("guest_label")}</strong>
          <span className="muted small"> — {t("guest_hint")}</span>
        </span>
      </label>

      {showClass && (
        <div className="field">
          <label htmlFor="member-class">{t("class_for_member")}</label>
          <Select
              id="member-class"
              value={classId}
              ariaLabel={t("class_for_member")}
              onChange={setClassId}
              options={[
                { value: "", label: t("no_class") },
                ...classes.map((c) => ({
                  value: String(c.id),
                  label: `${c.name} · ${c.weekdays.map((d) => t(`day_${d}`)).join(t("list_sep"))} ${formatTime(c.start_time, lang)}`,
                })),
              ]}
            />
        </div>
      )}

      {showSubscription && (
        <div className="detail-block">
          <label className="toggle">
            <input type="checkbox" checked={paidNow} onChange={(e) => setPaidNow(e.target.checked)} />
            <span>
              <strong>{t("member_subscription_now")}</strong>
            </span>
          </label>
          {paidNow && (
            <div className="grid-2">
              <div className="field">
                <label htmlFor="member-plan">{t("subscription_plan")}</label>
                <Select
                  id="member-plan"
                  value={planKey}
                  ariaLabel={t("subscription_plan")}
                  onChange={setPlanKey}
                  options={plans.map((p) => ({ value: p.key, label: t(`plan_${p.key}`) }))}
                />
              </div>
              <div className="field">
                <label htmlFor="member-months">{t("months")}</label>
                <Select
                  id="member-months"
                  value={String(months)}
                  ariaLabel={t("months")}
                  onChange={(v) => setMonths(Number(v))}
                  options={Array.from({ length: 24 }, (_, i) => ({
                    value: String(i + 1),
                    label: t("month_option", { n: lang === "fa" ? toPersianDigits(i + 1) : String(i + 1) }),
                  }))}
                />
              </div>
              <div className="field wide">
                <span className="label-text">{t("price_preview")}</span>
                <div className="duration-chip">
                  {priceTotal > 0 ? formatToman(priceTotal, lang) : t("price_not_set")}
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {created && <p className="muted small">{t("member_saved_note")}</p>}
      {error && <p className="error">{error}</p>}

      <div className="row">
        <button type="button" className="btn" onClick={onDone}>
          {t("cancel")}
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {created ? t("retry") : t("save")}
        </button>
      </div>
    </form>
  );
}

function SubscriptionHistory({
  memberId,
  manager,
  version,
  onChanged,
}: {
  memberId: number;
  manager: boolean;
  version: number;
  onChanged: () => void;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const confirm = useConfirm();
  const run = useAction();
  const [rows, setRows] = useState<SubscriptionRow[]>([]);
  const [error, setError] = useState("");

  useEffect(() => {
    api
      .listMemberSubscriptions(memberId)
      .then((r) => {
        setRows(r);
        setError("");
      })
      .catch((e) => setError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [memberId, version]);

  // Rows are newest first; only the newest sale that isn't voided can be voided.
  const latestId = rows.find((r) => !r.voided)?.id;

  async function voidIt(r: SubscriptionRow) {
    if (!(await confirm(t("confirm_void_subscription"), t("void")))) return;
    const ok = await run(() => api.voidSubscription(r.id), "toast_subscription_voided");
    if (ok) onChanged();
  }

  return (
    <div className="detail-block wide">
      <div className="block-head">
        <span className="block-title">{t("history_title")}</span>
      </div>
      {rows.length === 0 ? (
        <p className="muted small">{t("no_subscriptions")}</p>
      ) : (
        <div className="history">
          {rows.map((r) => (
            <div key={r.id} className={`history-row ${r.voided ? "struck" : ""}`}>
              <div>
                <strong>
                  {t(`plan_${r.plan_key}`)} · {t("month_option", { n: lang === "fa" ? toPersianDigits(r.months) : String(r.months) })}
                </strong>{" "}
                <span className="num">{r.amount > 0 ? formatToman(r.amount, lang) : ""}</span>
                <div className="muted small">
                  {formatDate(r.start_date, lang)} → {formatDate(r.end_date, lang)} ·{" "}
                  {r.sold_by
                    ? t("sold_on_by", { date: formatDate(r.sold_on, lang), name: r.sold_by })
                    : t("sold_on", { date: formatDate(r.sold_on, lang) })}
                </div>
              </div>
              <div className="actions">
                {r.voided && <span className="pill off">{t("voided")}</span>}
                {manager && r.id === latestId && (
                  <button type="button" className="btn btn-small btn-danger" onClick={() => voidIt(r)}>
                    {t("void")}
                  </button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
    </div>
  );
}

function MemberDetails({
  member,
  martialArts,
  manager,
}: {
  member: Member;
  martialArts: boolean;
  manager: boolean;
}) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const [billing, setBilling] = useState<Billing | null>(null);
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [planKey, setPlanKey] = useState("public");
  const [months, setMonths] = useState(1);
  const [classId, setClassId] = useState<string>("");
  const [historyVersion, setHistoryVersion] = useState(0);
  const [error, setError] = useState("");

  async function load() {
    try {
      const b = await api.getMemberBilling(member.id);
      setBilling(b);
      setClassId(b.class_id === null ? "" : String(b.class_id));
      if (martialArts) {
        setClasses(await api.listClasses());
        setPlans(await api.listPlans());
      }
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [member.id]);

  async function addSub(e: FormEvent) {
    e.preventDefault();
    const ok = await run(
      () => api.addSubscription(member.id, months, planKey),
      "toast_subscription_added",
    );
    if (ok) {
      await load();
      setHistoryVersion((v) => v + 1);
    }
  }

  async function saveClass() {
    await run(
      () => api.setMemberClass(member.id, classId === "" ? null : Number(classId)),
      classId === "" ? "toast_class_removed" : "toast_class_assigned",
    );
    await load();
  }

  const num = (n: number) => (lang === "fa" ? toPersianDigits(n) : String(n));
  const plan = plans.find((p) => p.key === planKey);
  const priceTotal = plan ? plan.price_toman * months : 0;

  return (
    <div className="details">
      <div className="detail-block">
        <div className="block-head">
          <span className="block-title">{t("subscription_title")}</span>
          {billing && <PaymentPill status={billing.status} />}
        </div>

        {member.is_guest ? (
          <p className="muted small">{t("guest_note")}</p>
        ) : (
          <>
            {billing?.end_date && (
              <p className="muted small">
                {t("ends_on", { date: formatDate(billing.end_date, lang) })}
              </p>
            )}
            {(<form className="stack" onSubmit={addSub}>
                <div className="inline-form">
                  <Select
                    ariaLabel={t("subscription_plan")}
                    value={planKey}
                    onChange={setPlanKey}
                    options={plans.map((p) => ({ value: p.key, label: t(`plan_${p.key}`) }))}
                  />
                  <Select
                    ariaLabel={t("months")}
                    value={String(months)}
                    onChange={(v) => setMonths(Number(v))}
                    options={Array.from({ length: 24 }, (_, i) => ({
                      value: String(i + 1),
                      label: t("month_option", { n: num(i + 1) }),
                    }))}
                  />
                </div>
                <span className="muted small">
                  {priceTotal > 0 ? formatToman(priceTotal, lang) : t("price_not_set")}
                </span>
                <button type="submit" className="btn btn-primary">
                  {t("add_subscription")}
                </button>
              </form>
            )}
          </>
        )}
      </div>

      {martialArts && (
        <div className="detail-block">
          <div className="block-head">
            <span className="block-title">{t("class_assignment")}</span>
          </div>
          <div className="inline-form">
            <Select
              ariaLabel={t("class_assignment")}
              value={classId}
              disabled={!manager}
              onChange={setClassId}
              options={[
                { value: "", label: t("no_class") },
                ...classes.map((c) => ({
                  value: String(c.id),
                  label: `${c.name} · ${c.weekdays.map((d) => t(`day_${d}`)).join(t("list_sep"))} ${formatTime(c.start_time, lang)}`,
                })),
              ]}
            />
            {manager && (
              <button type="button" className="btn" onClick={saveClass}>
                {t("save")}
              </button>
            )}
          </div>
          {!manager && <p className="muted small">{t("manager_only")}</p>}
        </div>
      )}

      {!member.is_guest && (
        <SubscriptionHistory
          memberId={member.id}
          manager={manager}
          version={historyVersion}
          onChanged={() => {
            load();
            setHistoryVersion((v) => v + 1);
          }}
        />
      )}

      {error && <p className="error">{error}</p>}
    </div>
  );
}
