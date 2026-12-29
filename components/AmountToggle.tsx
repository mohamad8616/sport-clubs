"use client";

import { useI18n } from "@/lib/i18n";

/** Text shown instead of a money amount when numbers are hidden. */
export const HIDDEN_NUMBER = "•••••";

/** One button that hides or shows every money amount in one accounting section. */
export function AmountToggleButton({ hidden, onToggle }: { hidden: boolean; onToggle: () => void }) {
  const { t } = useI18n();
  return (
    <button
      type="button"
      className="btn btn-small roster-toggle"
      onClick={onToggle}
      title={t("amounts_toggle_hint")}
      aria-label={t("amounts_toggle_hint")}
      aria-pressed={hidden}
    >
      {hidden ? (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M17.94 17.94A10.5 10.5 0 0 1 12 19c-6.5 0-10-7-10-7a18.5 18.5 0 0 1 5.06-5.94" />
          <path d="M9.9 4.24A10.4 10.4 0 0 1 12 4c6.5 0 10 7 10 7a18.5 18.5 0 0 1-2.16 3.19" />
          <path d="M14.12 14.12a3 3 0 1 1-4.24-4.24" />
          <line x1="2" y1="2" x2="22" y2="22" />
        </svg>
      ) : (
        <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
          <circle cx="12" cy="12" r="3" />
        </svg>
      )}
      {hidden ? t("amounts_show") : t("amounts_hide")}
    </button>
  );
}
