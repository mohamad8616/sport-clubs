"use client";

import { ReactNode } from "react";
import { User } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { FullscreenToggle } from "./FullscreenToggle";

export type View =
  | "members"
  | "checkin"
  | "now"
  | "classes"
  | "accounting"
  | "staff"
  | "profile"
  | "settings";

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

  const items: { key: View; label: string }[] = [
    { key: "members", label: t("nav_members") },
    { key: "checkin", label: t("nav_checkin") },
  ];
  if (martialArts) items.push({ key: "now", label: t("nav_now") });
  if (martialArts) items.push({ key: "classes", label: t("nav_classes") });
  if (isManager) items.push({ key: "accounting", label: t("nav_accounting") });
  if (isManager) items.push({ key: "staff", label: t("nav_staff") });
  items.push({ key: "profile", label: t("nav_profile") });
  items.push({ key: "settings", label: t("nav_settings") });

  return (
    <div className="app">
      <header className="topbar">
        <div>
          <div className="club-name">{clubName}</div>
          <div className="muted small">
            {user.username} · {t(`role_${user.role}`)}
          </div>
        </div>
        <nav className="nav">
          {items.map((i) => (
            <button
              key={i.key}
              type="button"
              className={`btn ${view === i.key ? "btn-primary" : ""}`}
              onClick={() => onView(i.key)}
            >
              {i.label}
            </button>
          ))}
        </nav>
        <FullscreenToggle />
        <button type="button" className="btn" onClick={onLogout}>
          {t("logout")}
        </button>
      </header>
      <main className="content">{children}</main>
    </div>
  );
}
