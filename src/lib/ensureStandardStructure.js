import { listTypes, createType, updateType, updateAssessment } from "@/api/db";
import { mapLimit } from "@/lib/google/drive";

// Bump when the standard structure changes so existing sites re-run it.
const STRUCTURE_VERSION = "es1";

// Standard equipment types, in display order (sort_order = index + 1). Each
// name matches a nameplate schema in src/lib/nameplate/nameplate_schemas.json,
// so photos filed under it are read with that type's field list.
export const STANDARD_NAMES = [
  "Motors",
  "Pumps",
  "Compressed Air",
  "HVAC",
  "Chiller",
  "Cooling Tower",
  "Steam",
  "Water",
  "Lighting",
];

// Idempotently ensures a site contains the standard equipment types. An
// existing folder with a standard name (any case) is adopted instead of
// duplicated. User-created types are renumbered to sort_order 100+ so they
// sort below the standard ones. Records STRUCTURE_VERSION on the site when
// done so later visits skip the check. Returns true if anything changed.
export async function ensureStandardStructure(assessmentId) {
  const types = await listTypes(assessmentId);
  const byName = {};
  for (const t of types) {
    const k = t.name.trim().toLowerCase();
    if (!byName[k] || (t.is_standard && !byName[k].is_standard)) byName[k] = t;
  }

  const ops = [];
  const standardIds = new Set();
  STANDARD_NAMES.forEach((name, i) => {
    const sort_order = i + 1;
    const t = byName[name.toLowerCase()];
    if (!t) {
      ops.push(() => createType(assessmentId, { name, is_standard: true, sort_order }));
      return;
    }
    standardIds.add(t.id);
    if (t.name !== name || !t.is_standard || t.sort_order !== sort_order) {
      ops.push(() => updateType(t.id, { name, is_standard: true, sort_order }));
    }
  });

  const userTypes = types
    .filter((t) => !standardIds.has(t.id))
    .sort(
      (a, b) =>
        (a.sort_order ?? 0) - (b.sort_order ?? 0) ||
        String(a.created_date || "").localeCompare(String(b.created_date || ""))
    );
  userTypes.forEach((t, i) => {
    const sort_order = 100 + i;
    if (t.sort_order !== sort_order || t.is_standard) {
      ops.push(() => updateType(t.id, { sort_order, is_standard: false }));
    }
  });

  await mapLimit(ops, 5, (op) => op());
  await updateAssessment(assessmentId, { structure_version: STRUCTURE_VERSION });
  return ops.length > 0;
}

export function needsStructure(assessment) {
  return !!assessment?.id && assessment.structure_version !== STRUCTURE_VERSION;
}
