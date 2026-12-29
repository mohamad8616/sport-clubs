"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, ClassInfo, Plan, RosterEntry } from "@/lib/api";
import { useConfirm } from "@/lib/confirm";
import { useI18n } from "@/lib/i18n";
import { formatTime, num, toMinutes } from "@/lib/time";
import { planLabel } from "@/lib/plans";
import { useAction, useErrorText } from "./common";
import { useToast } from "./Toast";
import { RosterRow, StatusToggleButton } from "./RosterRow";
import { Select } from "./Select";
import { TimePicker } from "./TimePicker";

const WEEK_ORDER = [6, 0, 1, 2, 3, 4, 5];
const pad = (n: number) => String(n).padStart(2, "0");

/** The next full hour from the device clock, and one hour after it (never past midnight). */
function nextFullHour(): { start: string; end: string } {
  const h = (new Date().getHours() + 1) % 24;
  return { start: `${pad(h)}:00`, end: h === 23 ? "23:59" : `${pad(h + 1)}:00` };
}

export function Classes({ manager }: { manager: boolean }) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const confirm = useConfirm();
  const run = useAction();
  const toast = useToast();
  const [classes, setClasses] = useState<ClassInfo[]>([]);
  const [selected, setSelected] = useState<ClassInfo | null>(null);
  const [roster, setRoster] = useState<RosterEntry[]>([]);
  const [editing, setEditing] = useState<ClassInfo | "new" | null>(null);
  const [showStatus, setShowStatus] = useState(true);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [renewPlan, setRenewPlan] = useState("public");
  const [renewMonths, setRenewMonths] = useState("1");
  const [renewBusy, setRenewBusy] = useState(false);
  const [error, setError] = useState("");

  async function loadClasses() {
    try {
      setClasses(await api.listClasses());
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    loadClasses();
    if (manager) api.listPlans().then(setPlans).catch(() => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openClass(c: ClassInfo) {
    setSelected(c);
    setRenewPlan(c.default_plan_key ?? "public");
    try {
      setRoster(await api.classRoster(c.id));
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }

  async function remove(c: ClassInfo) {
    if (!(await confirm(t("confirm_delete_class", { name: c.name }), t("delete")))) return;
    const ok = await run(() => api.deleteClass(c.id), "toast_class_deleted");
    if (!ok) return;
    if (selected?.id === c.id) {
      setSelected(null);
      setRoster([]);
    }
    await loadClasses();
  }

  function closeForm() {
    setEditing(null);
    loadClasses();
  }

  async function renewAll() {
    if (!selected || renewBusy) return;
    if (!(await confirm(t("confirm_renew_class", { name: selected.name }), t("confirm_yes")))) return;
    setRenewBusy(true);
    try {
      const n = await api.renewClassMembers(selected.id, renewPlan, Number(renewMonths));
      toast.success(t("toast_class_renewed", { n: num(n, lang) }));
      setRoster(await api.classRoster(selected.id));
      await loadClasses();
    } catch (e) {
      toast.error(errorText(e));
    } finally {
      setRenewBusy(false);
    }
  }

  return (
    <section className="section">
      <div className="row">
        <h1>{t("classes_title")}</h1>
        {manager && (
          <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
            {t("add_class")}
          </button>
        )}
      </div>

      {editing && manager && (
        <ClassForm cls={editing === "new" ? null : editing} onDone={closeForm} />
      )}

      {error && <p className="error">{error}</p>}

      {classes.length === 0 ? (
        <div className="stack">
          <p className="muted">{t("no_classes")}</p>
          {manager && (
            <div>
              <button type="button" className="btn btn-primary" onClick={() => setEditing("new")}>
                {t("add_class")}
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="list">
          {classes.map((c) => (
            <div key={c.id} className={`list-item ${selected?.id === c.id ? "selected" : ""}`}>
              <button type="button" className="link-btn" onClick={() => openClass(c)}>
                <strong>{c.name}</strong>
                <div className="muted">
                  {c.weekdays.map((d) => t(`day_${d}`)).join(t("list_sep"))} ·{" "}
                  {formatTime(c.start_time, lang)} – {formatTime(c.end_time, lang)} ·{" "}
                  {t("duration_min", { n: num(c.duration_minutes, lang) })} ·{" "}
                  {t("member_count", { n: num(c.member_count, lang) })}
                </div>
              </button>
              {manager && (
                <div className="actions">
                  <button type="button" className="btn btn-small" onClick={() => setEditing(c)}>
                    {t("edit")}
                  </button>
                  <button type="button" className="btn btn-small btn-danger" onClick={() => remove(c)}>
                    {t("delete")}
                  </button>
                </div>
              )}
            </div>
          ))}
        </div>
      )}

      {selected && (
        <div className="panel">
          <div className="block-head">
            <h2 className="subtitle">{t("roster_title", { name: selected.name })}</h2>
            {roster.length > 0 && (
              <StatusToggleButton hidden={!showStatus} onToggle={() => setShowStatus((v) => !v)} />
            )}
          </div>
          {manager && roster.length > 0 && (
            <div className="stack">
              <div className="inline-form">
                <Select
                  ariaLabel={t("renew_plan")}
                  value={renewPlan}
                  onChange={setRenewPlan}
                  options={plans.map((p) => ({ value: p.key, label: planLabel(t, p) }))}
                />
                <Select
                  ariaLabel={t("months")}
                  value={renewMonths}
                  onChange={setRenewMonths}
                  options={Array.from({ length: 24 }, (_, i) => ({
                    value: String(i + 1),
                    label: t("month_option", { n: num(i + 1, lang) }),
                  }))}
                />
                <button
                  type="button"
                  className="btn btn-primary"
                  disabled={renewBusy || !roster.some((r) => r.active && r.status !== "guest")}
                  onClick={renewAll}
                >
                  {t("renew_class_members")}
                </button>
              </div>
              <p className="muted small">{t("renew_class_note")}</p>
            </div>
          )}
          {roster.length === 0 ? (
            <p className="muted">{t("roster_empty")}</p>
          ) : (
            <div className="list">
              {roster.map((r) => (
                <RosterRow key={r.member_id} r={r} hideStatus={!showStatus} />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}

function ClassForm({ cls, onDone }: { cls: ClassInfo | null; onDone: () => void }) {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const defaults = nextFullHour();
  const [name, setName] = useState(cls?.name ?? "");
  const [days, setDays] = useState<number[]>(cls?.weekdays ?? [6]);
  const [start, setStart] = useState(cls?.start_time ?? defaults.start);
  const [end, setEnd] = useState(cls?.end_time ?? defaults.end);
  const [plans, setPlans] = useState<Plan[]>([]);
  const [defaultPlan, setDefaultPlan] = useState(cls?.default_plan_key ?? "");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const minutes = toMinutes(end) - toMinutes(start);

  useEffect(() => {
    api.listPlans().then(setPlans).catch(() => {});
  }, []);

  function toggleDay(d: number) {
    setDays((prev) =>
      prev.includes(d) ? prev.filter((x) => x !== d) : [...prev, d].sort((a, b) => a - b),
    );
  }

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (days.length === 0) {
      setError(t("err_class_days"));
      return;
    }
    if (minutes <= 0) {
      setError(t("err_class_end"));
      return;
    }
    setBusy(true);
    setError("");
    const input = {
      name,
      weekdays: days,
      start_time: start,
      end_time: end,
      default_plan_key: defaultPlan || null,
    };
    const ok = await run(
      () => (cls ? api.updateClass(cls.id, input) : api.createClass(input)),
      cls ? "toast_class_updated" : "toast_class_saved",
    );
    if (ok) onDone();
    else setBusy(false);
  }

  return (
    <form className="panel" onSubmit={submit}>
      <div className="field">
        <label htmlFor="class-name">{t("class_name")}</label>
        <input
          id="class-name"
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          autoFocus
        />
      </div>

      <div className="time-row">
        <div className="field">
          <span className="label-text">{t("start_time")}</span>
          <TimePicker id="class-start" value={start} onChange={setStart} />
        </div>
        <div className="field">
          <span className="label-text">{t("end_time")}</span>
          <TimePicker id="class-end" value={end} onChange={setEnd} />
        </div>
      </div>

      <div className="duration-chip">
        {minutes > 0 ? t("duration_info", { n: num(minutes, lang) }) : t("err_class_end")}
      </div>

      <div className="field">
        <span className="label-text">{t("class_days")}</span>
        <div className="chips">
          {WEEK_ORDER.map((d) => (
            <button
              key={d}
              type="button"
              className={`chip ${days.includes(d) ? "on" : ""}`}
              onClick={() => toggleDay(d)}
            >
              {t(`day_${d}`)}
            </button>
          ))}
        </div>
      </div>

      <div className="field">
        <label htmlFor="class-default-plan">{t("default_plan")}</label>
        <Select
          id="class-default-plan"
          value={defaultPlan}
          ariaLabel={t("default_plan")}
          onChange={setDefaultPlan}
          options={[
            { value: "", label: t("no_default_plan") },
            ...plans.map((p) => ({ value: p.key, label: planLabel(t, p) })),
          ]}
        />
        <span className="muted small">{t("class_default_plan_note")}</span>
      </div>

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
