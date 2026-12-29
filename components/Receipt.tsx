"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n";
import { formatDate, toPersianDigits } from "@/lib/jalali";
import { formatToman } from "@/lib/money";

export interface ReceiptData {
  id: number;
  memberName: string;
  planKey: string;
  /** Display name for custom plans; built-in plans use the translated key. */
  planName?: string;
  months: number;
  amount: number;
  startDate: string;
  endDate: string;
  soldOn: string;
  soldBy: string | null;
}

/** Printable payment receipt modal. Uses @media print CSS to print only the paper card. */
export function ReceiptModal({
  receipt,
  clubName,
  onClose,
}: {
  receipt: ReceiptData | null;
  clubName: string;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!receipt) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [receipt, onClose]);

  if (!receipt || !mounted) return null;

  // Render at document.body so ancestor CSS animations (transform fill-mode) never trap
  // this position:fixed overlay inside a clipped container.
  return createPortal(
    <div className="receipt-overlay" role="dialog" aria-modal="true" aria-label={t("receipt_title")} onClick={onClose}>
      <div className="receipt-modal" onClick={(e) => e.stopPropagation()}>
        <div className="receipt-paper">
          <div className="receipt-club">{clubName}</div>
          <div className="receipt-sub">{t("receipt_title")}</div>
          <div className="receipt-divider" />
          <dl className="receipt-lines">
            <div>
              <dt>{t("receipt_no")}</dt>
              <dd>#{receipt.id}</dd>
            </div>
            <div>
              <dt>{t("receipt_date")}</dt>
              <dd>{formatDate(receipt.soldOn, lang)}</dd>
            </div>
            <div>
              <dt>{t("receipt_member")}</dt>
              <dd>{receipt.memberName}</dd>
            </div>
            <div>
              <dt>{t("receipt_plan")}</dt>
              <dd>{receipt.planName || t(`plan_${receipt.planKey}`)}</dd>
            </div>
            <div>
              <dt>{t("receipt_months")}</dt>
              <dd>{t("month_option", { n: lang === "fa" ? toPersianDigits(receipt.months) : String(receipt.months) })}</dd>
            </div>
            <div>
              <dt>{t("receipt_start")}</dt>
              <dd>{formatDate(receipt.startDate, lang)}</dd>
            </div>
            <div>
              <dt>{t("receipt_end")}</dt>
              <dd>{formatDate(receipt.endDate, lang)}</dd>
            </div>
            {receipt.soldBy && (
              <div>
                <dt>{t("receipt_sold_by")}</dt>
                <dd>{receipt.soldBy}</dd>
              </div>
            )}
          </dl>
          <div className="receipt-divider" />
          <div className="receipt-total">
            <span>{t("receipt_amount")}</span>
            <strong>{formatToman(receipt.amount, lang)}</strong>
          </div>
          <div className="receipt-thanks">{t("receipt_thanks")}</div>
        </div>

        <div className="receipt-actions">
          <button type="button" className="btn" onClick={onClose}>
            {t("close")}
          </button>
          <button type="button" className="btn btn-primary" autoFocus onClick={() => window.print()}>
            {t("receipt_print")}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
}
