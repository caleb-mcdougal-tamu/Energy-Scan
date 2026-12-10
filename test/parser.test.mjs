// Parity test: JS parser vs Python parser on the same OCR fixtures.
//   node --import ./test/loader.mjs test/parser.test.mjs <path-to-ocr_lines.json>
import { readFileSync } from "node:fs";
import { parseLines } from "../src/lib/nameplate/parser.js";
import { schemaForTypeName } from "../src/lib/nameplate/schema.js";

const path = process.argv[2] || "test/fixtures/ocr_lines.json";
const fixtures = JSON.parse(readFileSync(path, "utf8"));
let fail = 0;
const vals = (r) => Object.fromEntries(Object.entries(r.values).map(([k, v]) => [k, [v.value, v.unit]]));
for (const fx of fixtures) {
  const got = parseLines(fx.lines, fx.schema);
  const a = JSON.stringify(vals(got));
  const b = JSON.stringify(vals(fx.expected));
  const fa = JSON.stringify(got.flags), fb = JSON.stringify(fx.expected.flags);
  if (a !== b || fa !== fb) {
    fail++;
    console.log("MISMATCH", fx.name, "\n js:", a, fa, "\n py:", b, fb);
  } else console.log("ok", fx.name, Object.keys(got.values).length, "fields");
}
const map = { "Air Compressors": "compressed_air", "Chilled Water Pumps": "pumps", "Boilers": "steam", "Fans": "general", "Rooftop Units": "hvac", "Lighting": "lighting" };
for (const [n, want] of Object.entries(map)) {
  const got = schemaForTypeName(n);
  if (got !== want) { fail++; console.log("MISMATCH schema", n, got, want); }
}
if (fail) { console.log(fail, "failure(s)"); process.exit(1); }
console.log("all parity checks passed");
