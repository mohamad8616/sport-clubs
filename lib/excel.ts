import { save } from "@tauri-apps/plugin-dialog";
import { api } from "./api";

function escapeXml(value: string | number): string {
  return String(value)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

/**
 * Saves rows as an Excel-compatible SpreadsheetML (.xls) file.
 * Excel and WPS open this format directly; it needs no extra library.
 */
export async function saveExcelFile(
  title: string,
  sheetName: string,
  defaultName: string,
  rows: (string | number)[][],
): Promise<boolean> {
  const dest = await save({
    title,
    defaultPath: defaultName,
    filters: [{ name: "Excel", extensions: ["xls"] }],
  });
  if (!dest) return false;
  const target = /\.xls$/i.test(dest) ? dest : `${dest}.xls`;
  const body = rows
    .map((row, rowIndex) => {
      const cells = row
        .map((cell) => {
          const isNumber = typeof cell === "number" && Number.isFinite(cell);
          const type = isNumber ? "Number" : "String";
          return `<Cell><Data ss:Type="${type}">${escapeXml(cell)}</Data></Cell>`;
        })
        .join("");
      const style = rowIndex === 0 ? ' ss:StyleID="head"' : "";
      return `<Row${style}>${cells}</Row>`;
    })
    .join("");
  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>' +
    '<?mso-application progid="Excel.Sheet"?>' +
    '<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet" ' +
    'xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet">' +
    '<Styles><Style ss:ID="head"><Font ss:Bold="1"/></Style></Styles>' +
    `<Worksheet ss:Name="${escapeXml(sheetName.slice(0, 31) || "Sheet1")}"><Table>${body}</Table></Worksheet>` +
    "</Workbook>";
  await api.exportTextFile(target, xml);
  return true;
}
