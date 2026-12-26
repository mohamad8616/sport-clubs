"use client";

import { KeyboardEvent, useEffect, useRef, useState } from "react";
import { api, CheckIn as CheckInRow, Member } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fullName } from "@/lib/names";
import { formatTime } from "@/lib/time";
import { useAction, useErrorText } from "./common";
import { useToast } from "./Toast";

const SEARCH_CACHE_KEY = "gym:checkin-search";

export function CheckIn() {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const toast = useToast();
  const [search, setSearch] = useState(() => {
    try {
      return sessionStorage.getItem(SEARCH_CACHE_KEY) ?? "";
    } catch {
      return "";
    }
  });
  const [members, setMembers] = useState<Member[]>([]);
  const [today, setToday] = useState<CheckInRow[]>([]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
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
    refresh(search);
    inputRef.current?.focus();
    return () => {
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function onSearch(value: string) {
    setSearch(value);
    try {
      sessionStorage.setItem(SEARCH_CACHE_KEY, value);
    } catch {
      /* session storage unavailable */
    }
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = setTimeout(() => refresh(value), 150);
  }

  async function checkIn(id: number) {
    if (busy) return;
    setBusy(true);
    const ok = await run(() => api.checkIn(id), "toast_checked_in");
    setBusy(false);
    if (ok) await refresh(search);
    inputRef.current?.focus();
  }

  /** Enter checks in the first matching member who has not checked in yet, immediately. */
  async function onSearchKey(e: KeyboardEvent<HTMLInputElement>) {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (busy) return;
    if (searchTimer.current) clearTimeout(searchTimer.current);
    setBusy(true);
    try {
      const fresh = (await api.listMembers(search)).filter((x) => x.active);
      setMembers(fresh);
      const target = fresh.find((m) => !m.checked_in_today);
      if (target) {
        const ok = await run(() => api.checkIn(target.id), "toast_checked_in");
        if (ok) await refresh(search);
      } else if (fresh.length === 0) {
        toast.info(t("no_members"));
      } else {
        toast.info(t("checked_in_today"));
      }
      setError("");
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
      inputRef.current?.focus();
    }
  }

  return (
    <section className="section">
      <h1>{t("checkin_title")}</h1>
      <p className="muted small">{t("checkin_hint")}</p>

      <input
        ref={inputRef}
        className="input"
        placeholder={t("search_members")}
        value={search}
        onChange={(e) => onSearch(e.target.value)}
        onKeyDown={onSearchKey}
        autoFocus
      />

      {error && <p className="error">{error}</p>}

      <div className="list">
        {members.map((m) => (
          <div key={m.id} className="list-item">
            <div>
              <strong>{fullName(m.first_name, m.last_name)}</strong>
              {m.phone && (
                <div className="muted small" dir="ltr">
                  {m.phone}
                </div>
              )}
            </div>
            <button
              type="button"
              className={`btn btn-small ${m.checked_in_today ? "" : "btn-primary"}`}
              disabled={m.checked_in_today || busy}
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
              <span>{fullName(c.first_name, c.last_name)}</span>
              <span className="muted">{formatTime(c.time.slice(0, 5), lang)}</span>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
