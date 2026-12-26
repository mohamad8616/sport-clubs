"use client";

import { useEffect, useRef, useState } from "react";
import { api, CheckIn as CheckInRow, Member } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fullName } from "@/lib/names";
import { useAction, useErrorText } from "./common";

export function CheckIn() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const [search, setSearch] = useState("");
  const [members, setMembers] = useState<Member[]>([]);
  const [today, setToday] = useState<CheckInRow[]>([]);
  const [error, setError] = useState("");
  const refreshSeq = useRef(0);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  async function refresh(q: string) {
    const seq = ++refreshSeq.current;
    try {
      const [m, c] = await Promise.all([api.listMembers(q), api.listTodayCheckIns()]);
      if (seq !== refreshSeq.current) return; // a newer search already finished
      setMembers(m.filter((x) => x.active));
      setToday(c);
      setError("");
    } catch (e) {
      if (seq !== refreshSeq.current) return;
      setError(errorText(e));
    }
  }

  useEffect(() => {
    refresh("");
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onSearch(value: string) {
    setSearch(value);
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => refresh(value), 150);
  }

  async function checkIn(id: number) {
    const ok = await run(() => api.checkIn(id), "toast_checked_in");
    if (ok) await refresh(search);
  }

  return (
    <section className="section">
      <h1>{t("checkin_title")}</h1>

      <input
        className="input"
        placeholder={t("search_members")}
        value={search}
        onChange={(e) => onSearch(e.target.value)}
      />

      {error && <p className="error">{error}</p>}

      <div className="list">
        {members.map((m) => (
          <div key={m.id} className="list-item">
            <strong>
              {fullName(m.first_name, m.last_name)}
            </strong>
            <button
              type="button"
              className="btn btn-primary btn-small"
              disabled={m.checked_in_today}
              onClick={() => checkIn(m.id)}
            >
              {m.checked_in_today ? t("checked_in_today") : t("check_in")}
            </button>
          </div>
        ))}
      </div>

      <h2 className="subtitle">{t("today_check_ins")}</h2>
      {today.length === 0 ? (
        <p className="muted">{t("no_check_ins")}</p>
      ) : (
        <div className="list">
          {today.map((c) => (
            <div key={`${c.member_id}-${c.time}`} className="list-item">
              <span>
                {fullName(c.first_name, c.last_name)}
              </span>
              <span className="muted">{c.time}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
