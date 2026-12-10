// OCR words -> nameplate fields. Line-for-line JS port of
// nameplate_scraper/parser.py (the standalone Python tool); both are tested
// against tests/fixtures/ocr_lines.json so they stay in step. No AI involved.
//
// lines: [[{text, conf (0-100), bbox:[x0,y0,x1,y1]}, ...], ...]
// returns {schema, values:{key:{value,unit,confidence,method}}, flags:[{field,issue}],
//          confidence (0-100), other_text, raw_text}
import { SPEC, MANUFACTURERS, compact, schemaFields } from "./schema";

const FILLER = new Set(["NO", "#", "NUMBER", "NR", "NO#", "N", "NUM"]);
const JOINERS = new Set(["-", "/", "TO", "&", ",", "OR"]);
const NUM_HEAD = /^([~≈]?[\dOoIl|.,/\-]*\d[\dOoIl|.,/\-]*)(.*)$/;
const PURE_NUM = /^[~≈]?\d[\d.,/\-]*$/;
const METHOD_W = { label: 1.0, below: 0.85, suffix: 0.9, search: 0.85, scan: 0.8 };

function median(arr) {
  if (!arr.length) return 0;
  const s = [...arr].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

class Tok {
  constructor(text, conf, bbox, line, idx) {
    this.text = text;
    this.c = compact(text);
    this.conf = Math.max(0, Math.min(100, Number(conf ?? 0)));
    [this.x0, this.y0, this.x1, this.y1] = bbox.map(Number);
    this.line = line;
    this.idx = idx;
    this.used = false;
    this.label = false;
  }
  get h() {
    return Math.max(1, this.y1 - this.y0);
  }
}

function splitColon(word) {
  const t = word.text || "";
  const count = (t.match(/:/g) || []).length;
  if (!t.includes(":") || (t.endsWith(":") && count === 1)) return [word];
  const i = t.indexOf(":");
  const left = t.slice(0, i + 1);
  const right = t.slice(i + 1);
  if (!left.replace(/:/g, "") || !right) return [word];
  const [x0, y0, x1, y1] = word.bbox;
  const cut = x0 + (x1 - x0) * (left.length / Math.max(1, t.length));
  return [
    { text: left, conf: word.conf ?? 0, bbox: [x0, y0, cut, y1] },
    ...splitColon({ text: right, conf: word.conf ?? 0, bbox: [cut, y0, x1, y1] }),
  ];
}

export function buildTokens(lines) {
  return lines.map((line, li) => {
    const toks = [];
    for (const w of line) {
      for (const part of splitColon(w)) {
        const txt = String(part.text || "").trim();
        if (!txt) continue;
        toks.push(new Tok(txt, part.conf ?? 0, part.bbox, li, toks.length));
      }
    }
    return toks;
  });
}

const lineH = (toks) => (toks.length ? median(toks.map((t) => t.h)) : 10);
const meanConf = (toks) => (toks.length ? toks.reduce((s, t) => s + t.conf, 0) / (100 * toks.length) : 0);

export function splitNum(text) {
  const m = NUM_HEAD.exec(text);
  if (!m) return [null, text];
  const head = m[1].replace(/[Oo]/g, "0").replace(/[Il|]/g, "1");
  return [head, m[2]];
}

// Repair one look-alike digit per number when that yields a standard rating:
// "466" -> "460" (volts), "66" -> "60" (Hz). Only when exactly one repair fits.
export function snapStandard(value, standard, confusions) {
  const std = new Set(standard.map(Number));
  const parts = String(value).split(/([/\-])/);
  let changed = false;
  const out = parts.map((p) => {
    if (p === "" || p === "/" || p === "-" || !/^\s*[+-]?(\d+\.?\d*|\.\d+)\s*$/.test(p)) return p;
    if (std.has(Number(p))) return p;
    const fixes = new Set();
    for (let i = 0; i < p.length; i++) {
      const rep = confusions[p[i]];
      if (rep === undefined) continue;
      const q = p.slice(0, i) + rep + p.slice(i + 1);
      if (/^\s*[+-]?(\d+\.?\d*|\.\d+)\s*$/.test(q) && std.has(Number(q))) fixes.add(q);
    }
    if (fixes.size === 1) {
      changed = true;
      return [...fixes][0];
    }
    return p;
  });
  return [out.join(""), changed];
}

function toFloat(v) {
  const m = /\d+(?:\.\d+)?/.exec(String(v || "").replace(/,/g, ""));
  return m ? parseFloat(m[0]) : null;
}

export function ratio(a, b) {
  if (a === b) return 1;
  const la = a.length;
  const lb = b.length;
  if (!la || !lb) return 0;
  let prev = Array.from({ length: lb + 1 }, (_, j) => j);
  for (let i = 1; i <= la; i++) {
    const cur = [i, ...new Array(lb).fill(0)];
    for (let j = 1; j <= lb; j++) {
      cur[j] = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + (a[i - 1] !== b[j - 1] ? 1 : 0));
    }
    prev = cur;
  }
  return 1 - prev[lb] / Math.max(la, lb);
}

const isAlpha = (s) => /^[A-Za-z]+$/.test(s);

export class NameplateParser {
  constructor(schemaKey) {
    this.schemaKey = SPEC.schemas[schemaKey] ? schemaKey : "general";
    this.fields = {};
    for (const f of schemaFields(this.schemaKey)) this.fields[f.key] = f;
    this.order = Object.keys(this.fields);
    const st = SPEC.settings || {};
    this.minConf = Number(st.min_confidence ?? 0.6);
    this.gapFactor = Number(st.gap_factor ?? 3.0);
    this.maxLen = Number(st.max_text_len ?? 60);
    this.labelIndex = new Map();
    const extra = SPEC.schemas[this.schemaKey].extra_labels || {};
    for (const k of this.order) {
      for (const lab of [...(extra[k] || []), ...(this.fields[k].labels || [])]) {
        const c = compact(lab);
        if (!c) continue;
        if (!this.labelIndex.has(c)) this.labelIndex.set(c, []);
        const arr = this.labelIndex.get(c);
        if (!arr.includes(k)) arr.push(k);
      }
    }
    // schema-specific labels win: "RATING" is power on a compressor plate, duty on a motor plate
    for (const [k, labs] of Object.entries(extra)) {
      for (const lab of labs) {
        const c = compact(lab);
        const arr = this.labelIndex.get(c);
        if (arr && arr.includes(k)) this.labelIndex.set(c, [k, ...arr.filter((x) => x !== k)]);
      }
    }
    this.confusions = { ...(st.digit_confusions || {}) };
    this.maxLabel = Math.max(0, ...[...this.labelIndex.keys()].map((c) => c.length));
    this.unitC = {};
    for (const [k, f] of Object.entries(this.fields)) {
      const out = new Map();
      for (const u of [...(f.units || []), ...(f.suffix || [])]) {
        const c = compact(u);
        if (c && !out.has(c)) out.set(c, u);
      }
      this.unitC[k] = out;
    }
  }

  parse(lines) {
    this.lines = buildTokens(lines);
    this.cands = new Map();
    this.matches = this.lines.map((toks) => this.findLabels(toks));
    this.lines.forEach((toks, li) =>
      this.matches[li].forEach((m, j) => {
        if (!m.consumed) m.done = this.valueForLabel(li, j, m, false);
      })
    );
    this.lines.forEach((toks, li) =>
      this.matches[li].forEach((m, j) => {
        if (!m.consumed && !m.done) m.done = this.valueForLabel(li, j, m, true);
      })
    );
    this.lines.forEach((toks, li) => {
      for (const m of this.matches[li]) {
        if (!m.done && !m.consumed) for (const t of toks.slice(m.start, m.end)) t.label = false;
      }
    });
    this.scanSearchFields();
    this.scanSuffixFields();
    this.detectManufacturer();
    return this.result();
  }

  // ---------- 1. labels ----------
  findLabels(toks) {
    const found = [];
    let i = 0;
    const n = toks.length;
    while (i < n) {
      if (!toks[i].c || PURE_NUM.test(toks[i].text)) {
        i++;
        continue;
      }
      let best = null;
      let acc = "";
      for (let k = 1; k < 6; k++) {
        if (i + k > n) break;
        acc += toks[i + k - 1].c;
        if (acc.length > this.maxLabel) break;
        if (this.labelIndex.has(acc)) best = [k, acc];
      }
      if (best) {
        const [k, c] = best;
        for (const t of toks.slice(i, i + k)) t.label = true;
        found.push({ start: i, end: i + k, c, keys: this.labelIndex.get(c) });
        i += k;
      } else i++;
    }
    return found;
  }

  // ---------- 2. label -> value ----------
  segment(toks, start, stop) {
    const h = lineH(toks);
    let seg = [];
    let prev = start > 0 ? toks[start - 1] : null;
    for (const t of toks.slice(start, stop)) {
      if (prev && t.x0 - prev.x1 > this.gapFactor * h) break;
      if (t.used || t.label) break;
      seg.push(t);
      prev = t;
    }
    while (seg.length && (FILLER.has(seg[0].c) || !seg[0].c)) seg = seg.slice(1);
    return seg;
  }

  valueForLabel(li, j, m, allowBelow) {
    const toks = this.lines[li];
    const keys = m.keys;
    const unitLike = keys.some((k) => this.unitC[k].has(m.c));
    const ms = this.matches[li];
    const nxt = j + 1 < ms.length ? ms[j + 1].start : toks.length;
    let result = null;
    if (!allowBelow) {
      if (unitLike && m.start > 0) {
        const p = toks[m.start - 1];
        const [head, tail] = splitNum(p.text);
        if (!p.used && !p.label && head && PURE_NUM.test(head) && tail === "")
          result = this.parseVal(keys, [p], m.c, "suffix");
      }
      if (!result) {
        const seg = this.segment(toks, m.end, nxt);
        if (seg.length) {
          const last = seg[seg.length - 1].idx;
          const after = toks.slice(last + 1, last + 3);
          result = this.parseVal(keys, seg, m.c, "label", after);
        }
      }
    } else {
      const below = this.below(li, j, m);
      if (below.length) result = this.parseVal(keys, below, m.c, "below");
    }
    if (!result) return false;
    this.add(result);
    for (const t of result.used) {
      if (t.label && t.line === li) {
        for (const m2 of ms) if (m2.start <= t.idx && t.idx < m2.end && m2 !== m) m2.consumed = true;
      }
    }
    return true;
  }

  below(li, j, m) {
    const toks = this.lines[li];
    const lab = toks.slice(m.start, m.end);
    const h = lineH(toks);
    const xl = lab[0].x0 - 0.3 * h;
    const ms = this.matches[li];
    const xr = j + 1 < ms.length ? toks[ms[j + 1].start].x0 : lab[lab.length - 1].x1 + 8 * h;
    const yBottom = Math.max(...lab.map((t) => t.y1));
    for (let nl = li + 1; nl < Math.min(li + 3, this.lines.length); nl++) {
      const cand = this.lines[nl].filter(
        (t) => t.x1 > xl && t.x0 < xr && !t.used && !t.label && t.y0 - yBottom < 2.5 * h
      );
      if (cand.length) return cand;
      if (this.lines[nl].length && this.lines[nl].some((t) => t.x1 > xl && t.x0 < xr)) return [];
    }
    return [];
  }

  pickField(keys, unit) {
    if (keys.length === 1) return keys[0];
    const uc = compact(unit);
    if (uc) for (const k of keys) if (this.unitC[k].has(uc)) return k;
    for (const k of keys) if (!this.cands.has(k)) return k;
    return keys[0];
  }

  labelUnit(k, labelC) {
    if (!this.fields[k].unit) return "";
    const entries = [...this.unitC[k].entries()].sort((a, b) => b[0].length - a[0].length);
    for (const [c, u] of entries) if (c.length >= 2 && labelC.endsWith(c)) return u;
    return "";
  }

  parseVal(keys, seg, labelC, method, after = []) {
    const primary = this.fields[keys[0]];
    const typ = primary.type || "text";
    if (typ === "number") {
      const units = new Map();
      for (const k of keys) for (const [c, u] of this.unitC[k]) units.set(c, u);
      const parsed = this.parseNumber(seg, units, after);
      if (!parsed) return null;
      let [value, unit, used] = parsed;
      const key = this.pickField(keys, unit || this.labelUnit(keys[0], labelC));
      if (!unit) unit = this.labelUnit(key, labelC);
      return this.cand(key, value, unit, used, method);
    }
    const key = keys[0];
    const parsed = this.parseText(this.fields[key], seg, after);
    if (!parsed) return null;
    const [value, used, factor] = parsed;
    return this.cand(key, value, "", used, method, factor);
  }

  parseNumber(seg, units, after = []) {
    const [head, tail] = splitNum(seg[0].text);
    if (head == null) return null;
    const parts = [head];
    let used = [seg[0]];
    let i = 1;
    let unit = "";
    if (tail) {
      const tc = compact(tail);
      if (units.has(tc)) unit = units.get(tc);
      else if (tc && tc !== "%") {
        if (!/^["'°%]+$/.test(tail)) return null;
      }
    }
    while (!unit && i < seg.length) {
      const t = seg[i];
      const tc = t.c;
      let [h2, t2] = splitNum(t.text);
      if (JOINERS.has(tc) && i + 1 < seg.length && splitNum(seg[i + 1].text)[0]) {
        const [h3, t3] = splitNum(seg[i + 1].text);
        parts.push(t.text, h3);
        used.push(t, seg[i + 1]);
        i += 2;
        if (t3) {
          if (units.has(compact(t3))) unit = units.get(compact(t3));
          break;
        }
        continue;
      }
      if (h2 == null && /^[/\-]\d/.test(t.text)) {
        [h2, t2] = splitNum(t.text.slice(1));
        h2 = t.text[0] + (h2 || "");
      }
      if (h2 && /^[/\-]/.test(h2)) {
        parts.push(h2);
        used.push(t);
        i++;
        if (t2 && units.has(compact(t2))) {
          unit = units.get(compact(t2));
          break;
        }
        continue;
      }
      break;
    }
    if (!unit) {
      const rest = [...seg.slice(i), ...(i >= seg.length ? after.filter((t) => !t.used) : [])];
      let acc = "";
      for (let k = 0; k < Math.min(3, rest.length); k++) {
        acc += rest[k].c;
        if (units.has(acc)) {
          unit = units.get(acc);
          used = used.concat(rest.slice(0, k + 1));
          break;
        }
      }
    }
    let value = parts.map((p) => ("-/".includes(p) ? p : isAlpha(p) ? ` ${p} ` : p)).join("");
    value = value.replace(/\s+/g, " ").replace(/^[ \-/,.]+|[ \-/,.]+$/g, "");
    if (!/\d/.test(value)) return null;
    return [value, unit, used];
  }

  parseText(f, seg, after = []) {
    seg = [...seg];
    const typ = f.type || "text";
    const en = f.enum || [];
    if (f.pattern) {
      const hit = this.regexIn(seg, f.pattern);
      if (hit) return [hit[0], hit[1], 1.0];
    }
    if (typ === "letter") {
      const t = seg[0];
      const c = t.c;
      if (c.length === 1 && (!en.length || en.includes(c))) return [c, [t], 1.0];
      if (c.length <= 2 && c.length >= 1 && en.includes(c.slice(0, 1))) return [c.slice(0, 1), [t], 0.7];
      return null;
    }
    if (en.length) {
      const hit = this.enumIn([...seg, ...after.filter((t) => !t.used)], en);
      if (hit && seg.includes(hit[1][0])) return [hit[0], hit[1], 1.0];
    }
    if (typ === "code") {
      if (f.require_digit) {
        // IDs (model/serial/tag...) always contain a digit; skip label words like "série"
        while (seg.length && !/\d/.test(seg[0].text)) seg = seg.slice(1);
        if (!seg.length) return null;
      }
      const used = [seg[0]];
      const h = seg[0].h;
      for (const t of seg.slice(1, 3)) {
        if (t.x0 - used[used.length - 1].x1 < 0.5 * h && (/\d/.test(t.text) || t.c.length <= 3)) used.push(t);
        else break;
      }
      const value = used
        .map((t) => t.text)
        .join(" ")
        .replace(/^[ :#;,]+|[ :#;,]+$/g, "");
      if (!compact(value) || (f.require_digit && compact(value).length < 3)) return null;
      return [value, used, 1.0];
    }
    const used = [];
    let total = 0;
    for (const t of seg) {
      if (total + t.text.length > this.maxLen) break;
      used.push(t);
      total += t.text.length + 1;
    }
    const value = used
      .map((t) => t.text)
      .join(" ")
      .replace(/^[ :#;,\-]+|[ :#;,\-]+$/g, "");
    if (!compact(value)) return null;
    return [value, used, en.length ? 0.9 : 1.0];
  }

  enumIn(toks, en) {
    const lookup = new Map();
    for (const e of en) lookup.set(compact(e), e);
    for (let i = 0; i < toks.length; i++) {
      let acc = "";
      let best = null;
      for (let k = i; k < Math.min(i + 4, toks.length); k++) {
        acc += toks[k].c;
        if (lookup.has(acc)) best = [lookup.get(acc), toks.slice(i, k + 1)];
      }
      if (best) return best;
    }
    return null;
  }

  regexIn(toks, pattern) {
    let text = "";
    const spans = [];
    let pos = 0;
    for (const t of toks) {
      spans.push([pos, pos + t.text.length, t]);
      text += t.text + " ";
      pos += t.text.length + 1;
    }
    const m = new RegExp(pattern).exec(text.toUpperCase());
    if (!m) return null;
    const start = m.index;
    const end = m.index + m[0].length;
    const used = spans.filter(([a, b]) => b > start && a < end).map((s) => s[2]);
    const val = pattern.includes(" ") ? m[0].trim() : m[0].replace(/\s+/g, "");
    return [val, used];
  }

  cand(key, value, unit, used, method, factor = 1.0) {
    const f = this.fields[key];
    let conf = meanConf(used) * METHOD_W[method] * factor;
    let issue = "unreadable";
    if (f.standard && f.type === "number") {
      const [v2, changed] = snapStandard(value, f.standard, this.confusions);
      if (changed) {
        value = v2;
        conf *= 0.85;
      }
    }
    const rng = f.range;
    if (rng && f.type === "number") {
      const v = toFloat(value);
      if (v == null || !(rng[0] <= v && v <= rng[1])) {
        conf *= 0.4;
        issue = "out of expected range";
      }
    }
    if (f.type === "letter" && f.enum && !f.enum.includes(value)) conf *= 0.5;
    return { key, value, unit, confidence: Math.round(conf * 1000) / 1000, method, used, issue };
  }

  add(c) {
    for (const t of c.used) t.used = true;
    if (!this.cands.has(c.key)) this.cands.set(c.key, []);
    this.cands.get(c.key).push(c);
  }

  hasGood(key) {
    return (this.cands.get(key) || []).some((c) => c.confidence >= this.minConf);
  }

  // ---------- 3. scans ----------
  freeLines() {
    return this.lines.map((toks) => toks.filter((t) => !t.used && !t.label));
  }

  scanSearchFields() {
    for (const k of this.order) {
      const f = this.fields[k];
      if (!f.search || this.hasGood(k) || k === "manufacturer") continue;
      const hits = [];
      for (const free of this.freeLines()) {
        if (!free.length) continue;
        if (f.enum) {
          let i = 0;
          while (i < free.length) {
            const hit = this.enumIn(free.slice(i), f.enum);
            if (!hit) break;
            hits.push(hit);
            i = free.indexOf(hit[1][hit[1].length - 1]) + 1;
            if (!f.multi) break;
          }
        }
        if (!hits.length && f.pattern) {
          const hit = this.regexIn(free, f.pattern);
          if (hit) hits.push(hit);
        }
        if (hits.length && !f.multi) break;
      }
      if (!hits.length) continue;
      if (f.multi) {
        const vals = [];
        let used = [];
        for (const [v, u] of hits) {
          if (!vals.includes(v)) vals.push(v);
          used = used.concat(u);
        }
        this.add(this.cand(k, vals.join(", "), "", used, "search"));
      } else this.add(this.cand(k, hits[0][0], "", hits[0][1], "search"));
    }
  }

  scanSuffixFields() {
    for (const k of this.order) {
      const f = this.fields[k];
      const suffix = new Map();
      for (const s of f.suffix || []) if (compact(s)) suffix.set(compact(s), s);
      if (!suffix.size || this.hasGood(k)) continue;
      const unitMap = this.unitC[k];
      for (const free of this.freeLines()) {
        let found = null;
        for (let i = 0; i < free.length; i++) {
          const t = free[i];
          const [head, tail] = splitNum(t.text);
          if (!head || !PURE_NUM.test(head)) continue;
          if (tail && suffix.has(compact(tail))) {
            found = [head, unitMap.get(compact(tail)) ?? suffix.get(compact(tail)), [t]];
          } else if (!tail && i + 1 < free.length) {
            let acc = "";
            for (let j = i + 1; j < Math.min(i + 3, free.length); j++) {
              acc += free[j].c;
              if (suffix.has(acc)) {
                found = [head, unitMap.get(acc) ?? suffix.get(acc), free.slice(i, j + 1)];
                break;
              }
            }
          }
          if (found) break;
        }
        if (found) {
          const unit = f.unit ? found[1] : "";
          this.add(this.cand(k, found[0], unit, found[2], "scan"));
          break;
        }
      }
    }
  }

  // ---------- 4. manufacturer ----------
  detectManufacturer() {
    const labelC = this.cands.get("manufacturer") || [];
    const all = this.lines.flat();
    if (!all.length) return;
    const medH = median(all.map((t) => t.h));
    let best = null; // {key:[score, relH, len], h, name, toks}
    const gt = (a, b) => {
      for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
      return false;
    };
    for (const toks of this.lines) {
      for (let i = 0; i < toks.length; i++) {
        let acc = "";
        for (let k = i; k < Math.min(i + 4, toks.length); k++) {
          acc += toks[k].c;
          if (!acc) continue;
          for (const m of MANUFACTURERS) {
            for (const a of m.aliases) {
              const ac = compact(a);
              if (ac.length < 2) continue;
              let score;
              const span = toks.slice(i, k + 1);
              const h = Math.max(...span.map((t) => t.h));
              if (acc === ac) {
                if (ac.length < 3 && (h < 1.5 * medH || Math.min(...span.map((t) => t.conf)) < 85)) continue;
                score = 1.0;
              } else if (
                ac.length >= 5 &&
                Math.abs(acc.length - ac.length) <= 2 &&
                acc.length >= 2 &&
                (acc[0] === ac[0] || acc[0] === ac[1] || acc[1] === ac[0]) // allows one lost/extra first letter
              ) {
                const r = ratio(acc, ac);
                if (r < 0.85) continue;
                score = r * 0.9;
              } else continue;
              const key = [score, Math.round((h / medH) * 10) / 10, ac.length];
              if (!best || gt(key, best.key)) best = { key, h, name: m.name, toks: span };
            }
          }
        }
      }
    }
    if (labelC.length) {
      const lc = labelC.reduce((a, b) => (b.confidence > a.confidence ? b : a));
      const name = this.canonicalMfr(lc.value);
      if (name) {
        lc.value = name;
        return;
      }
      if (best) {
        // "MFG." also appears in addresses ("MFG. FACILITY"): trust the brand dictionary
        this.cands.set("manufacturer", []);
      } else {
        lc.confidence = Math.round(lc.confidence * 0.7 * 1000) / 1000; // unknown brand: keep, but likely flagged
        return;
      }
    }
    if (best) this.add(this.cand("manufacturer", best.name, "", best.toks, "search", best.key[0] / 0.85));
  }

  canonicalMfr(text) {
    const tc = compact(text);
    for (const m of MANUFACTURERS) {
      for (const a of m.aliases) {
        const ac = compact(a);
        if (
          ac.length >= 3 &&
          (tc === ac || tc.startsWith(ac) || (ac.length >= 5 && ratio(tc.slice(0, ac.length), ac) >= 0.86))
        )
          return m.name;
      }
    }
    return null;
  }

  // ---------- 5. result ----------
  result() {
    const values = {};
    const flags = [];
    for (const k of this.order) {
      const cs = this.cands.get(k);
      if (!cs || !cs.length) continue;
      const c = cs.reduce((a, b) => (b.confidence > a.confidence ? b : a));
      if (c.confidence >= this.minConf) {
        values[k] = { value: c.value, unit: c.unit, confidence: Math.min(1, c.confidence), method: c.method };
      } else flags.push({ field: k, issue: c.issue });
    }
    for (const k of SPEC.settings?.flag_missing || []) {
      if (k === "model_number" && values.catalog_number) continue;
      if (this.fields[k] && !values[k] && !flags.some((f) => f.field === k)) flags.push({ field: k, issue: "not found" });
    }
    const confs = Object.values(values).map((v) => v.confidence);
    const other = [];
    for (const toks of this.lines) {
      const free = toks.filter((t) => !t.used && !t.label).map((t) => t.text);
      if (free.length) other.push(free.join(" "));
    }
    const raw = this.lines
      .filter((t) => t.length)
      .map((toks) => toks.map((t) => t.text).join(" "))
      .join("\n");
    return {
      schema: this.schemaKey,
      values,
      flags,
      confidence: confs.length ? Math.round((100 * confs.reduce((a, b) => a + b, 0)) / confs.length) : 0,
      other_text: other.join(" | ").slice(0, 1500),
      raw_text: raw.slice(0, 5000),
    };
  }
}

export function parseLines(lines, schemaKey) {
  return new NameplateParser(schemaKey).parse(lines);
}

// Cluster OCR words into reading-order lines (port of ocr.group_lines).
export function groupLines(words) {
  if (!words.length) return [];
  const ws = [...words].sort((a, b) => (a.bbox[1] + a.bbox[3]) / 2 - (b.bbox[1] + b.bbox[3]) / 2);
  const medH = median(ws.map((w) => Math.max(1, w.bbox[3] - w.bbox[1])));
  const lines = [];
  for (const w of ws) {
    const cy = (w.bbox[1] + w.bbox[3]) / 2;
    let placed = false;
    for (const line of lines.slice(-3).reverse()) {
      const ly0 = median(line.map((v) => v.bbox[1]));
      const ly1 = median(line.map((v) => v.bbox[3]));
      if (ly0 - 0.15 * medH <= cy && cy <= ly1 + 0.15 * medH) {
        line.push(w);
        placed = true;
        break;
      }
    }
    if (!placed) lines.push([w]);
  }
  return lines.map((l) => [...l].sort((a, b) => a.bbox[0] - b.bbox[0]));
}

// Map free text (e.g. what the AI read) to the dictionary's canonical brand name.
export function canonicalManufacturer(text) {
  return new NameplateParser("general").canonicalMfr(text);
}
