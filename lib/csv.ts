"use client";

import { save } from "@tauri-apps/plugin-dialog";
import { api } from "./api";

/** Escapes one CSV cell per RFC 4180. */
function cell(v: string | number): string {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

/** Builds a CRLF-joined CSV document. The backend adds the UTF-8 BOM for Excel. */
export function buildCsv(rows: (string | number)[][]): string {
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

/**
 * Opens the native "Save as" dialog and writes the CSV via the Rust backend (so Excel opens
 * Persian characters correctly). Returns the saved path, or null if the user cancelled.
 */
export async function saveCsvFile(
  title: string,
  defaultFileName: string,
  rows: (string | number)[][],
): Promise<string | null> {
  const picked = await save({
    title,
    defaultPath: defaultFileName,
    filters: [{ name: "CSV", extensions: ["csv"] }],
  });
  if (!picked) return null;
  const dest = /\.csv$/i.test(picked) ? picked : `${picked}.csv`;
  await api.exportTextFile(dest, buildCsv(rows));
  return dest;
}
