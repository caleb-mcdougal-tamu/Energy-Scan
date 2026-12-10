// Builds the equipment list: one row per piece of equipment, combining
//   - the Drive folders (Site > Equipment Type > Equipment),
//   - what the scan engine read from each NAMEPLATE photo, and
//   - the user's own corrections and notes.
// Several photos of the same equipment are merged, keeping the most
// confident value for each field. A hand-entered value always wins.
import { sortEquipmentTypes, sortEquipment } from "@/lib/sortOrder";
import { SPEC, schemaForTypeName, schemaFields, fieldLabel } from "./schema";
import { isNameplatePhoto } from "./scan";

// Optional notes the user can add to any row. They are written to the export.
export const NOTE_FIELDS = [
  { key: "location", label: "Location / Area", placeholder: "e.g. Building 2, Line 3" },
  { key: "asset_tag", label: "Asset Tag", placeholder: "Plant or CMMS asset ID" },
  { key: "quantity", label: "Quantity", placeholder: "1", inputMode: "numeric" },
  { key: "operating_hours", label: "Operating Hours (hr/yr)", placeholder: "e.g. 6000", inputMode: "numeric" },
  { key: "load_pct", label: "Average Load (%)", placeholder: "e.g. 75", inputMode: "decimal" },
  { key: "age_condition", label: "Age / Condition", placeholder: "e.g. installed ~2004, rewound 2019" },
  { key: "efficiency_notes", label: "Efficiency / Replacement Notes", placeholder: "e.g. standard efficiency, candidate for NEMA Premium" },
  { key: "notes", label: "Other Notes", placeholder: "", multiline: true },
];

export const ENGINE_LABEL = { demo: "Demo data", ai: "AI vision", ocr: "OCR (Tesseract)", manual: "Entered by hand" };

const MOTOR_SUFFIX = " – Motor";

// Short unit-like suffixes for fields printed without a unit column.
const SHORT = { volts: "V", fla: "A", sf_amps: "SFA", phase: "ph", hz: "Hz", rpm: "RPM" };

export const generalKey = (typeId) => `type:${typeId}`;
export const motorKey = (parentKey) => `motor:${parentKey}`;

/** "25 HP · 460 V · 3 ph · 1775 RPM" from the first few rating fields with values. */
export function ratingSummary(row, max = 4) {
  const common = new Set(SPEC.common_fields || []);
  const parts = [];
  for (const f of schemaFields(row.schema)) {
    if (common.has(f.key)) continue;
    const v = row.values[f.key];
    if (!v?.value) continue;
    if (v.unit) parts.push(`${v.value} ${v.unit}`);
    else if (SHORT[f.key]) parts.push(`${v.value} ${SHORT[f.key]}`);
    else parts.push(`${f.label}: ${v.value}`);
    if (parts.length >= max) break;
  }
  return parts.join(" · ");
}

function newRow(base) {
  return {
    values: {},
    flags: [],
    notes: {},
    reviewed: false,
    photos: [],
    sources: [],
    pending: 0,
    engines: new Set(),
    scanned_at: "",
    other_text: [],
    record: null,
    ...base,
  };
}

/**
 * @param {{types:object[], equipment:object[], photos:object[], scans:object, records:object}} data
 * @returns {object[]} rows, in display order
 */
export function buildEquipmentList({ types = [], equipment = [], photos = [], scans = {}, records = {} }) {
  const sortedTypes = sortEquipmentTypes(types);
  const typeOrder = Object.fromEntries(sortedTypes.map((t, i) => [t.id, i]));
  const typeById = Object.fromEntries(types.map((t) => [t.id, t]));
  const equipById = Object.fromEntries(equipment.map((e) => [e.id, e]));
  const motorsType =
    sortedTypes.find((t) => t.is_standard && schemaForTypeName(t.name) === "motors") ||
    sortedTypes.find((t) => schemaForTypeName(t.name) === "motors");

  const rows = new Map();
  const typeLink = (t) => `type/${t.id}`;

  // 1. Every equipment folder gets a row, scanned or not.
  for (const t of sortedTypes) {
    const list = sortEquipment(equipment.filter((e) => e.equipment_type_id === t.id));
    list.forEach((e, i) => {
      rows.set(
        e.id,
        newRow({
          key: e.id,
          type_id: t.id,
          type_name: t.name,
          type_order: typeOrder[t.id],
          order: i,
          equipment_id: e.id,
          equipment_name: e.name,
          parent_equipment: "",
          schema: schemaForTypeName(t.name),
          link: `type/${t.id}/equipment/${e.id}`,
        })
      );
    });
  }

  const generalRow = (t) => {
    const key = generalKey(t.id);
    if (!rows.has(key)) {
      rows.set(
        key,
        newRow({
          key,
          type_id: t.id,
          type_name: t.name,
          type_order: typeOrder[t.id],
          order: 10000,
          equipment_id: null,
          equipment_name: "General",
          parent_equipment: "",
          schema: schemaForTypeName(t.name),
          link: typeLink(t),
        })
      );
    }
    return rows.get(key);
  };

  const motorRow = (parent, t) => {
    const key = motorKey(parent.key);
    if (!rows.has(key)) {
      const parentName = parent.equipment_id ? parent.equipment_name : `General (${t.name})`;
      rows.set(
        key,
        newRow({
          key,
          type_id: motorsType?.id || "motors",
          type_name: motorsType?.name || "Motors",
          type_order: motorsType ? typeOrder[motorsType.id] : -1,
          order: 20000 + parent.type_order * 1000 + parent.order,
          equipment_id: null,
          equipment_name: `${parentName}${MOTOR_SUFFIX}`,
          parent_equipment: parentName,
          schema: "motors",
          link: parent.link,
        })
      );
    }
    return rows.get(key);
  };

  // 2. Merge in what was read from each nameplate photo.
  for (const p of photos) {
    if (!isNameplatePhoto(p)) continue;
    const t = typeById[p.equipment_type_id];
    if (!t) continue;
    const base = p.equipment_id && rows.has(p.equipment_id) ? rows.get(p.equipment_id) : generalRow(t);
    base.photos.push(p);
    const scan = scans[p.id];
    if (!scan) {
      base.pending++;
      continue;
    }
    (scan.results || []).forEach((res, i) => {
      // A motor plate photographed under a pump or fan gets its own Motors row.
      const split = res.schema === "motors" && base.schema !== "motors";
      const row = split ? motorRow(base, t) : base;
      if (split && !row.photos.includes(p)) row.photos.push(p);
      row.sources.push({ photo: p, scan, result: res, index: i });
      row.engines.add(scan.engine);
      if (String(scan.scanned_at) > row.scanned_at) row.scanned_at = scan.scanned_at;
      if (res.other_text) row.other_text.push(res.other_text);
      for (const [k, v] of Object.entries(res.values || {})) {
        if (!row.values[k] || v.confidence > row.values[k].confidence) row.values[k] = { ...v, method: scan.engine };
      }
      for (const f of res.flags || []) {
        if (!row.flags.some((x) => x.field === f.field && x.issue === f.issue)) row.flags.push(f);
      }
    });
    if (!(scan.results || []).length) {
      base.flags.push({ field: null, issue: `no readable nameplate in ${p.name}` });
    }
  }

  // 3. Apply the user's corrections and notes.
  for (const [key, rec] of Object.entries(records)) {
    const row = rows.get(key);
    if (!row) continue;
    row.record = rec;
    row.notes = { ...(rec.notes || {}) };
    row.reviewed = !!rec.reviewed;
    for (const [k, v] of Object.entries(rec.values || {})) {
      if (!v || String(v.value ?? "").trim() === "") delete row.values[k];
      else row.values[k] = { value: String(v.value).trim(), unit: String(v.unit || "").trim(), confidence: 1, method: "manual" };
      row.flags = row.flags.filter((f) => f.field !== k);
    }
  }

  // 4. Finish each row.
  const out = [...rows.values()].filter(
    (r) => r.equipment_id || r.photos.length || r.sources.length || r.record
  );
  for (const r of out) {
    r.flags = r.flags.filter((f) => !f.field || !r.values[f.field]);
    if (!r.photos.length) r.status = "no_photo";
    else if (r.pending && !r.sources.length) r.status = "not_scanned";
    else r.status = "scanned";
    const confs = Object.values(r.values).map((v) => v.confidence);
    r.confidence = confs.length ? Math.round((100 * confs.reduce((a, b) => a + b, 0)) / confs.length) : 0;
    r.engine_text = [...r.engines].map((e) => ENGINE_LABEL[e] || e).join(", ");
    r.other_text = [...new Set(r.other_text)].join(" | ").slice(0, 2000);
    r.review_text = reviewText(r);
    r.needs_review = !!r.review_text;
  }
  return out.sort((a, b) => a.type_order - b.type_order || a.order - b.order || a.equipment_name.localeCompare(b.equipment_name));
}

function reviewText(r) {
  if (r.reviewed) return "";
  const issues = [];
  if (r.status === "no_photo") issues.push("No nameplate photo");
  if (r.pending) issues.push(`${r.pending} photo${r.pending === 1 ? "" : "s"} not read yet`);
  for (const f of r.flags) issues.push(f.field ? `${fieldLabel(f.field)}: ${f.issue || "review"}` : f.issue || "review");
  if (r.engines.has("demo")) issues.push("Demo data, not a real read");
  return issues.join("; ");
}
