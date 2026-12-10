// Bring-your-own-key provider: the user pastes an API key in Settings and the
// browser calls the AI vendor directly. There is no server, so the key never
// leaves the user's browser except to go to the vendor.
//
// STUB: no vendor is wired in. To connect one, implement callVisionModel()
// below with that vendor's official browser-capable SDK: send `prompt` and the
// image, require JSON that matches `schema`, and return the parsed object
// ({ nameplates: [...] }). The vendor must allow direct browser (CORS) calls.
import { buildPrompt, cleanClasses, responseSchema } from "../prompt";

const KEY_STORAGE = "energyscan.aiKey";

// Set to true once callVisionModel() below is implemented for a vendor. While
// false, the app tells users that no AI vendor is connected in this deployment.
export const AI_VENDOR_CONNECTED = false;

// Shown in Settings next to the key box, e.g. "Anthropic API key".
export const AI_VENDOR_LABEL = "AI API key";

export function getApiKey() {
  try {
    return localStorage.getItem(KEY_STORAGE) || "";
  } catch {
    return "";
  }
}

export function setApiKey(key) {
  try {
    if (key) localStorage.setItem(KEY_STORAGE, key.trim());
    else localStorage.removeItem(KEY_STORAGE);
  } catch {
    /* storage blocked: key lasts for this page only */
  }
}

export class NotConfiguredError extends Error {}

// eslint-disable-next-line no-unused-vars
async function callVisionModel({ apiKey, prompt, schema, image }) {
  // image = { base64, mimeType }
  throw new NotConfiguredError(
    "No AI vendor is connected. Implement callVisionModel() in src/lib/extract/providers/byok.js, or switch to Demo or OCR."
  );
}

export const byokProvider = {
  async extract({ image, typeName, classes }) {
    const apiKey = getApiKey();
    if (!apiKey) throw new NotConfiguredError("Add your AI API key in Settings first.");
    const clean = cleanClasses(classes);
    const base64 = String(image.dataUrl).split(",")[1] || "";
    return callVisionModel({
      apiKey,
      prompt: buildPrompt(typeName, clean),
      schema: responseSchema(clean.map((c) => c.key)),
      image: { base64, mimeType: image.mimeType },
    });
  },
};
