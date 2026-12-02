"use client";

import { useEffect, useState } from "react";
import { api, ClubType, User } from "@/lib/api";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { applyTheme } from "@/lib/theme";
import { LanguageStep, SetupWizard } from "@/components/Setup";
import { Login } from "@/components/Login";
import { Shell, View } from "@/components/Shell";
import { Members } from "@/components/Members";
import { CheckIn } from "@/components/CheckIn";
import { Now } from "@/components/Now";
import { Classes } from "@/components/Classes";
import { Finance } from "@/components/Finance";
import { Staff } from "@/components/Staff";
import { Help } from "@/components/Help";
import { About } from "@/components/About";
import { Settings } from "@/components/Settings";
import { ToastProvider } from "@/components/Toast";

type Stage = "loading" | "language" | "setup" | "login" | "home" | "error";

function App() {
  const { t, setLang } = useI18n();
  const [stage, setStage] = useState<Stage>("loading");
  const [user, setUser] = useState<User | null>(null);
  const [clubName, setClubName] = useState<string>("");
  const [clubType, setClubType] = useState<ClubType | null>(null);
  const [view, setView] = useState<View>("members");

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
    setStage(current ? "home" : "login");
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

  // After a restore the accounts may differ, so the session is ended and the app starts again.
  async function restored() {
    await api.logout();
    setUser(null);
    setView("members");
    next();
  }

  async function logout() {
    await api.logout();
    setUser(null);
    setView("members");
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
      onView={setView}
      onLogout={logout}
    >
      {view === "members" && <Members martialArts={martialArts} manager={manager} />}
      {view === "checkin" && <CheckIn />}
      {view === "now" && martialArts && <Now />}
      {view === "classes" && martialArts && <Classes manager={manager} />}
      {view === "accounting" && manager && <Finance />}
      {view === "staff" && manager && <Staff />}
      {view === "help" && <Help />}
      {view === "about" && <About />}
      {view === "settings" && (
        <Settings
          manager={manager}
          clubName={clubName}
          onClubName={setClubName}
          onRestored={restored}
        />
      )}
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
