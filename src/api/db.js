// EnergyScan data layer. Everything lives in Google Drive; there is no
// database or server:
//
//   EnergyScan/                   root folder in the creator's My Drive
//     <Site>/                     folder, properties.es_kind = "assessment"
//       <Equipment type>/         any subfolder (except Exports / EnergyScan Data)
//         photo.jpg               type-level ("General") photo
//         <Equipment>/            any subfolder of a type
//           photo.jpg
//       EnergyScan Data/          nameplate scan results + user edits, as JSON (es_kind = "data")
//       Exports/                  saved equipment lists (es_kind = "exports")
//
// In code a site is still called an "assessment" (the data model came from
// EnergyLens). Properties use the `es_kind` key, not EnergyLens's `el_kind`,
// so the two apps never list each other's folders.
//
// Record fields (photo tag, sort order, site, ...) are stored as public Drive
// file `properties`, so anyone the assessment folder is shared with sees the
// same data. Records use the Drive file ID as their `id`. Deleting moves
// folders/files to the Drive trash.
import {
  FOLDER_MIME,
  listFiles,
  listChildren,
  getFile,
  createFolder,
  updateFile,
  trashFile,
  copyFile,
  uploadFile,
  updateFileContent,
  downloadBlob,
  toProperties,
  mapLimit,
  folderUrl,
  fileUrl,
} from "@/lib/google/drive";

const ROOT_NAME = "EnergyScan";
const DATA_NAME = "EnergyScan Data";
const EXPORTS_NAME = "Exports";
const IMAGE_QUERY = "mimeType contains 'image/'";
const FOLDER_QUERY = `mimeType = '${FOLDER_MIME}'`;

const props = (f) => f.properties || {};
const num = (v) => (v === undefined || v === null || v === "" ? undefined : Number(v));
const bool = (v) => v === "true";

// EXIF time from Drive looks like "2024:05:01 13:45:10".
function exifToIso(t) {
  if (!t) return null;
  const m = String(t).match(/^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2}):(\d{2})/);
  if (!m) return null;
  const d = new Date(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

// ---- Mappers -------------------------------------------------------------

function toAssessment(f) {
  const p = props(f);
  const owner = f.owners?.[0];
  return {
    id: f.id,
    name: f.name,
    site_location: p.site_location || "",
    assessment_date: p.assessment_date || "",
    assessment_number: p.assessment_number || "",
    created_by: p.created_by || owner?.emailAddress || "",
    created_date: f.createdTime,
    list_file_id: p.list_file_id || "",
    list_file_url: p.list_file_id ? fileUrl(p.list_file_id) : "",
    structure_version: p.structure_version || "",
    shared: owner ? !owner.me : true,
    drive_url: folderUrl(f.id),
  };
}

function toType(f, assessmentId) {
  const p = props(f);
  return {
    id: f.id,
    assessment_id: assessmentId,
    name: f.name,
    is_standard: bool(p.is_standard),
    sort_order: num(p.sort_order),
    created_date: f.createdTime,
  };
}

function toEquipment(f, typeId) {
  const p = props(f);
  return {
    id: f.id,
    equipment_type_id: typeId,
    name: f.name,
    notes: f.description || "",
    is_standard: bool(p.is_standard),
    sort_order: num(p.sort_order),
    created_date: f.createdTime,
  };
}

function toPhoto(f, { assessmentId, typeId, equipmentId }) {
  const p = props(f);
  return {
    id: f.id,
    assessment_id: assessmentId,
    equipment_type_id: typeId,
    equipment_id: equipmentId || null,
    name: f.name,
    mime_type: f.mimeType,
    // Untagged images (e.g. dropped into the folder from Drive) count as nameplates.
    photo_type: (p.photo_type || "NAMEPLATE").toUpperCase(),
    caption: f.description || "",
    captured_at: p.captured_at || exifToIso(f.imageMediaMetadata?.time) || f.createdTime,
    created_date: f.createdTime,
    thumbnail_link: f.thumbnailLink || "",
    drive_url: f.webViewLink || fileUrl(f.id),
  };
}

const parentIn = (f, ids) => (f.parents || []).find((id) => ids.has(id));

// ---- Root folder ---------------------------------------------------------

let rootPromise = null;

async function findOrCreateRoot() {
  const found = await listFiles(
    `${FOLDER_QUERY} and trashed = false and 'me' in owners and properties has { key='es_kind' and value='root' }`,
    { fields: "id,createdTime" }
  );
  if (found.length) {
    found.sort((a, b) => a.createdTime.localeCompare(b.createdTime));
    return found[0].id;
  }
  const f = await createFolder(ROOT_NAME, "root", { properties: { es_kind: "root" } });
  return f.id;
}

function getRootFolderId() {
  if (!rootPromise) {
    rootPromise = findOrCreateRoot().catch((e) => {
      rootPromise = null;
      throw e;
    });
  }
  return rootPromise;
}

export function resetDriveCache() {
  rootPromise = null;
  kindFolders.clear();
}

// ---- Assessments -----------------------------------------------------------

// Every assessment folder the user can see: their own plus any shared with
// them (directly or via a shared drive). Newest first.
export async function listAssessments() {
  const files = await listFiles(
    `${FOLDER_QUERY} and trashed = false and properties has { key='es_kind' and value='assessment' }`
  );
  return files
    .map(toAssessment)
    .sort((a, b) => String(b.created_date).localeCompare(String(a.created_date)));
}

export async function getAssessment(id) {
  return toAssessment(await getFile(id));
}

export async function createAssessment({ name, site_location, assessment_date, created_by }) {
  const root = await getRootFolderId();
  const f = await createFolder(name, root, {
    properties: { es_kind: "assessment", site_location, assessment_date, created_by },
  });
  return toAssessment(f);
}

export async function updateAssessment(id, patch) {
  const { name, ...rest } = patch;
  const meta = {};
  if (name !== undefined) meta.name = name;
  if (Object.keys(rest).length) meta.properties = toProperties(rest);
  return toAssessment(await updateFile(id, meta));
}

export function deleteAssessment(id) {
  return trashFile(id);
}

// ---- Equipment types ---------------------------------------------------------

export async function listTypes(assessmentId) {
  const files = await listChildren([assessmentId], FOLDER_QUERY);
  return files
    .filter((f) => !["exports", "data"].includes(props(f).es_kind))
    .map((f) => toType(f, assessmentId));
}

export async function getType(id) {
  const f = await getFile(id);
  return toType(f, f.parents?.[0]);
}

export async function createType(assessmentId, { name, is_standard = false, sort_order }) {
  const f = await createFolder(name, assessmentId, {
    properties: { es_kind: "type", is_standard: String(!!is_standard), sort_order },
  });
  return toType(f, assessmentId);
}

function folderPatch(patch) {
  const { name, notes, ...rest } = patch;
  const meta = {};
  if (name !== undefined) meta.name = name;
  if (notes !== undefined) meta.description = notes;
  const p = {};
  if (rest.is_standard !== undefined) p.is_standard = String(!!rest.is_standard);
  if (rest.sort_order !== undefined) p.sort_order = rest.sort_order;
  if (Object.keys(p).length) meta.properties = toProperties(p);
  return meta;
}

export async function updateType(id, patch) {
  const f = await updateFile(id, folderPatch(patch));
  return toType(f, f.parents?.[0]);
}

export function deleteType(id) {
  return trashFile(id);
}

// ---- Equipment -------------------------------------------------------------

export async function listEquipment(typeId) {
  const files = await listChildren([typeId], FOLDER_QUERY);
  return files.map((f) => toEquipment(f, typeId));
}

export async function getEquipment(id) {
  const f = await getFile(id);
  return toEquipment(f, f.parents?.[0]);
}

export async function createEquipment(typeId, { name, is_standard = false, sort_order }) {
  const f = await createFolder(name, typeId, {
    properties: { es_kind: "equipment", is_standard: String(!!is_standard), sort_order },
  });
  return toEquipment(f, typeId);
}

export async function updateEquipment(id, patch) {
  const f = await updateFile(id, folderPatch(patch));
  return toEquipment(f, f.parents?.[0]);
}

export function deleteEquipment(id) {
  return trashFile(id);
}

// ---- Whole assessment tree ---------------------------------------------------

// Loads types, equipment and photos for an assessment in three Drive queries.
// Images dropped straight into these folders from Drive show up too (tagged
// EQUIPMENT until retagged in the app).
export async function loadAssessmentTree(assessmentId) {
  const types = await listTypes(assessmentId);
  const typeIds = new Set(types.map((t) => t.id));
  const eqFiles = typeIds.size ? await listChildren([...typeIds], FOLDER_QUERY) : [];
  const equipment = eqFiles.map((f) => toEquipment(f, parentIn(f, typeIds)));
  const eqToType = Object.fromEntries(equipment.map((e) => [e.id, e.equipment_type_id]));
  const folderIds = new Set([...typeIds, ...equipment.map((e) => e.id)]);
  const photoFiles = folderIds.size ? await listChildren([...folderIds], IMAGE_QUERY) : [];
  const photos = photoFiles
    .map((f) => {
      const parent = parentIn(f, folderIds);
      const equipmentId = eqToType[parent] ? parent : null;
      const typeId = equipmentId ? eqToType[parent] : parent;
      return toPhoto(f, { assessmentId, typeId, equipmentId });
    })
    .sort((a, b) => String(b.created_date).localeCompare(String(a.created_date)));
  const equipmentByType = {};
  for (const e of equipment) (equipmentByType[e.equipment_type_id] ||= []).push(e);
  return { types, equipment, equipmentByType, photos };
}

export async function listPhotos(assessmentId) {
  return (await loadAssessmentTree(assessmentId)).photos;
}

// ---- Photos ------------------------------------------------------------------

export async function uploadPhoto(blob, { name, typeId, equipmentId, photo_type, captured_at }) {
  return uploadFile(blob, {
    name,
    mimeType: blob.type || "image/jpeg",
    parents: [equipmentId || typeId],
    properties: toProperties({ es_kind: "photo", photo_type, captured_at }),
  });
}

// Copies photos the user picked from anywhere in their Drive into the
// type/equipment folder; the originals are left untouched.
export async function importDrivePhotos(files, { typeId, equipmentId, photo_type, onProgress }) {
  let done = 0;
  const failed = [];
  const created = [];
  await mapLimit(files, 3, async (f) => {
    try {
      const copy = await copyFile(f.id, {
        name: f.name,
        parents: [equipmentId || typeId],
        properties: toProperties({
          es_kind: "photo",
          photo_type,
          captured_at: exifToIso(f.imageMediaMetadata?.time) || f.createdTime,
        }),
      });
      created.push(copy);
    } catch (e) {
      failed.push({ name: f.name, error: e?.message || "failed" });
    }
    onProgress?.(++done, files.length);
  });
  return { failed, created };
}

export async function updatePhoto(id, { photo_type, caption }) {
  const meta = {};
  if (photo_type !== undefined) meta.properties = toProperties({ photo_type });
  if (caption !== undefined) meta.description = caption;
  return updateFile(id, meta);
}

export async function updatePhotos(ids, patch) {
  await mapLimit(ids, 4, (id) => updatePhoto(id, patch));
}

export function deletePhoto(id) {
  return trashFile(id);
}

// ---- Site sub-folders (Exports, EnergyScan Data) -----------------------------

// Cached per site so two saves at the same time don't each create the folder.
const kindFolders = new Map();

async function findOrCreateKindFolder(assessmentId, kind, name) {
  const found = await listChildren(
    [assessmentId],
    `${FOLDER_QUERY} and properties has { key='es_kind' and value='${kind}' }`,
    { fields: "id,createdTime" }
  );
  if (found.length) {
    found.sort((a, b) => a.createdTime.localeCompare(b.createdTime));
    return found[0].id;
  }
  const f = await createFolder(name, assessmentId, { properties: { es_kind: kind } });
  return f.id;
}

function getKindFolderId(assessmentId, kind, name) {
  const key = `${kind}:${assessmentId}`;
  if (!kindFolders.has(key)) {
    const p = findOrCreateKindFolder(assessmentId, kind, name);
    p.catch(() => kindFolders.delete(key));
    kindFolders.set(key, p);
  }
  return kindFolders.get(key);
}

// ---- Nameplate scans and equipment edits ---------------------------------------
//
// Stored as small JSON files in the site's "EnergyScan Data" folder, so they are
// shared with everyone the site folder is shared with:
//   scan_<photoId>.json      es_kind=scan,   photo_id   -> what the engine read
//   equipment_<key>.json     es_kind=record, record_key -> the user's corrections + notes
// (Drive properties are limited to 124 bytes, too small for results.)

const JSON_MIME = "application/json";
const jsonBlob = (obj) => new Blob([JSON.stringify(obj)], { type: JSON_MIME });
const safeName = (s) => String(s).replace(/[^A-Za-z0-9_-]/g, "_");

/** @returns {Promise<{scans: Object<string, object>, records: Object<string, object>}>} */
export async function loadSiteData(assessmentId) {
  const out = { scans: {}, records: {} };
  const folders = await listChildren(
    [assessmentId],
    `${FOLDER_QUERY} and properties has { key='es_kind' and value='data' }`,
    { fields: "id" }
  );
  if (!folders.length) return out;
  const files = await listChildren(
    folders.map((f) => f.id),
    `mimeType = '${JSON_MIME}'`,
    { fields: "id,name,properties,modifiedTime" }
  );
  // If two people saved the same item at once there can be duplicates: keep the newest.
  const newer = (cur, f) => !cur || String(f.modifiedTime) > String(cur.modified_time);
  await mapLimit(files, 8, async (f) => {
    const p = props(f);
    const target = p.es_kind === "scan" ? out.scans : p.es_kind === "record" ? out.records : null;
    const key = p.es_kind === "scan" ? p.photo_id : p.record_key;
    if (!target || !key || !newer(target[key], f)) return;
    try {
      const data = JSON.parse(await (await downloadBlob(f.id)).text());
      if (newer(target[key], f)) target[key] = { ...data, file_id: f.id, modified_time: f.modifiedTime };
    } catch {
      /* unreadable file: ignore it, a rescan or save will replace it */
    }
  });
  return out;
}

async function saveDataFile(assessmentId, fileId, data, { name, properties }) {
  const clean = { ...data };
  delete clean.file_id;
  delete clean.modified_time;
  if (fileId) {
    const f = await updateFileContent(fileId, jsonBlob(clean), { mimeType: JSON_MIME });
    return f.id;
  }
  const parent = await getKindFolderId(assessmentId, "data", DATA_NAME);
  const f = await uploadFile(jsonBlob(clean), {
    name,
    mimeType: JSON_MIME,
    parents: [parent],
    properties: toProperties(properties),
  });
  return f.id;
}

/** Save what an engine read from one photo. Returns the Drive file id. */
export function saveScan(assessmentId, photoId, scan, fileId) {
  return saveDataFile(assessmentId, fileId, scan, {
    name: `scan_${safeName(photoId)}.json`,
    properties: { es_kind: "scan", photo_id: photoId },
  });
}

/** Save the user's corrections and notes for one equipment-list row. */
export function saveRecord(assessmentId, recordKey, record, fileId) {
  return saveDataFile(assessmentId, fileId, record, {
    name: `equipment_${safeName(recordKey)}.json`,
    properties: { es_kind: "record", record_key: recordKey },
  });
}

// ---- Exports -------------------------------------------------------------------

// Local date-time for export file names, e.g. "2026-10-21_1430".
export function exportStamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}_${p(d.getHours())}${p(d.getMinutes())}`;
}

// Saves a copy of an exported equipment list into the site's Exports folder.
// Earlier exports are kept as history; `latestKey` ("list_file_id") records the
// newest one on the site for the "Last export" link.
export async function saveExport(assessment, blob, { filename, mimeType, latestKey }) {
  const parent = await getKindFolderId(assessment.id, "exports", EXPORTS_NAME);
  const f = await uploadFile(blob, { name: filename, mimeType, parents: [parent] });
  if (latestKey) await updateAssessment(assessment.id, { [latestKey]: f.id });
  return f;
}
