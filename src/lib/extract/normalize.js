// Turns a provider's raw nameplate JSON into the same result shape the OCR
// parser produces: { schema, values: {key: {value, unit, confidence, method}}, flags, confidence, ... }.
// Ported from the Base44 aiExtract.js with the Base44 client removed.
import { SPEC, schemaFields } from "../nameplate/schema";
import { canonicalManufacturer } from "../nameplate/parser";

const MIN_CONF = Number(SPEC.settings?.min_confidence ?? 0.6);

/** Structured field list sent to providers for one schema key. */
export function classPayload(key) {
  return {
    key,
    title: SPEC.schemas[key].title,
    fields: schemaFields(key).map((f) => ({
      key: f.key,
      label: f.label,
      units: f.unit && f.units?.length ? f.units : [],
      hint: f.hint || "",
    })),
  };
}

/** Which classes to ask for: the folder's own type, plus motors (to split motor plates out). */
export function classesFor(folderSchema) {
  const keys = folderSchema === "motors" ? ["motors"] : [folderSchema, "motors"];
  return keys.map(classPayload);
}

export function normaliseNameplate(np, fallbackClass, method = "ai") {
  const schema = SPEC.schemas[np?.equipment_class] ? np.equipment_class : fallbackClass;
  const allowed = {};
  for (const f of schemaFields(schema)) allowed[f.key] = f;
  const values = {};
  const flags = [];
  for (const it of np?.fields || []) {
    const f = allowed[it?.key];
    if (!f) continue;
    const value = String(it.value ?? "").trim();
    const conf = Math.max(0, Math.min(1, Number(it.confidence ?? 0)));
    if (it.legible === false || !value || conf < MIN_CONF) {
      if (!values[f.key] && !flags.some((x) => x.field === f.key)) flags.push({ field: f.key, issue: "unreadable" });
      continue;
    }
    const prev = values[f.key];
    if (prev && prev.confidence >= conf) continue;
    values[f.key] = {
      value: f.key === "manufacturer" ? canonicalManufacturer(value) || value : value,
      unit: f.unit ? String(it.unit ?? "").trim() : "",
      confidence: conf,
      method,
    };
  }
  const cleanFlags = flags.filter((x) => !values[x.field]);
  for (const k of SPEC.settings?.flag_missing || []) {
    if (k === "model_number" && values.catalog_number) continue;
    if (allowed[k] && !values[k] && !cleanFlags.some((x) => x.field === k)) cleanFlags.push({ field: k, issue: "not found" });
  }
  const ordered = {};
  for (const k of Object.keys(allowed)) if (values[k]) ordered[k] = values[k];
  const confs = Object.values(ordered).map((v) => v.confidence);
  return {
    schema,
    equipment_class: schema,
    values: ordered,
    flags: cleanFlags,
    confidence: confs.length ? Math.round((100 * confs.reduce((a, b) => a + b, 0)) / confs.length) : 0,
    other_text: String(np?.other_text || "").slice(0, 1500),
    raw_text: String(np?.raw_text || "").slice(0, 5000),
  };
}
