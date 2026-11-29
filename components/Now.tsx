"use client";

import { useEffect, useState } from "react";
import { api, CurrentClass } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { formatTime } from "@/lib/time";
import { useErrorText } from "./common";
import { PaymentPill } from "./Payment";

export function Now() {
  const { t, lang } = useI18n();
  const errorText = useErrorText();
  const [data, setData] = useState<CurrentClass | null>(null);
  const [error, setError] = useState("");

  async function load() {
    try {
      setData(await api.currentClass());
      setError("");
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => {
    load();
    const timer = setInterval(load, 30000);
    return () => clearInterval(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <section className="section">
      <div className="row">
        <h1>{t("now_title")}</h1>
        {data && (
          <span className="muted">{t("now_clock", { time: formatTime(data.now, lang) })}</span>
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

          <h3 className="block-title">{t("roster_title", { name: data.class.name })}</h3>
          {data.roster.length === 0 ? (
            <p className="muted">{t("roster_empty")}</p>
          ) : (
            <div className="list">
              {data.roster.map((r) => (
                <div key={r.member_id} className="list-item">
                  <span>
                    {r.first_name} {r.last_name}
                  </span>
                  <PaymentPill status={r.status} />
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
