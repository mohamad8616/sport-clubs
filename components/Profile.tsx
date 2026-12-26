"use client";

import { ChangeEvent, FormEvent, useEffect, useState } from "react";
import { api, Profile } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useErrorText, useSaveShortcut } from "./common";

const EMPTY: Profile = { full_name: "", website: "", email: "", phone: "", photo: "" };

export function ProfilePage({ manager }: { manager: boolean }) {
  const { t } = useI18n();
  const errorText = useErrorText();
  const [p, setP] = useState<Profile>(EMPTY);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api
      .getProfile()
      .then(setP)
      .catch((e) => setError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function set<K extends keyof Profile>(key: K, value: Profile[K]) {
    setP((prev) => ({ ...prev, [key]: value }));
  }

  function onPhoto(e: ChangeEvent<HTMLInputElement>) {
    setError("");
    setNotice("");
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError(t("err_photo_type"));
      return;
    }
    if (file.size > 2_000_000) {
      setError(t("err_photo_too_big"));
      return;
    }
    const reader = new FileReader();
    reader.onload = () => set("photo", String(reader.result));
    reader.readAsDataURL(file);
    e.target.value = ""; // allow choosing the same file again later
  }

  async function save(e?: FormEvent) {
    e?.preventDefault();
    if (busy || !manager) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api.saveProfile(p);
      setNotice(t("saved"));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  useSaveShortcut(() => void save(), busy || !manager);

  return (
    <section className="section">
      <h1>{t("profile_title")}</h1>
      {!manager && <p className="muted">{t("profile_read_only")}</p>}

      <form className="panel" onSubmit={save}>
        <div className="profile-grid">
          <div className="stack">
            <div className="photo-box">
              {p.photo ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={p.photo} alt="" />
              ) : (
                <span className="muted">{t("profile_photo")}</span>
              )}
            </div>
            {manager && (
              <>
                <label className="btn btn-small file-btn">
                  {t("choose_photo")}
                  <input type="file" accept="image/*" onChange={onPhoto} hidden />
                </label>
                {p.photo && (
                  <button
                    type="button"
                    className="btn btn-small btn-danger"
                    onClick={() => set("photo", "")}
                  >
                    {t("remove_photo")}
                  </button>
                )}
              </>
            )}
          </div>

          <div className="stack">
            <div className="field">
              <label htmlFor="pf-name">{t("profile_name")}</label>
              <input
                id="pf-name"
                className="input"
                value={p.full_name}
                disabled={!manager}
                onChange={(e) => set("full_name", e.target.value)}
              />
            </div>
            <div className="field">
              <label htmlFor="pf-web">{t("profile_website")}</label>
              <input
                id="pf-web"
                type="url"
                dir="ltr"
                className="input"
                placeholder="https://"
                value={p.website}
                disabled={!manager}
                onChange={(e) => set("website", e.target.value)}
              />
            </div>
            <div className="grid-2">
              <div className="field">
                <label htmlFor="pf-email">{t("profile_email")}</label>
                <input
                  id="pf-email"
                  type="email"
                  dir="ltr"
                  className="input"
                  value={p.email}
                  disabled={!manager}
                  onChange={(e) => set("email", e.target.value)}
                />
              </div>
              <div className="field">
                <label htmlFor="pf-phone">{t("profile_phone")}</label>
                <input
                  id="pf-phone"
                  type="tel"
                  dir="ltr"
                  className="input"
                  value={p.phone}
                  disabled={!manager}
                  onChange={(e) => set("phone", e.target.value)}
                />
              </div>
            </div>
          </div>
        </div>

        {error && <p className="error">{error}</p>}
        {notice && <p className="success">{notice}</p>}

        {manager && (
          <div className="row">
            <span />
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {t("save")}
            </button>
          </div>
        )}
      </form>
    </section>
  );
}
