"use client";

import { useI18n } from "@/lib/i18n";

/** Status pill: green = paid, orange = ending soon, red = not subscribed, blue = guest. */
export function PaymentPill({ status }: { status: string }) {
  const { t } = useI18n();
  const label =
    status === "paid"
      ? t("status_paid")
      : status === "ending"
        ? t("status_ending")
        : status === "guest"
          ? t("status_guest")
          : t("status_unpaid");
  return <span className={`pill ${status}`}>{label}</span>;
}
