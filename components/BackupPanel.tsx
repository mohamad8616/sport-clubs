"use client";

import { useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { api } from "@/lib/api";
import { useConfirm } from "@/lib/confirm";
import { useI18n } from "@/lib/i18n";
import { useAction } from "./common";
import { useToast } from "./Toast";

/**
 * Manager-only Backup & Restore page:
 *  - Create backup: saves the whole club database to a chosen .db file.
 *  - Restore: replaces the current data from a chosen .db backup (after an automatic safety copy).
 */
export function BackupPanel({ onRestored }: { onRestored: () => void }) {
  const { t } = useI18n();
  const run = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState<"backup" | "restore" | null>(null);
  const [savedPath, setSavedPath] = useState("");
  const [restoreSrc, setRestoreSrc] = useState("");
  const filters = [{ name: t("backup_file_name"), extensions: ["db"] }];

  async function makeBackup() {
    let dest: string | null = null;
    try {
      dest = await save({
        title: t("backup_save_title"),
        defaultPath: `gym-backup-${new Date().toISOString().slice(0, 10)}.db`,
        filters,
      });
    } catch (e) {
      console.error("Save dialog failed:", e);
      toast.error(t("err_generic"));
      return;
    }
    if (!dest) return;
    const target = /\.db$/i.test(dest) ? dest : `${dest}.db`;

    setBusy("backup");
    try {
      const ok = await run(() => api.backupDatabase(target), "toast_backup_done");
      if (ok) setSavedPath(target);
    } finally {
      setBusy(null);
    }
  }

  async function restoreBackup() {
    let picked: string | string[] | null = null;
    try {
      picked = await open({ title: t("backup_open_title"), multiple: false, directory: false, filters });
    } catch (e) {
      console.error("Open dialog failed:", e);
      toast.error(t("err_generic"));
      return;
    }
    const src = typeof picked === "string" ? picked : null;
    if (!src) return;
    setRestoreSrc(src);

    if (!(await confirm(t("restore_confirm"), t("restore_action")))) return;

    setBusy("restore");
    try {
      const ok = await run(() => api.restoreDatabase(src), "toast_restore_done");
      if (ok) onRestored();
    } finally {
      setBusy(null);
    }
  }

  return (
    <section className="section">
      <h1>{t("backup_page_title")}</h1>
      <p className="muted">{t("backup_subtitle")}</p>

      <div className="backup-grid">
        <div className="panel">
          <h2 className="subtitle">{t("backup_create_card_title")}</h2>
          <p className="muted">{t("backup_create_desc")}</p>
          <p className="muted small">{t("backup_note")}</p>
          <div>
            <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={makeBackup}>
              {busy === "backup" ? t("working") : t("backup_create")}
            </button>
          </div>
          {savedPath && (
            <p className="success small">
              {t("backup_saved_to")} <span dir="ltr" className="break-anywhere">{savedPath}</span>
            </p>
          )}
        </div>

        <div className="panel">
          <h2 className="subtitle">{t("backup_restore_card_title")}</h2>
          <p className="muted">{t("backup_restore_desc")}</p>
          <p className="muted small">{t("restore_auto_safety_note")}</p>
          <p className="muted small error-note">{t("restore_warning")}</p>
          <div>
            <button type="button" className="btn btn-danger" disabled={busy !== null} onClick={restoreBackup}>
              {busy === "restore" ? t("working") : t("backup_restore")}
            </button>
          </div>
          {restoreSrc && (
            <p className="muted small">
              {t("backup_selected_file")} <span dir="ltr" className="break-anywhere">{restoreSrc}</span>
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
