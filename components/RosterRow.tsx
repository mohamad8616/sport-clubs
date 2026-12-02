"use client";

import { RosterEntry } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { fullName } from "@/lib/names";
import { PaymentPill } from "./Payment";

/** One member of a class: name, check-in status, inactive label and payment colour. */
export function RosterRow({ r }: { r: RosterEntry }) {
  const { t } = useI18n();
  return (
    <div className={`list-item ${r.active ? "" : "inactive"}`}>
      <span>
        {fullName(r.first_name, r.last_name)}{" "}
        {r.checked_in_today && <span className="pill on">{t("checked_in_short")}</span>}
      </span>
      <span className="actions">
        {!r.active && <span className="pill off">{t("status_inactive")}</span>}
        <PaymentPill status={r.status} />
      </span>
    </div>
  );
}
