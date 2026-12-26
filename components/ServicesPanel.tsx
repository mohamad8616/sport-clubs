"use client";

import { FormEvent, useEffect, useState } from "react";
import { api, Service } from "@/lib/api";
import { useI18n } from "@/lib/i18n";
import { formatMoneyInput, parseMoneyInput } from "@/lib/money";
import { MoneyInput, useAction, useErrorText, useSaveShortcut } from "./common";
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
  const [busy, setBusy] = useState(false);

  async function load() {
    const list = await api.listServices();
    setServices(list);
    setDrafts(Object.fromEntries(list.map((s) => [s.id, formatMoneyInput(String(s.price_toman))])));
  }

  useEffect(() => {
    load().catch((e) => setError(errorText(e)));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function save(s: Service) {
    if (busy) return;
    const value = parseMoneyInput(drafts[s.id] ?? "");
    if (!Number.isFinite(value) || value < 0) {
      toast.error(t("err_service_price"));
      return;
    }
    setBusy(true);
    const ok = await run(() => api.updateServicePrice(s.id, value), "toast_service_saved");
    setBusy(false);
    if (ok) await load();
  }

  async function toggle(s: Service) {
    if (busy) return;
    setBusy(true);
    const ok = await run(
      () => api.setServiceActive(s.id, !s.active),
      s.active ? "toast_service_hidden" : "toast_service_shown",
    );
    setBusy(false);
    if (ok) await load();
  }

  async function add(e?: FormEvent) {
    e?.preventDefault();
    if (busy || !name.trim()) return;
    setBusy(true);
    const ok = await run(
      () => api.addService({ name: name.trim(), price_toman: parseMoneyInput(price) }),
      "toast_service_added",
    );
    setBusy(false);
    if (ok) {
      setName("");
      setPrice("");
      await load();
    }
  }

  useSaveShortcut(() => void add(), busy);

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
              <MoneyInput
                className="input price-input"
                ariaLabel={s.name}
                value={drafts[s.id] ?? ""}
                onChange={(v) => setDrafts((prev) => ({ ...prev, [s.id]: v }))}
              />
              <span className="muted small">{t("toman")}</span>
              <button type="button" className="btn btn-small btn-primary" disabled={busy} onClick={() => save(s)}>
                {t("save")}
              </button>
              <button type="button" className="btn btn-small" disabled={busy} onClick={() => toggle(s)}>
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
        <MoneyInput
          className="input price-input"
          placeholder={t("service_price")}
          value={price}
          onChange={setPrice}
        />
        <button type="submit" className="btn btn-primary" disabled={busy || !name.trim()}>
          {t("service_add")}
        </button>
      </form>

      {error && <p className="error">{error}</p>}
    </div>
  );
}
