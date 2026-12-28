"use client";

import { useEffect, useState } from "react";
import { api, ClubType, User } from "@/lib/api";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { applyTheme } from "@/lib/theme";
import { LanguageStep, SetupWizard } from "@/components/Setup";
import { Login } from "@/components/Login";
import { Shell, View } from "@/components/Shell";
import { Dashboard } from "@/components/Dashboard";
import { Members } from "@/components/Members";
import { CheckIn } from "@/components/CheckIn";
import { Products } from "@/components/Products";
import { Now } from "@/components/Now";
import { Classes } from "@/components/Classes";
import { Finance } from "@/components/Finance";
import { Staff } from "@/components/Staff";
import { Help } from "@/components/Help";
import { About } from "@/components/About";
import { ProfilePage } from "@/components/Profile";
import { BackupPanel } from "@/components/BackupPanel";
import { Settings } from "@/components/Settings";
import { ToastProvider } from "@/components/Toast";

type Stage = "loading" | "language" | "setup" | "login" | "home" | "error";
const VIEW_KEY = "gym:last-view";

function allowedViews(user: User, martialArts: boolean): View[] {
  const manager = user.role === "owner" || user.role === "manager";
  const out: View[] = ["home", "members", "checkin", "products"];
  if (martialArts) out.push("now", "classes");
  if (manager) out.push("accounting", "staff");
  out.push("profile");
  if (manager) out.push("backup");
  out.push("settings", "help", "about");
  return out;
}

function App() {
  const { t, setLang } = useI18n();
  const [stage, setStage] = useState<Stage>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [clubName, setClubName] = useState<string>("");
  const [clubType, setClubType] = useState<ClubType | null>(null);
  const [view, setView] = useState<View>("home");

  // Decides which screen to show based on what is saved in the open account.
  async function boot() {
    try {
      applyTheme(await api.getTheme());
    } catch {
      applyTheme("dark");
    }

    const info = await api.getAppState();
    if (info.language) setLang(info.language);
    setClubName(info.club_name ?? "");
    setClubType(info.club_type);

    if (!info.language) return setStage("language");
    if (!info.setup_complete) return setStage("setup");

    const current = await api.getCurrentUser();
    setUser(current);
    if (!current) {
      setView("home");
      setStage("login");
      return;
    }

    // Restore the last open tab, but only if it is still permitted for this user and club type.
    let nextView: View = "home";
    try {
      const saved = localStorage.getItem(VIEW_KEY) as View | null;
      if (saved && allowedViews(current, info.club_type === "martial_arts").includes(saved)) {
        nextView = saved;
      }
    } catch {
      /* localStorage unavailable */
    }
    setView(nextView);
    setStage("home");
  }

  const next = () =>
    boot().catch((e) => {
      console.error("Boot failed:", e);
      setStage("error");
    });

  useEffect(() => {
    next();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function goView(v: View) {
    setView(v);
    try {
      localStorage.setItem(VIEW_KEY, v);
    } catch {
      /* localStorage unavailable */
    }
  }

  function clearSessionFilters() {
    try {
      sessionStorage.removeItem("gym:members-search");
      sessionStorage.removeItem("gym:members-sort");
      sessionStorage.removeItem("gym:members-filters");
      sessionStorage.removeItem("gym:checkin-search");
    } catch {
      /* sessionStorage unavailable */
    }
  }

  // After a restore the accounts may differ, so the session is ended and the app starts again.
  async function restored() {
    await api.logout();
    clearSessionFilters();
    setUser(null);
    setView("home");
    next();
  }

  async function logout() {
    await api.logout();
    clearSessionFilters();
    setUser(null);
    setView("home");
    next();
  }

  if (stage === "loading") {
    return (
      <main className="center">
        <p className="muted">{t("loading")}</p>
      </main>
    );
  }

  if (stage === "error") {
    return (
      <main className="center">
        <div className="card">
          <p className="error">{t("err_generic")}</p>
        </div>
      </main>
    );
  }

  if (stage === "language") return <LanguageStep onDone={next} />;
  if (stage === "setup") return <SetupWizard onDone={next} />;
  if (stage === "login") return <Login onDone={next} onAccountsChanged={next} />;

  if (!user) {
    return (
      <main className="center">
        <p className="muted">{t("loading")}</p>
      </main>
    );
  }

  const martialArts = clubType === "martial_arts";
  const manager = user.role === "owner" || user.role === "manager";

  return (
    <Shell
      user={user}
      clubName={clubName}
      view={view}
      martialArts={martialArts}
      onView={goView}
      onLogout={logout}
    >
      {view === "home" && <Dashboard manager={manager} />}
      {view === "members" && (
        <Members martialArts={martialArts} manager={manager} clubName={clubName} />
      )}
      {view === "checkin" && <CheckIn />}
      {view === "products" && <Products manager={manager} clubName={clubName} />}
      {view === "now" && martialArts && <Now />}
      {view === "classes" && martialArts && <Classes manager={manager} />}
      {view === "accounting" && manager && <Finance />}
      {view === "staff" && manager && <Staff />}
      {view === "profile" && <ProfilePage manager={manager} />}
      {view === "backup" && manager && <BackupPanel onRestored={restored} />}
      {view === "settings" && (
        <Settings manager={manager} clubName={clubName} onClubName={setClubName} />
      )}
      {view === "help" && <Help />}
      {view === "about" && <About />}
    </Shell>
  );
}

export default function Page() {
  return (
    <I18nProvider>
      <ToastProvider>
        <App />
      </ToastProvider>
    </I18nProvider>
  );
}
