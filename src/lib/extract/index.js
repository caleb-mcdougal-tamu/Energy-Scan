// Nameplate extraction entry point. The rest of the app only calls
// readNameplates(); which engine does the work is a setting (see settings.js),
// so the AI vendor can be swapped without touching the UI.
//
// Every provider implements:
//   async extract({ image, typeName, classes }) -> { nameplates: RawNameplate[] }
// where
//   image   = { blob: Blob, dataUrl: string, mimeType: string }
//   classes = classesFor(folderSchema)  (structured field list, see normalize.js)
//   RawNameplate = { equipment_class, fields: [{key, value, unit, confidence, legible}], other_text, raw_text }
// (the shape the JSON schema in prompt.js describes). OCR is the exception: it
// returns parser results directly, since Tesseract has no notion of "nameplates".
import { classesFor, normaliseNameplate } from "./normalize";
import { demoProvider } from "./providers/demo";
import { byokProvider } from "./providers/byok";
import { getScanSettings } from "./settings";

const PROVIDERS = {
  demo: demoProvider,
  ai: byokProvider,
};

async function toImage(blob) {
  const dataUrl = await new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(r.result);
    r.onerror = () => reject(r.error);
    r.readAsDataURL(blob);
  });
  return { blob, dataUrl, mimeType: blob.type || "image/jpeg" };
}

let ocrEngine = null;
async function readWithOcr(blob, folderSchema) {
  if (!ocrEngine) {
    const { BrowserOcr } = await import("../nameplate/browserOcr");
    ocrEngine = await new BrowserOcr().init();
  }
  const url = URL.createObjectURL(blob);
  try {
    const res = await ocrEngine.read(url, folderSchema);
    return [{ ...res, equipment_class: res.schema || folderSchema }];
  } finally {
    URL.revokeObjectURL(url);
  }
}

/**
 * Read every nameplate in one photo.
 * @param {Blob} blob  the photo (already resized; see lib/nameplate/scan.js)
 * @param {{typeName:string, folderSchema:string, engine?:string}} opts
 * @returns {Promise<object[]>} parser-shaped results (empty if no plate found)
 */
export async function readNameplates(blob, { typeName, folderSchema, engine = getScanSettings().engine }) {
  if (engine === "ocr") return readWithOcr(blob, folderSchema);
  const provider = PROVIDERS[engine];
  if (!provider) throw new Error(`Unknown scan engine "${engine}"`);
  const image = await toImage(blob);
  const data = await provider.extract({ image, typeName, classes: classesFor(folderSchema) });
  const plates = Array.isArray(data?.nameplates) ? data.nameplates : [];
  return plates
    .map((np) => normaliseNameplate(np, folderSchema, engine))
    .filter((r) => Object.keys(r.values).length || r.flags.length);
}
