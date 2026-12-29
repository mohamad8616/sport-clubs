"use client";

import { useEffect, useState } from "react";
import { api, ClubType, User } from "@/lib/api";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { applyTheme } from "@/lib/theme";
import { applyFontSize } from "@/lib/fontSize";
import { applyUiMode, loadUiMode } from "@/lib/uiMode";
import { QuickSearch } from "@/components/QuickSearch";
import { LanguageStep, SetupWizard } from "@/components/Setup";
import { Login } from "@/components/Login";
import { Shell, View } from "@/components/Shell";
import { Dashboard } from "@/components/Dashboard";
import { Members } from "@/components/Members";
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
  const out: View[] = ["home", "members", "products"];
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
  const [quickOpen, setQuickOpen] = useState(false);

  // Decides which screen to show based on what is saved in the open account.
  async function boot() {
    try {
      applyTheme(await api.getTheme());
    } catch {
      applyTheme("dark");
    }
    try {
      applyFontSize(await api.getFontSize());
    } catch {
      applyFontSize("medium");
    }
    applyUiMode(loadUiMode());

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

  // Managers: add due recurring expenses and make the automatic backup when due.
  // Runs after login and then once an hour while the app stays open.
  useEffect(() => {
    if (!user || stage !== "home") return;
    if (user.role !== "owner" && user.role !== "manager") return;
    const runTasks = () => {
      api.applyRecurringExpenses().catch(() => {});
      api.runAutoBackup().catch(() => {});
    };
    runTasks();
    const timer = setInterval(runTasks, 60 * 60 * 1000);
    return () => clearInterval(timer);
  }, [user, stage]);

  // Quick search: Ctrl+K (or Cmd+K) opens the search box. "/" does the same when not typing.
  useEffect(() => {
    function onKey(e: KeyboardEvent) {
      if (!user || stage !== "home") return;
      const target = e.target as HTMLElement | null;
      const typing =
        !!target &&
        (target.tagName === "INPUT" ||
          target.tagName === "TEXTAREA" ||
          target.tagName === "SELECT" ||
          target.isContentEditable);
      const ctrlK = (e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k";
      const slash = e.key === "/" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey;
      if (!ctrlK && !slash) return;
      e.preventDefault();
      setQuickOpen(true);
    }
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [user, stage]);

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
      localStorage.removeItem("gym:members-search");
      localStorage.removeItem("gym:members-sort");
      localStorage.removeItem("gym:members-filters");
    } catch {
      /* localStorage unavailable */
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
  const quickPages = allowedViews(user, martialArts).map((v) => ({ view: v, label: t(`nav_${v}`) }));

  function quickMember(name: string) {
    try {
      localStorage.setItem("gym:members-search", name);
    } catch {
      /* storage unavailable */
    }
    window.dispatchEvent(new CustomEvent("gym:members-search", { detail: name }));
    goView("members");
  }

  function quickProduct() {
    try {
      localStorage.setItem("gym:products-tab", "products");
    } catch {
      /* storage unavailable */
    }
    window.dispatchEvent(new CustomEvent("gym:products-tab", { detail: "products" }));
    goView("products");
  }

  return (
    <>
      <Shell
        user={user}
        clubName={clubName}
        view={view}
        martialArts={martialArts}
        onView={goView}
        onLogout={logout}
      >
      {view === "home" && <Dashboard manager={manager} onView={goView} />}
      {view === "members" && (
        <Members martialArts={martialArts} manager={manager} clubName={clubName} />
      )}
      {view === "products" && <Products manager={manager} clubName={clubName} />}
      {view === "now" && martialArts && <Now />}
      {view === "classes" && martialArts && <Classes manager={manager} />}
      {view === "accounting" && manager && <Finance clubName={clubName} />}
      {view === "staff" && manager && <Staff />}
      {view === "profile" && <ProfilePage manager={manager} />}
      {view === "backup" && manager && <BackupPanel onRestored={restored} />}
      {view === "settings" && (
        <Settings manager={manager} clubName={clubName} onClubName={setClubName} />
      )}
        {view === "help" && <Help />}
        {view === "about" && <About />}
      </Shell>
      <QuickSearch
        open={quickOpen}
        pages={quickPages}
        onClose={() => setQuickOpen(false)}
        onGo={(v) => {
          goView(v);
          setQuickOpen(false);
        }}
        onMember={quickMember}
        onProduct={quickProduct}
      />
    </>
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
