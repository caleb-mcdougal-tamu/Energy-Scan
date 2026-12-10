// Equipment-list merge rules and CSV output.
//   node --import ./test/loader.mjs test/equipmentList.test.mjs
import assert from "node:assert/strict";
import { buildEquipmentList, generalKey, motorKey, ratingSummary } from "../src/lib/nameplate/equipmentList.js";
import { buildCsv } from "../src/lib/nameplate/exportList.js";
import { normaliseNameplate } from "../src/lib/extract/normalize.js";
import { SPEC } from "../src/lib/nameplate/schema.js";

const types = [
  { id: "tM", name: "Motors", is_standard: true, sort_order: 1 },
  { id: "tP", name: "Pumps", is_standard: true, sort_order: 2 },
];
const equipment = [
  { id: "eP1", equipment_type_id: "tP", name: "CHW Pump 1", sort_order: 0 },
  { id: "eP2", equipment_type_id: "tP", name: "CHW Pump 2", sort_order: 1 },
];
const photos = [
  { id: "p1", name: "np1.jpg", equipment_type_id: "tP", equipment_id: "eP1", photo_type: "NAMEPLATE", drive_url: "https://drive/p1" },
  { id: "p2", name: "np2.jpg", equipment_type_id: "tP", equipment_id: "eP1", photo_type: "NAMEPLATE", drive_url: "https://drive/p2" },
  { id: "p3", name: "eq.jpg", equipment_type_id: "tP", equipment_id: "eP1", photo_type: "EQUIPMENT" },
  { id: "p4", name: "loose.jpg", equipment_type_id: "tM", equipment_id: null, photo_type: "NAMEPLATE" },
];

// AI output for photo 1: a pump plate plus the motor plate under it.
const pumpPlate = normaliseNameplate(
  {
    equipment_class: "pumps",
    fields: [
      { key: "manufacturer", value: "BELL & GOSSETT", unit: "", confidence: 0.95, legible: true },
      { key: "model_number", value: "e-1510 3BC", unit: "", confidence: 0.7, legible: true },
      { key: "flow", value: "450", unit: "GPM", confidence: 0.9, legible: true },
      { key: "serial_number", value: "", unit: "", confidence: 0.2, legible: false },
    ],
    raw_text: "B&G ...",
  },
  "pumps",
  "ai"
);
const motorPlate = normaliseNameplate(
  {
    equipment_class: "motors",
    fields: [
      { key: "manufacturer", value: "BALDOR", unit: "", confidence: 0.97, legible: true },
      { key: "power", value: "25", unit: "HP", confidence: 0.96, legible: true },
      { key: "volts", value: "460", unit: "", confidence: 0.95, legible: true },
    ],
  },
  "pumps",
  "ai"
);
assert.equal(pumpPlate.schema, "pumps");
assert.equal(motorPlate.schema, "motors");
assert.ok(pumpPlate.flags.some((f) => f.field === "serial_number"), "illegible field is flagged");

// Photo 2 re-reads the model more confidently.
const pumpPlate2 = normaliseNameplate(
  { equipment_class: "pumps", fields: [{ key: "model_number", value: "e-1510 3BC-S", unit: "", confidence: 0.92, legible: true }] },
  "pumps",
  "ai"
);
const scan = (id, results) => ({ photo_id: id, engine: "ai", spec_version: SPEC.version, scanned_at: "2026-12-10T10:00:00Z", results, file_id: `f_${id}` });
const scans = { p1: scan("p1", [pumpPlate, motorPlate]), p2: scan("p2", [pumpPlate2]) };

// User fixed the serial and added notes on pump 1; cleared the motor's volts.
const records = {
  eP1: { values: { serial_number: { value: "SN-123", unit: "" } }, notes: { location: "Mech Room B", operating_hours: "8760" }, reviewed: false },
  [motorKey("eP1")]: { values: { volts: { value: "", unit: "" } }, notes: {} },
};

const rows = buildEquipmentList({ types, equipment, photos, scans, records });
const byKey = Object.fromEntries(rows.map((r) => [r.key, r]));

// Every equipment folder appears, plus the motor split and the Motors General row.
assert.deepEqual(rows.map((r) => r.key).sort(), ["eP1", "eP2", generalKey("tM"), motorKey("eP1")].sort());

const p1 = byKey.eP1;
assert.equal(p1.values.manufacturer.value, "Bell & Gossett", "manufacturer is canonicalised");
assert.equal(p1.values.model_number.value, "e-1510 3BC-S", "more confident read wins");
assert.equal(p1.values.serial_number.value, "SN-123", "hand edit wins");
assert.equal(p1.values.serial_number.method, "manual");
assert.ok(!p1.flags.some((f) => f.field === "serial_number"), "hand edit clears the flag");
assert.equal(p1.notes.location, "Mech Room B");
assert.equal(p1.photos.length, 2, "only NAMEPLATE photos are attached");
assert.equal(p1.status, "scanned");

const m = byKey[motorKey("eP1")];
assert.equal(m.type_name, "Motors");
assert.equal(m.equipment_name, "CHW Pump 1 – Motor");
assert.equal(m.parent_equipment, "CHW Pump 1");
assert.equal(m.values.power.value, "25");
assert.equal(m.values.volts, undefined, "cleared value is removed");
assert.equal(ratingSummary(m), "25 HP");

assert.equal(byKey.eP2.status, "no_photo");
assert.ok(byKey.eP2.needs_review && /No nameplate photo/.test(byKey.eP2.review_text));
const g = byKey[generalKey("tM")];
assert.equal(g.status, "not_scanned");
assert.match(g.review_text, /1 photo not read yet/);

// Order: Motors type first (General row, then the split motor), then pumps in sort order.
assert.deepEqual(rows.map((r) => r.equipment_name), ["General", "CHW Pump 1 – Motor", "CHW Pump 1", "CHW Pump 2"]);

// CSV: header + one line per row, BOM, notes columns present.
const csv = buildCsv(rows, { Site: "Test Plant" });
assert.ok(csv.startsWith("﻿"));
const lines = csv.trim().split("\n");
assert.equal(lines.length, 1 + rows.length);
assert.ok(lines[0].includes("Location / Area") && lines[0].includes("Operating Hours (hr/yr)"));
assert.ok(lines.some((l) => l.includes("Mech Room B") && l.includes("SN-123")));

console.log("equipment list checks passed");
