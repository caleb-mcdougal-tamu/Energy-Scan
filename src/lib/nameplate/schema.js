// Shared nameplate spec helpers (JS port of nameplate_scraper/schema.py).
// nameplate_schemas.json is the single source of truth for both the app and
// the standalone Python scraper — edit the JSON, not this file.
import RAW from "./nameplate_schemas.json";

export const SPEC = RAW;

export function compact(s) {
  return String(s ?? "")
    .toUpperCase()
    .replace(/’/g, "'")
    .replace(/°/g, "")
    .replace(/[^A-Z0-9/#%&']/g, "");
}

export function normName(s) {
  return String(s ?? "")
    .trim()
    .toLowerCase()
    .replace(/[\s_\-]+/g, " ");
}

export const MANUFACTURERS = (RAW.manufacturers || []).map((entry) => {
  const parts = entry
    .split("|")
    .map((p) => p.trim())
    .filter(Boolean);
  const aliases = [...new Set(parts)].sort((a, b) => b.length - a.length);
  return { name: parts[0], aliases };
});

export function schemaForTypeName(typeName) {
  const n = normName(typeName);
  for (const [key, s] of Object.entries(RAW.schemas)) {
    if (normName(s.title) === n) return key;
  }
  const padded = ` ${n} `;
  for (const key of RAW.schema_match_order || []) {
    const kws = [...(RAW.schemas[key].match || [])].sort((a, b) => b.length - a.length);
    for (const kw of kws) {
      const k = normName(kw);
      if (padded.includes(` ${k} `) || (kw.length > 5 && n.includes(k))) return key;
    }
  }
  return "general";
}

export function isExcludedType(typeName) {
  const ex = new Set((RAW.settings?.excluded_type_names || []).map(normName));
  return ex.has(normName(typeName));
}

export function fieldKeys(schemaKey) {
  const common = RAW.common_fields || [];
  const rest = RAW.schemas[schemaKey].fields.filter((k) => !common.includes(k));
  return [...common, ...rest];
}

export function schemaFields(schemaKey) {
  return fieldKeys(schemaKey).map((k) => ({ ...RAW.fields[k], key: k }));
}

// [{header, key, part: "value"|"unit"}]
export function fieldColumns(schemaKey) {
  const cols = [];
  for (const f of schemaFields(schemaKey)) {
    cols.push({ header: f.label, key: f.key, part: "value" });
    if (f.unit) cols.push({ header: `${f.label} Unit`, key: f.key, part: "unit" });
  }
  return cols;
}

export function unionFieldColumns() {
  const seen = new Set();
  const cols = [];
  for (const key of Object.keys(RAW.schemas)) {
    for (const c of fieldColumns(key)) {
      const id = `${c.key}|${c.part}`;
      if (!seen.has(id)) {
        seen.add(id);
        cols.push(c);
      }
    }
  }
  return cols;
}

export function fieldLabel(key) {
  if (!key) return "Nameplate";
  return RAW.fields[key]?.label || key;
}

export function flagsToText(flags) {
  return (flags || []).map((f) => `${fieldLabel(f.field)}: ${f.issue || "review"}`).join("; ");
}

export function schemaTitle(key) {
  return RAW.schemas[key]?.title || key;
}
