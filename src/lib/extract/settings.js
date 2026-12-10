// Per-browser scan settings: which engine reads nameplates, and whether new
// nameplate photos are read right after upload. Kept in localStorage (they are
// conveniences for this device, not shared data). The AI key itself is stored
// by providers/byok.js.
import { useSyncExternalStore } from "react";

export const ENGINES = {
  demo: {
    label: "Demo",
    description: "Sample values so you can try the app. Nothing is actually read.",
  },
  ai: {
    label: "AI vision (your API key)",
    description: "Most accurate. Sends each nameplate photo to the AI service set up for this app, using your own API key.",
  },
  ocr: {
    label: "OCR (on this device)",
    description: "Free and private. Runs Tesseract in the browser. Struggles with worn, stamped or angled plates.",
  },
};

const ENGINE_KEY = "energyscan.engine";
const AUTO_KEY = "energyscan.autoScan";
const ENV_DEFAULT = import.meta.env?.VITE_EXTRACT_PROVIDER;
const FALLBACK = ENGINES[ENV_DEFAULT] ? ENV_DEFAULT : "demo";

const listeners = new Set();
let snapshot = read();

function read() {
  let engine = FALLBACK;
  let autoScan = true;
  try {
    const e = localStorage.getItem(ENGINE_KEY);
    if (ENGINES[e]) engine = e;
    autoScan = localStorage.getItem(AUTO_KEY) !== "0";
  } catch {
    /* storage blocked: use defaults */
  }
  return { engine, autoScan };
}

function write(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
  snapshot = read();
  if (key === ENGINE_KEY && ENGINES[value]) snapshot = { ...snapshot, engine: value };
  listeners.forEach((l) => l());
}

export const getScanSettings = () => snapshot;
export const setEngine = (engine) => ENGINES[engine] && write(ENGINE_KEY, engine);
export const setAutoScan = (on) => write(AUTO_KEY, on ? "1" : "0");

function subscribe(l) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useScanSettings() {
  return useSyncExternalStore(subscribe, getScanSettings);
}
