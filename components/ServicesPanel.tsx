"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, Service } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { useAction, useErrorText } from "./common";
import { useToast } from "./Toast";

/** Manager-only: the prices of private classes and other services, changed at any time. */
export function ServicesPanel() {
  const { t } = useI18n();
  const errorText = useErrorText();
  const run = useAction();
  const toast = useToast();
  const [services, setServices] = useState<Service[]>([]);
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const [name, setName] = useState("");
  const [price, setPrice] = useState("");
  const [error, setError] = useState("");

  async function load() {
    const list = await api.listServices();
    setServices(list);
    setDrafts(Object.fromEntries(list.map((s) => [s.id, String(s.price_toman)])));
  }

  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(s: Service) {
    const value = Math.round(Number(drafts[s.id]));
    if (!Number.isFinite(value) || value < 0) {
      toast.error(t("err_service_price"));
      return;
    }
    const ok = await run(() => api.updateServicePrice(s.id, value), "toast_service_saved");
    if (ok) await load();
  }

  async function toggle(s: Service) {
    const ok = await run(
      () => api.setServiceActive(s.id, !s.active),
      s.active ? "toast_service_hidden" : "toast_service_shown",
    );
    if (ok) await load();
  }

  async function add(e: FormEvent) {
    e.preventDefault();
    const ok = await run(
      () => api.addService({ name, price_toman: Math.round(Number(price) || 0) }),
      "toast_service_added",
    );
    if (ok) {
      setName("");
      setPrice("");
      await load();
    }
  }

  return (
    <div className="panel">
      <h2 className="subtitle">{t("services_title")}</h2>
      <p className="muted small">{t("services_note")}</p>

      <div className="list">
        {services.map((s) => (
          <div key={s.id} className={`list-item ${s.active ? "" : "inactive"}`}>
            <div>
              <strong>{s.name}</strong>{" "}
              {!s.active && <span className="pill off">{t("service_hidden")}</span>}
            </div>
            <div className="inline-form">
              <input
                className="input price-input"
                type="number"
                min={0}
                step={1000}
                dir="ltr"
                aria-label={s.name}
                value={drafts[s.id] ?? ""}
                onChange={(e) => setDrafts((prev) => ({ ...prev, [s.id]: e.target.value }))}
              />
              <span className="muted small">{t("toman")}</span>
              <button type="button" className="btn btn-small btn-primary" onClick={() => save(s)}>
                {t("save")}
              </button>
              <button type="button" className="btn btn-small" onClick={() => toggle(s)}>
                {s.active ? t("service_hide") : t("service_show")}
              </button>
            </div>
          </div>
        ))}
      </div>

      <form className="inline-form" onSubmit={add}>
        <input
          className="input"
          placeholder={t("service_name")}
          value={name}
          onChange={(e) => setName(e.target.value)}
          required
        />
        <input
          className="input price-input"
          type="number"
          min={0}
          step={1000}
          dir="ltr"
          placeholder={t("service_price")}
          value={price}
          onChange={(e) => setPrice(e.target.value)}
        />
        <button type="submit" className="btn btn-primary">
          {t("service_add")}
        </button>
      </form>

      {error && <p className="error">{error}</p>}
    </div>
  );
}
