"use client";

import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { SaleRow } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { formatDate, toPersianDigits } from "@/lib/jalali";
import { formatToman } from "@/lib/money";

/** Printable receipt for a product sale. Uses the shared @media print receipt CSS. */
export function ProductReceiptModal({
  sale,
  clubName,
  onClose,
}: {
  sale: SaleRow | null;
  clubName: string;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);

  useEffect(() => {
    if (!sale) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [sale, onClose]);

  if (!sale || !mounted) return null;

  const n = (v: number) => (lang === "fa" ? toPersianDigits(v) : String(v));
  const customer = sale.member || sale.customer_name || t("sale_walk_in");

  return createPortal(
    <div
      className="receipt-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={t("sale_receipt_title")}
      onClick={onClose}
    >
      <div className="receipt-modal" onClick={(e) => e.stopPropagation()}>
        <div className="receipt-paper">
          <div className="receipt-club">{clubName}</div>
          <div className="receipt-sub">{t("sale_receipt_title")}</div>
          {sale.voided && <div className="receipt-voided">{t("sale_receipt_voided")}</div>}
          <div className="receipt-divider" />
          <dl className="receipt-lines">
            <div>
              <dt>{t("receipt_no")}</dt>
              <dd>#{sale.id}</dd>
            </div>
            <div>
              <dt>{t("receipt_date")}</dt>
              <dd>{formatDate(sale.sold_on, lang)}</dd>
            </div>
            <div>
              <dt>{t("sale_receipt_customer")}</dt>
              <dd>{customer}</dd>
            </div>
            {sale.created_by && (
              <div>
                <dt>{t("sale_receipt_sold_by")}</dt>
                <dd>{sale.created_by}</dd>
              </div>
            )}
          </dl>
          <div className="receipt-divider" />
          <div className="receipt-items">
            {sale.items.map((it) => (
              <div key={it.id} className="receipt-item">
                <div>
                  <div className="receipt-item-name">{it.product_name}</div>
                  <div className="receipt-item-sub">
                    {n(it.quantity)} × {formatToman(it.unit_price, lang)}
                  </div>
                </div>
                <div className="receipt-item-total">{formatToman(it.line_total, lang)}</div>
              </div>
            ))}
          </div>
          <div className="receipt-divider" />
          {sale.discount > 0 && (
            <>
              <div className="receipt-row">
                <span>{t("sale_receipt_subtotal")}</span>
                <span>{formatToman(sale.subtotal, lang)}</span>
              </div>
              <div className="receipt-row">
                <span>{t("sale_receipt_discount")}</span>
                <span>−{formatToman(sale.discount, lang)}</span>
              </div>
            </>
          )}
          <div className="receipt-total">
            <span>{t("sale_receipt_total")}</span>
            <strong>{formatToman(sale.total, lang)}</strong>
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
