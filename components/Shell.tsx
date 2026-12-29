"use client";

import { ReactNode, useEffect, useRef } from "react";
import { User } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { FullscreenToggle } from "./FullscreenToggle";

export type View =
  | "home"
  | "members"
  | "products"
  | "now"
  | "classes"
  | "accounting"
  | "staff"
  | "profile"
  | "backup"
  | "help"
  | "about"
  | "settings";

/** Full-width layout: a sidebar on the start side of the page (right in Persian), content on the other. */
export function Shell({
  user,
  clubName,
  view,
  martialArts,
  onView,
  onLogout,
  children,
}: {
  user: User;
  clubName: string;
  view: View;
  martialArts: boolean;
  onView: (v: View) => void;
  onLogout: () => void;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const isManager = user.role === "owner" || user.role === "manager";
  const contentRef = useRef<HTMLElement>(null);

  // The content column is its own scroll area, so start each page at the top.
  useEffect(() => {
    contentRef.current?.scrollTo({ top: 0 });
  }, [view]);

  const items: { key: View; label: string }[] = [
    { key: "home", label: t("nav_home") },
    { key: "members", label: t("nav_members") },
    { key: "products", label: t("nav_products") },
  ];
  if (martialArts) items.push({ key: "now", label: t("nav_now") });
  if (martialArts) items.push({ key: "classes", label: t("nav_classes") });
  if (isManager) items.push({ key: "accounting", label: t("nav_accounting") });
  if (isManager) items.push({ key: "staff", label: t("nav_staff") });
  items.push({ key: "profile", label: t("nav_profile") });
  if (isManager) items.push({ key: "backup", label: t("nav_backup") });
  items.push({ key: "settings", label: t("nav_settings") });
  items.push({ key: "help", label: t("nav_help") });
  items.push({ key: "about", label: t("nav_about") });

  return (
    <div className="app">
      <a className="skip-link" href="#main-content">
        {t("skip_to_content")}
      </a>
      <aside className="sidebar">
        <div className="sidebar-brand">
          <div className="club-name">{clubName}</div>
          <div className="muted small">
            {user.username} · {t(`role_${user.role}`)}
          </div>
        </div>
        <nav className="side-nav" aria-label={t("nav_label")}>
          {items.map((i) => (
            <button
              key={i.key}
              type="button"
              className={`side-link ${view === i.key ? "active" : ""}`}
              aria-current={view === i.key ? "page" : undefined}
              onClick={() => onView(i.key)}
            >
              {i.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <FullscreenToggle />
          <button type="button" className="btn" onClick={onLogout}>
            {t("logout")}
          </button>
        </div>
      </aside>
      <main className="content" id="main-content" tabIndex={-1} ref={contentRef}>
        <div key={view} className="view-enter">
          {children}
        </div>
      </main>
    </div>
  );
}
