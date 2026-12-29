"use client";

import { ReactNode, useEffect, useState } from "react";
import { createPortal } from "react-dom";
import { useI18n } from "@/lib/i18n";

/** A4 print dialog. Reuses the report sheet CSS so the browser prints only the paper area. */
export function PrintDialog({
  title,
  clubName,
  children,
  onClose,
}: {
  title: string;
  clubName?: string;
  children: ReactNode;
  onClose: () => void;
}) {
  const { t, lang } = useI18n();
  const [mounted, setMounted] = useState(false);

  useEffect(() => setMounted(true), []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  if (!mounted) return null;

  return createPortal(
    <div
      className="report-overlay"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div className="report-modal" onClick={(e) => e.stopPropagation()}>
        <div className="report-toolbar report-actions">
          <span className="muted small">{t("report_print_hint")}</span>
          <span className="actions">
            <button type="button" className="btn" autoFocus onClick={onClose}>
              {t("close")}
            </button>
            <button type="button" className="btn btn-primary" onClick={() => window.print()}>
              {t("report_print")}
            </button>
          </span>
        </div>
        <div className="report-sheet" dir={lang === "en" ? "ltr" : "rtl"}>
          <div className="report-head">
            {clubName && <div className="report-club">{clubName}</div>}
            <div className="report-title">{title}</div>
          </div>
          {children}
        </div>
      </div>
    </div>,
    document.body,
  );
}
