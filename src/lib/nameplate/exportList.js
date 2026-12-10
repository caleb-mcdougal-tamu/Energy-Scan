// Writes the equipment list as an Excel workbook and a CSV file.
//   Excel: Summary tab, an "Equipment List" tab with every piece of equipment
//          (key columns + notes), then one tab per equipment type with every
//          nameplate field for that type.
//   CSV:   one row per piece of equipment with every field column.
import { fieldColumns, unionFieldColumns, schemaTitle } from "./schema";
import { NOTE_FIELDS, ratingSummary } from "./equipmentList";

const LEAD = ["Equipment Type", "Equipment", "Parent Equipment"];
const KEY_FIELDS = [
  ["manufacturer", "Manufacturer"],
  ["model_number", "Model #"],
  ["serial_number", "Serial #"],
  ["mfg_date", "Mfg Date / Year"],
];
const STATUS = ["Confidence (%)", "Needs Review"];
const TAIL = ["Other Nameplate Text", "Nameplate Photos (Drive)", "Read By", "Last Read"];

const cell = (row, key, part = "value") => {
  const v = row.values[key];
  return !v ? "" : part === "unit" ? v.unit || "" : v.value ?? "";
};
const noteCells = (row) => NOTE_FIELDS.map((n) => row.notes?.[n.key] ?? "");
const photoLinks = (row) => row.photos.map((p) => p.drive_url).filter(Boolean);
const shortDate = (iso) => (iso ? String(iso).replace("T", " ").slice(0, 16) : "");

function csvEscape(v) {
  const s = String(v ?? "");
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

export function buildCsv(rows, meta = {}) {
  const cols = unionFieldColumns();
  const header = [
    "Site", ...LEAD, "Nameplate Schema", ...STATUS,
    ...cols.map((c) => c.header), ...NOTE_FIELDS.map((n) => n.label), ...TAIL,
  ];
  const lines = [header.map(csvEscape).join(",")];
  for (const r of rows) {
    lines.push(
      [
        meta.Site || "", r.type_name, r.equipment_name, r.parent_equipment, schemaTitle(r.schema),
        r.confidence, r.review_text,
        ...cols.map((c) => cell(r, c.key, c.part)), ...noteCells(r),
        r.other_text, photoLinks(r).join(" "), r.engine_text, shortDate(r.scanned_at),
      ]
        .map(csvEscape)
        .join(",")
    );
  }
  return "﻿" + lines.join("\n") + "\n"; // BOM so Excel opens UTF-8 (°F, –) correctly
}

function sheetTitle(name, used) {
  const base = String(name).replace(/[[\]:*?/\\]/g, "").slice(0, 31) || "Sheet";
  let t = base;
  let i = 2;
  while (used.has(t.toLowerCase())) {
    const suffix = ` (${i++})`;
    t = base.slice(0, 31 - suffix.length) + suffix;
  }
  used.add(t.toLowerCase());
  return t;
}

const HEAD_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FF1F2937" } };
const NOTE_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FF065F46" } };
const HEAD_FONT = { bold: true, color: { argb: "FFFFFFFF" } };
const REVIEW_FILL = { type: "pattern", pattern: "solid", fgColor: { argb: "FFFEF3C7" } };
const LINK_FONT = { color: { argb: "FF2563EB" }, underline: true };

function styleHeader(row, noteCols = new Set()) {
  row.eachCell((c, n) => {
    c.fill = noteCols.has(n) ? NOTE_FILL : HEAD_FILL;
    c.font = HEAD_FONT;
    c.alignment = { wrapText: true, vertical: "middle" };
  });
  row.height = 32;
}

function linkCell(row, colIndex, r) {
  const links = photoLinks(r);
  if (!links.length) return;
  const c = row.getCell(colIndex);
  c.value = { text: links.length === 1 ? "Open photo" : `Open photo (1 of ${links.length})`, hyperlink: links[0] };
  c.font = LINK_FONT;
}

function addTable(wb, title, used, header, rows, toCells, { noteStart, widths = {} }) {
  const sh = wb.addWorksheet(sheetTitle(title, used));
  const noteCols = new Set(NOTE_FIELDS.map((_, i) => noteStart + i + 1));
  styleHeader(sh.addRow(header), noteCols);
  const reviewCol = header.indexOf("Needs Review") + 1;
  const photoCol = header.indexOf("Nameplate Photos (Drive)") + 1;
  for (const r of rows) {
    const row = sh.addRow(toCells(r));
    if (r.needs_review && reviewCol) row.getCell(reviewCol).fill = REVIEW_FILL;
    if (photoCol) linkCell(row, photoCol, r);
  }
  sh.views = [{ state: "frozen", xSplit: 2, ySplit: 1 }];
  sh.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: header.length } };
  header.forEach((h, i) => {
    sh.getColumn(i + 1).width = widths[h] || (noteCols.has(i + 1) ? 24 : 14);
  });
  return sh;
}

const WIDTHS = {
  "Equipment Type": 18, Equipment: 26, "Parent Equipment": 20, Manufacturer: 20, "Model #": 22, "Serial #": 20,
  "Key Ratings": 36, "Needs Review": 40, "Other Nameplate Text": 40, "Nameplate Photos (Drive)": 20, "Read By": 16, "Last Read": 17,
};

/** @returns {Promise<Blob>} .xlsx */
export async function buildWorkbook(rows, meta = {}) {
  const ExcelJS = (await import("exceljs")).default;
  const wb = new ExcelJS.Workbook();
  wb.creator = "EnergyScan";

  // Summary
  const byType = new Map();
  for (const r of rows) {
    if (!byType.has(r.type_name)) byType.set(r.type_name, []);
    byType.get(r.type_name).push(r);
  }
  const ws = wb.addWorksheet("Summary");
  ws.addRow(["Equipment List"]).font = { bold: true, size: 14 };
  for (const [label, value] of Object.entries(meta)) ws.addRow([label, value ?? ""]).getCell(1).font = { bold: true };
  ws.addRow([]);
  styleHeader(ws.addRow(["Equipment Type", "Equipment Rows", "Nameplate Photos", "Rows Needing Review", "Avg Confidence (%)"]));
  const tot = [0, 0, 0];
  for (const [tname, trows] of byType) {
    const photos = trows.reduce((s, r) => s + r.photos.length, 0);
    const nRev = trows.filter((r) => r.needs_review).length;
    const scored = trows.filter((r) => r.confidence);
    const avg = scored.length ? Math.round(scored.reduce((s, r) => s + r.confidence, 0) / scored.length) : "";
    ws.addRow([tname, trows.length, photos, nRev, avg]);
    tot[0] += trows.length;
    tot[1] += photos;
    tot[2] += nRev;
  }
  ws.addRow(["Total", ...tot, ""]).font = { bold: true };
  ws.addRow([]);
  ws.addRow(["Review List"]).font = { bold: true, size: 12 };
  styleHeader(ws.addRow(["Equipment Type", "Equipment", "Issues", "Confidence (%)"]));
  const review = rows.filter((r) => r.needs_review);
  for (const r of review) {
    ws.addRow([r.type_name, r.equipment_name, r.review_text, r.confidence]).getCell(3).alignment = { wrapText: true, vertical: "top" };
  }
  if (!review.length) ws.addRow(["(nothing flagged)"]);
  [24, 30, 70, 18, 18].forEach((w, i) => (ws.getColumn(i + 1).width = w));

  const used = new Set(["summary"]);

  // Everything on one tab
  const allHeader = [...LEAD, ...KEY_FIELDS.map(([, h]) => h), "Key Ratings", ...STATUS, ...NOTE_FIELDS.map((n) => n.label), ...TAIL];
  addTable(
    wb, "Equipment List", used, allHeader, rows,
    (r) => [
      r.type_name, r.equipment_name, r.parent_equipment, ...KEY_FIELDS.map(([k]) => cell(r, k)), ratingSummary(r, 6),
      r.confidence || "", r.review_text, ...noteCells(r), r.other_text, "", r.engine_text, shortDate(r.scanned_at),
    ],
    { noteStart: LEAD.length + KEY_FIELDS.length + 1 + STATUS.length, widths: WIDTHS }
  );

  // One tab per equipment type, every field for that type
  for (const [tname, trows] of byType) {
    const cols = [];
    const seen = new Set();
    for (const sk of new Set(trows.map((r) => r.schema)))
      for (const c of fieldColumns(sk)) {
        const id = `${c.key}|${c.part}`;
        if (!seen.has(id)) {
          seen.add(id);
          cols.push(c);
        }
      }
    const header = [...LEAD, ...STATUS, ...cols.map((c) => c.header), ...NOTE_FIELDS.map((n) => n.label), ...TAIL];
    addTable(
      wb, tname, used, header, trows,
      (r) => [
        r.type_name, r.equipment_name, r.parent_equipment, r.confidence || "", r.review_text,
        ...cols.map((c) => cell(r, c.key, c.part)), ...noteCells(r),
        r.other_text, "", r.engine_text, shortDate(r.scanned_at),
      ],
      { noteStart: LEAD.length + STATUS.length + cols.length, widths: WIDTHS }
    );
  }

  const buf = await wb.xlsx.writeBuffer();
  return new Blob([buf], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" });
}
