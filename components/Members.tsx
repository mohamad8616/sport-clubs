"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, Billing, ClassInfo, Member, Plan } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { formatDate, toPersianDigits } from "@/lib/jalali";
import { formatTime } from "@/lib/time";
import { formatToman } from "@/lib/money";
import { useErrorText } from "./common";
import { PaymentPill } from "./Payment";

/** The name without an empty last name or stray spaces. */
export function fullName(first: string, last: string): string {
  return [first, last].filter((p) => p && p.trim()).join(" ");
}

export function Members({ martialArts, manager }: { martialArts: boolean; manager: boolean }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [members, setMembers] = useState<Member[]>([]);
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Member | "new" | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [error, setError] = useState("");

  async function load(q: string) {
    try {
      setMembers(await api.listMembers(q));
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    load("");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onSearch(value: string) {
    setSearch(value);
    load(value);
  }

  async function toggleActive(m: Member) {
    try {
      await api.setMemberActive(m.id, !m.active);
      await load(search);
    } catch (e) {
      setError(errorText(e));
    }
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
              <div className="list-item">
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
  const showSubscription = isNew && martialArts && !guest;
  const showClass = isNew && martialArts && manager;

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError("");

    if (member) {
      setBusy(true);
      try {
        await api.updateMember(member.id, first, last, guest);
        onDone();
      } catch (err) {
        setError(errorText(err));
        setBusy(false);
      }
      return;
    }

    if (showSubscription && paidNow && priceTotal <= 0) {
      setError(t("err_plan_price_not_set"));
      return;
    }

    setBusy(true);
    let id: number;
    try {
      id = await api.createMember(first, last, guest);
    } catch (err) {
      setError(errorText(err));
      setBusy(false);
      return;
    }

    // The member exists now; the extra steps are applied one by one.
    try {
      if (showClass && classId !== "") {
        await api.setMemberClass(id, Number(classId));
      }
      if (showSubscription && paidNow) {
        await api.addSubscription(id, months, planKey);
      }
      onDone();
    } catch (err) {
      setError(`${t("err_partial_member")} ${errorText(err)}`);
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
          />
        </div>
        <div className="field">
          <label htmlFor="member-last">{t("last_name_optional")}</label>
          <input
            id="member-last"
            className="input"
            value={last}
            onChange={(e) => setLast(e.target.value)}
          />
        </div>
      </div>

      <label className="toggle">
        <input type="checkbox" checked={guest} onChange={(e) => setGuest(e.target.checked)} />
        <span>
          <strong>{t("guest_label")}</strong>
          <span className="muted small"> — {t("guest_hint")}</span>
        </span>
      </label>

      {showClass && (
        <div className="field">
          <label htmlFor="member-class">{t("class_for_member")}</label>
          <select
            id="member-class"
            className="select"
            value={classId}
            onChange={(e) => setClassId(e.target.value)}
          >
            <option value="">{t("no_class")}</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} · {c.weekdays.map((d) => t(`day_${d}`)).join(t("list_sep"))}{" "}
                {formatTime(c.start_time, lang)}
              </option>
            ))}
          </select>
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
                <select
                  id="member-plan"
                  className="select"
                  value={planKey}
                  onChange={(e) => setPlanKey(e.target.value)}
                >
                  {plans.map((p) => (
                    <option key={p.key} value={p.key}>
                      {t(`plan_${p.key}`)}
                    </option>
                  ))}
                </select>
              </div>
              <div className="field">
                <label htmlFor="member-months">{t("months")}</label>
                <select
                  id="member-months"
                  className="select"
                  value={months}
                  onChange={(e) => setMonths(Number(e.target.value))}
                >
                  {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
                    <option key={n} value={n}>
                      {t("month_option", { n: lang === "fa" ? toPersianDigits(n) : String(n) })}
                    </option>
                  ))}
                </select>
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

      {error && <p className="error">{error}</p>}

      <div className="row">
        <button type="button" className="btn" onClick={onDone}>
          {t("cancel")}
        </button>
        <button type="submit" className="btn btn-primary" disabled={busy}>
          {t("save")}
        </button>
      </div>
    </form>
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
  const [billing, setBilling] = useState<Billing | null>(null);
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [planKey, setPlanKey] = useState("public");
  const [months, setMonths] = useState(1);
  const [classId, setClassId] = useState<string>("");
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
    try {
      await api.addSubscription(member.id, months, planKey);
      await load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  async function saveClass() {
    try {
      await api.setMemberClass(member.id, classId === "" ? null : Number(classId));
      await load();
    } catch (err) {
      setError(errorText(err));
    }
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
            {martialArts && (
              <form className="stack" onSubmit={addSub}>
                <div className="inline-form">
                  <select
                    className="select"
                    aria-label={t("subscription_plan")}
                    value={planKey}
                    onChange={(e) => setPlanKey(e.target.value)}
                  >
                    {plans.map((p) => (
                      <option key={p.key} value={p.key}>
                        {t(`plan_${p.key}`)}
                      </option>
                    ))}
                  </select>
                  <select
                    className="select"
                    aria-label={t("months")}
                    value={months}
                    onChange={(e) => setMonths(Number(e.target.value))}
                  >
                    {Array.from({ length: 24 }, (_, i) => i + 1).map((n) => (
                      <option key={n} value={n}>
                        {t("month_option", { n: num(n) })}
                      </option>
                    ))}
                  </select>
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
            <select
              className="select"
              aria-label={t("class_assignment")}
              value={classId}
              disabled={!manager}
              onChange={(e) => setClassId(e.target.value)}
            >
              <option value="">{t("no_class")}</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} · {c.weekdays.map((d) => t(`day_${d}`)).join(t("list_sep"))}{" "}
                  {formatTime(c.start_time, lang)}
                </option>
              ))}
            </select>
            {manager && (
              <button type="button" className="btn" onClick={saveClass}>
                {t("save")}
              </button>
            )}
          </div>
          {!manager && <p className="muted small">{t("manager_only")}</p>}
        </div>
      )}

      {error && <p className="error">{error}</p>}
    </div>
  );
}
