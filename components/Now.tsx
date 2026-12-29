"use client";

import { useEffect, useState } from "react";
import { api, CurrentClass } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { formatTime, num } from "@/lib/time";
import { useAction, useErrorText } from "./common";
import { RosterRow, StatusToggleButton } from "./RosterRow";

export function Now() {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const [data, setData] = useState<CurrentClass | null>(null);
  const [showStatus, setShowStatus] = useState(true);
  // Class attendance: checkboxes appear next to the names and selected members are checked in together.
  const [taking, setTaking] = useState(false);
  const [selected, setSelected] = useState<number[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function load() {
    try {
      const c = await api.currentClass();
      setData(c);
      setSelected((prev) =>
        prev.filter((id) => c.roster.some((r) => r.member_id === id && r.active && !r.checked_in_today)),
      );
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }

  const [clock, setClock] = useState<string | null>(null);

  useEffect(() => {
    load();
    const timer = setInterval(load, 30000);
    // Update the displayed clock every second; roster data still refreshes every 30s.
    const nowHHMM = () => {
      const d = new Date();
      return `${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`;
    };
    setClock(nowHHMM());
    const clockTimer = setInterval(() => setClock(nowHHMM()), 1000);
    return () => {
      clearInterval(timer);
      clearInterval(clockTimer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const roster = data?.roster ?? [];
  const eligible = roster.filter((r) => r.active && !r.checked_in_today).map((r) => r.member_id);
  const allSelected = eligible.length > 0 && eligible.every((id) => selected.includes(id));

  function toggleTaking() {
    setTaking((v) => !v);
    setSelected([]);
  }

  function toggleMember(id: number) {
    setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function toggleAll() {
    setSelected(allSelected ? [] : eligible);
  }

  async function submitAttendance() {
    if (busy || selected.length === 0) return;
    setBusy(true);
    const ok = await run(() => api.checkInMany(selected), "toast_checked_in");
    setBusy(false);
    if (ok) {
      setSelected([]);
      setTaking(false);
      await load();
    }
  }

  return (
    <section className="section">
      <div className="row">
        <h1>{t("now_title")}</h1>
        {data && (
          <span className="muted">{t("now_clock", { time: formatTime(clock ?? data.now, lang) })}</span>
        )}
      </div>

      {error && <p className="error">{error}</p>}

      {!data ? (
        <p className="muted">{t("loading")}</p>
      ) : !data.class || data.state === "none" ? (
        <div className="panel">
          <p className="muted">{t("now_none")}</p>
        </div>
      ) : (
        <div className="panel">
          <div className="block-head">
            <span className={`pill ${data.state === "current" ? "on" : "next"}`}>
              {data.state === "current" ? t("now_current") : t("now_next")}
            </span>
          </div>
          <h2 className="subtitle">{data.class.name}</h2>
          <p className="muted">
            {data.class.weekdays.map((d) => t(`day_${d}`)).join(t("list_sep"))} ·{" "}
            {formatTime(data.class.start_time, lang)} – {formatTime(data.class.end_time, lang)}
          </p>

          <div className="block-head">
            <h3 className="block-title">{t("roster_title", { name: data.class.name })}</h3>
            {roster.length > 0 && (
              <div className="inline-form">
                <StatusToggleButton hidden={!showStatus} onToggle={() => setShowStatus((v) => !v)} />
                <button type="button" className="btn btn-small" aria-pressed={taking} onClick={toggleTaking}>
                  {taking ? t("cancel") : t("check_in")}
                </button>
              </div>
            )}
          </div>

          {taking && (
            <div className="attendance-bar">
              <label className="attendance-all">
                <input
                  type="checkbox"
                  className="roster-check"
                  checked={allSelected}
                  disabled={eligible.length === 0}
                  onChange={toggleAll}
                />
                <span>{t("select_all")}</span>
              </label>
              <button
                type="button"
                className="btn btn-small btn-primary"
                disabled={busy || selected.length === 0}
                onClick={submitAttendance}
              >
                {t("check_in_selected", { n: num(selected.length, lang) })}
              </button>
            </div>
          )}

          {roster.length === 0 ? (
            <p className="muted">{t("roster_empty")}</p>
          ) : (
            <div className="list">
              {roster.map((r) => (
                <RosterRow
                  key={r.member_id}
                  r={r}
                  hideStatus={!showStatus}
                  selectable={taking}
                  selected={selected.includes(r.member_id)}
                  onSelect={toggleMember}
                />
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
