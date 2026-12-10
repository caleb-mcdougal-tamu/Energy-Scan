// No-AI nameplate reading in the browser: canvas clean-up + Tesseract.js, then
// the same parser as the standalone Python tool. Free (no AI credits), runs on
// the user's device, less accurate than AI on worn/stamped plates.
import { groupLines, parseLines } from "./parser";
import { SPEC } from "./schema";

const MAX_SIDE = 2000; // the quick "where is the text?" read
const TARGET_WORD_H = 30; // px word height for the detailed read
const MAX_CROP_SIDE = 3000;
const ALT_MIN_CONF = 0.75;

async function loadBitmap(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`photo download failed (${res.status})`);
  const blob = await res.blob();
  try {
    return await createImageBitmap(blob, { imageOrientation: "from-image" });
  } catch {
    return await createImageBitmap(blob);
  }
}

function toCanvas(bitmap, quarterTurns = 0, crop = null, scaleOverride = null) {
  const src = crop || { x: 0, y: 0, w: bitmap.width, h: bitmap.height };
  const long = Math.max(src.w, src.h);
  let scale = scaleOverride ?? Math.min(1, MAX_SIDE / long);
  if (scaleOverride == null && long * scale < 1400) scale = 1400 / long;
  if (long * scale > MAX_CROP_SIDE) scale = MAX_CROP_SIDE / long;
  const w = Math.max(1, Math.round(src.w * scale));
  const h = Math.max(1, Math.round(src.h * scale));
  const rot = ((quarterTurns % 4) + 4) % 4;
  const c = document.createElement("canvas");
  c.width = rot % 2 ? h : w;
  c.height = rot % 2 ? w : h;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.translate(c.width / 2, c.height / 2);
  ctx.rotate((rot * Math.PI) / 2);
  ctx.drawImage(bitmap, src.x, src.y, src.w, src.h, -w / 2, -h / 2, w, h);
  return { canvas: c, scale };
}

// Densest block of confidently-read words in a quick read -> crop box in
// original-photo pixels + median word height (same idea as the Python tool's
// locate_text: Tesseract tells text from texture better than shape rules).
function locateText(words, scale) {
  const good = words.filter((w) => w.conf >= 60 && (w.text.match(/[A-Za-z0-9]/g) || []).length >= 2);
  if (good.length < 4) return null;
  const hs = good.map((w) => w.bbox[3] - w.bbox[1]).sort((a, b) => a - b);
  const mh = hs[Math.floor(hs.length / 2)];
  const parent = good.map((_, i) => i);
  const find = (i) => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < good.length; i++)
    for (let j = i + 1; j < good.length; j++) {
      const a = good[i].bbox;
      const b = good[j].bbox;
      const gx = Math.max(0, Math.max(a[0], b[0]) - Math.min(a[2], b[2]));
      const gy = Math.max(0, Math.max(a[1], b[1]) - Math.min(a[3], b[3]));
      if (gx <= 6 * mh && gy <= 4 * mh) parent[find(i)] = find(j);
    }
  const groups = {};
  good.forEach((w, i) => (groups[find(i)] ||= []).push(w));
  const best = Object.values(groups).sort((a, b) => b.length - a.length)[0];
  if (best.length < 4) return null;
  const pad = 2 * mh;
  const x0 = Math.max(0, Math.min(...best.map((w) => w.bbox[0])) - pad);
  const y0 = Math.max(0, Math.min(...best.map((w) => w.bbox[1])) - pad);
  const x1 = Math.max(...best.map((w) => w.bbox[2])) + pad;
  const y1 = Math.max(...best.map((w) => w.bbox[3])) + pad;
  const bh = best.map((w) => w.bbox[3] - w.bbox[1]).sort((a, b) => a - b);
  return {
    box: { x: x0 / scale, y: y0 / scale, w: (x1 - x0) / scale, h: (y1 - y0) / scale },
    wordH: bh[Math.floor(bh.length / 2)] / scale,
  };
}

// Fill fields the best read missed from other reads of the same photo
// (port of scraper.merge_reads in the Python tool).
export function mergeReads(best, others) {
  const minConf = Math.max(ALT_MIN_CONF, Number(SPEC.settings?.min_confidence ?? 0.6));
  for (const r of others)
    for (const [k, v] of Object.entries(r.values))
      if (!best.values[k] && v.confidence >= minConf) best.values[k] = { ...v, method: v.method + "+alt" };
  if (others.length) {
    best.flags = best.flags.filter((f) => !best.values[f.field]);
    const confs = Object.values(best.values).map((v) => v.confidence);
    best.confidence = confs.length ? Math.round((100 * confs.reduce((a, b) => a + b, 0)) / confs.length) : 0;
  }
  return best;
}

// Grayscale + percentile contrast stretch (light CLAHE stand-in).
function grayStretch(src) {
  const c = document.createElement("canvas");
  c.width = src.width;
  c.height = src.height;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(src, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const hist = new Uint32Array(256);
  const g = new Uint8ClampedArray(d.length / 4);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    const v = (d[i] * 299 + d[i + 1] * 587 + d[i + 2] * 114) / 1000;
    g[j] = v;
    hist[g[j]]++;
  }
  const n = g.length;
  let lo = 0;
  let hi = 255;
  for (let acc = 0; lo < 255 && (acc += hist[lo]) < n * 0.02; lo++);
  for (let acc = 0; hi > 0 && (acc += hist[hi]) < n * 0.02; hi--);
  const span = Math.max(1, hi - lo);
  for (let i = 0, j = 0; i < d.length; i += 4, j++) {
    const v = Math.max(0, Math.min(255, ((g[j] - lo) * 255) / span));
    d[i] = d[i + 1] = d[i + 2] = v;
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

// Otsu threshold with "dark text on light background" polarity.
function otsu(grayCanvas) {
  const c = document.createElement("canvas");
  c.width = grayCanvas.width;
  c.height = grayCanvas.height;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(grayCanvas, 0, 0);
  const img = ctx.getImageData(0, 0, c.width, c.height);
  const d = img.data;
  const hist = new Float64Array(256);
  for (let i = 0; i < d.length; i += 4) hist[d[i]]++;
  const total = d.length / 4;
  let sum = 0;
  for (let t = 0; t < 256; t++) sum += t * hist[t];
  let sumB = 0;
  let wB = 0;
  let best = 0;
  let thr = 127;
  for (let t = 0; t < 256; t++) {
    wB += hist[t];
    if (!wB) continue;
    const wF = total - wB;
    if (!wF) break;
    sumB += t * hist[t];
    const mB = sumB / wB;
    const mF = (sum - sumB) / wF;
    const between = wB * wF * (mB - mF) * (mB - mF);
    if (between > best) {
      best = between;
      thr = t;
    }
  }
  let white = 0;
  for (let i = 0; i < d.length; i += 4) {
    const v = d[i] > thr ? 255 : 0;
    d[i] = d[i + 1] = d[i + 2] = v;
    if (v) white++;
  }
  if (white < total / 2) for (let i = 0; i < d.length; i += 4) d[i] = d[i + 1] = d[i + 2] = 255 - d[i];
  ctx.putImageData(img, 0, 0);
  return c;
}

function wordScore(words) {
  let s = 0;
  for (const w of words) {
    const alnum = (w.text.match(/[A-Za-z0-9]/g) || []).length;
    if (w.conf >= 40 && alnum >= 2) s += w.conf / 100;
  }
  return s;
}

// Rank reads by what parses (sum of field confidences), not by word count:
// background texture produces lots of junk "words" but no fields.
function parseScore(parsed, words) {
  return Object.values(parsed.values).reduce((a, v) => a + v.confidence, 0) + 0.01 * wordScore(words);
}

export class BrowserOcr {
  async init(onStatus) {
    const { createWorker } = await import("tesseract.js");
    this.worker = await createWorker("eng", 1, {
      logger: (m) => onStatus?.(m),
    });
    await this.worker.setParameters({ preserve_interword_spaces: "1" });
    return this;
  }

  async words(canvas, psm) {
    await this.worker.setParameters({ tessedit_pageseg_mode: String(psm) });
    const { data } = await this.worker.recognize(canvas);
    return (data.words || [])
      .filter((w) => (w.text || "").trim() && w.confidence >= 0)
      .map((w) => ({ text: w.text.trim(), conf: w.confidence, bbox: [w.bbox.x0, w.bbox.y0, w.bbox.x1, w.bbox.y1] }));
  }

  async read1(canvas, psm, schemaKey) {
    const words = await this.words(canvas, psm);
    const parsed = parseLines(groupLines(words), schemaKey);
    return { words, parsed, score: parseScore(parsed, words), psm };
  }

  /** OCR one photo URL and parse it with the given schema.
   *  1. quick read of the whole photo (also tells us where the text is)
   *  2. crop to the densest block of good words, rescale so words are ~30 px tall
   *  3. read the crop as gray / Otsu, page modes 11 and 6; keep the best by parsed fields
   *  4. fill missing fields from the other reads when confidently read */
  async read(fileUrl, schemaKey) {
    const bmp = await loadBitmap(fileUrl);
    const reads = [];
    const full = toCanvas(bmp);
    const fullGray = grayStretch(full.canvas);
    const first = await this.read1(fullGray, 11, schemaKey);
    reads.push({ ...first, region: "full", variant: "gray", rot: 0 });

    const loc = locateText(first.words, full.scale);
    if (loc) {
      const crop = toCanvas(bmp, 0, loc.box, TARGET_WORD_H / Math.max(4, loc.wordH));
      const g = grayStretch(crop.canvas);
      const b = otsu(g);
      for (const [variant, cv, psm] of [
        ["gray", g, 11],
        ["otsu", b, 11],
        ["gray", g, 6],
      ])
        reads.push({ ...(await this.read1(cv, psm, schemaKey)), region: "located", variant, rot: 0 });
    } else {
      reads.push({ ...(await this.read1(otsu(fullGray), 11, schemaKey)), region: "full", variant: "otsu", rot: 0 });
    }
    reads.sort((a, b) => b.score - a.score);
    let best = reads[0];

    const mean = best.words.length ? best.words.reduce((a, w) => a + w.conf, 0) / best.words.length : 0;
    if (mean < 50) {
      for (const q of [1, 3, 2]) {
        const r = await this.read1(otsu(grayStretch(toCanvas(bmp, q).canvas)), 11, schemaKey);
        if (r.score > best.score * 1.25 + 0.5) best = { ...r, region: "full", variant: "otsu", rot: q * 90 };
      }
    }
    bmp.close?.();
    const result = mergeReads(best.parsed, reads.filter((r) => r !== best).map((r) => r.parsed));
    result.ocr = { region: best.region, variant: best.variant, psm: best.psm, score: Math.round(best.score * 100) / 100, rotation: best.rot };
    return result;
  }

  async terminate() {
    await this.worker?.terminate();
    this.worker = null;
  }
}
