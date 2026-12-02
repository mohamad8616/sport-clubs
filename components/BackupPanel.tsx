"use client";

import { useState } from "react";
import { open, save } from "@tauri-apps/plugin-dialog";
import { api } from "@/lib/api";
import { useConfirm } from "@/lib/confirm";
import { useI18n } from "@/lib/i18n";
import { useAction } from "./common";
import { useToast } from "./Toast";

/** Manager-only: save all club data to one file, or restore it from such a file. */
export function BackupPanel({ onRestored }: { onRestored: () => void }) {
  const { t } = useI18n();
  const run = useAction();
  const confirm = useConfirm();
  const toast = useToast();
  const [busy, setBusy] = useState<"backup" | "restore" | null>(null);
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

    const target = dest;
    setBusy("backup");
    await run(() => api.backupDatabase(target), "toast_backup_done");
    setBusy(null);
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

    if (!(await confirm(t("restore_confirm"), t("restore_action")))) return;

    setBusy("restore");
    const ok = await run(() => api.restoreDatabase(src), "toast_restore_done");
    setBusy(null);
    if (ok) onRestored();
  }

  return (
    <div className="panel">
      <h2 className="subtitle">{t("backup_title")}</h2>
      <p className="muted small">{t("backup_note")}</p>
      <div className="cards">
        <button type="button" className="btn btn-primary" disabled={busy !== null} onClick={makeBackup}>
          {busy === "backup" ? t("working") : t("backup_create")}
        </button>
        <button type="button" className="btn btn-danger" disabled={busy !== null} onClick={restoreBackup}>
          {busy === "restore" ? t("working") : t("backup_restore")}
        </button>
      </div>
      <p className="muted small">{t("restore_warning")}</p>
    </div>
  );
}
