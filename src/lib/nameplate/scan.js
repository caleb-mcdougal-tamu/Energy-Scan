// Reads NAMEPLATE photos with the chosen engine and saves each result to the
// site's "EnergyScan Data" folder in Drive. A photo is skipped next time unless
// the engine or the field spec version changed, or a rescan is asked for.
import { downloadBlob, mapLimit } from "@/lib/google/drive";
import { saveScan } from "@/api/db";
import { compressImage } from "@/lib/photoCompress";
import { readNameplates } from "@/lib/extract";
import { getScanSettings } from "@/lib/extract/settings";
import { AI_VENDOR_CONNECTED, NotConfiguredError, getApiKey } from "@/lib/extract/providers/byok";
import { SPEC, schemaForTypeName } from "./schema";

export const isNameplatePhoto = (p) => (p.photo_type || "NAMEPLATE").toUpperCase() === "NAMEPLATE";

export const isFresh = (scan, engine) => !!scan && scan.engine === engine && scan.spec_version === SPEC.version;

/** Nameplate photos that still need reading with `engine`. */
export function pendingPhotos(photos, scans, engine, { rescan = false } = {}) {
  return (photos || []).filter(isNameplatePhoto).filter((p) => rescan || !isFresh(scans?.[p.id], engine));
}

/** Why the engine can't run right now, or null if it can. */
export function engineProblem(engine) {
  if (engine !== "ai") return null;
  if (!AI_VENDOR_CONNECTED) return "No AI service is connected in this copy of EnergyScan yet. Use Demo or OCR, or see the README to connect one.";
  if (!getApiKey()) return "Add your AI API key in Settings first.";
  return null;
}

/**
 * @param {{assessmentId:string, photos:object[], types:object[], scans:object, engine?:string,
 *          onProgress?:(done:number,total:number)=>void}} opts
 * @returns {Promise<{scanned:number, failures:{photo:object, error:string}[]}>}
 */
export async function scanPhotos({ assessmentId, photos, types, scans = {}, engine = getScanSettings().engine, onProgress }) {
  const problem = engineProblem(engine);
  if (problem) throw new Error(problem);

  const typeById = Object.fromEntries((types || []).map((t) => [t.id, t]));
  const failures = [];
  let done = 0;
  let stop = null;
  onProgress?.(0, photos.length);

  await mapLimit(photos, engine === "ocr" ? 1 : 3, async (p) => {
    if (stop) return;
    const typeName = typeById[p.equipment_type_id]?.name || "General";
    const folderSchema = schemaForTypeName(typeName);
    try {
      const original = await downloadBlob(p.id);
      // Big enough for small print, small enough to keep AI requests cheap.
      const blob = await compressImage(original, engine === "ocr" ? 2400 : 2000, 0.88);
      const results = await readNameplates(blob, { typeName, folderSchema, engine });
      const scan = {
        photo_id: p.id,
        photo_name: p.name,
        engine,
        spec_version: SPEC.version,
        folder_schema: folderSchema,
        scanned_at: new Date().toISOString(),
        results,
      };
      await saveScan(assessmentId, p.id, scan, scans[p.id]?.file_id);
    } catch (e) {
      if (e instanceof NotConfiguredError) stop = e;
      failures.push({ photo: p, error: e?.message || String(e) });
    } finally {
      onProgress?.(++done, photos.length);
    }
  });
  if (stop) throw stop;
  return { scanned: photos.length - failures.length, failures };
}
