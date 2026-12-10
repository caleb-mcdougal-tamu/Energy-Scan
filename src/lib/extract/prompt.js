// Provider-neutral prompt + JSON schema for reading nameplates with a vision model.
// Moved out of the Base44 backend function (readNameplate/entry.ts) so it can be
// used by ANY provider: browser bring-your-own-key, a Vercel /api function, or a
// local model. Pure JS, no imports, so both the browser bundle and api/ can load it.

const MAX_FIELDS = 80;
const str = (v, max = 120) => (typeof v === "string" ? v.slice(0, max) : "");

/** Sanitise a class payload (never trust a caller's free text in the prompt). */
export function cleanClasses(raw) {
  return (Array.isArray(raw) ? raw : []).slice(0, 3).flatMap((c) => {
    const key = str(c && c.key, 40);
    if (!/^[a-z0-9_]+$/.test(key)) return [];
    const fields = (Array.isArray(c.fields) ? c.fields : []).slice(0, MAX_FIELDS).flatMap((f) => {
      const fk = str(f && f.key, 40);
      if (!/^[a-z0-9_]+$/.test(fk)) return [];
      const units = Array.isArray(f.units) ? f.units.slice(0, 20).map((u) => str(u, 20)).filter(Boolean) : [];
      return [{ key: fk, label: str(f.label, 60), units, hint: str(f.hint, 160) }];
    });
    return fields.length ? [{ key, title: str(c.title, 60) || key, fields }] : [];
  });
}

function fieldLine(f) {
  const units = f.units.length ? ` [unit: ${f.units.join(", ")}]` : "";
  const hint = f.hint ? ` — ${f.hint}` : "";
  return `  - ${f.key}: ${f.label}${units}${hint}`;
}

/** Build the instruction text. `classes` must already be cleaned. */
export function buildPrompt(typeName, classes) {
  const sections = classes
    .map((c) => `Class "${c.key}" (${c.title}) fields:\n${c.fields.map(fieldLine).join("\n")}`)
    .join("\n\n");
  const names = classes.map((c) => `"${c.key}"`).join(", ");
  return `You are reading equipment NAMEPLATES from a photo taken during an industrial plant / energy walkthrough.
The photo was filed under the equipment type "${str(typeName, 80) || classes[0].title}".

Find every nameplate/data plate/rating label in the photo. For each one:
1. Choose equipment_class from: ${names}.
   Use "motors" only for an electric motor's own nameplate (e.g. the motor driving a pump, fan or compressor).
   Otherwise use "${classes[0].key}".
2. Return every field below that is PRINTED on that plate, using the field keys exactly.
   - Copy values EXACTLY as printed (keep ranges/multiple ratings like "208-230/460", keep letters/dashes in model and serial numbers). Do not convert units or calculate anything.
   - If a plate lists two ratings (e.g. 60 Hz and 50 Hz columns), use the 60 Hz rating.
   - Put the unit in "unit" (e.g. HP, kW, GPM, PSIG, °F, BTUH, TONS, LBS) when the field lists units; otherwise leave unit "".
   - Percent values: number only (e.g. "93.0").
   - If a field's label is printed but its value is unreadable (worn, glare, cut off), include it with legible=false and value "".
   - Leave out fields that are not on the plate. Never guess.
   - confidence: 0 to 1, how sure you are the value is exactly right.
3. other_text: any other printed information on the plate that does not fit a field (short).
4. raw_text: the plate's text as you read it, line by line.

If there is no readable nameplate in the photo, return an empty nameplates array.

${sections}`;
}

/** JSON schema every provider must return (structured output / tool schema). */
export function responseSchema(classKeys) {
  return {
    type: "object",
    additionalProperties: false,
    properties: {
      nameplates: {
        type: "array",
        items: {
          type: "object",
          additionalProperties: false,
          properties: {
            equipment_class: { type: "string", enum: classKeys },
            fields: {
              type: "array",
              items: {
                type: "object",
                additionalProperties: false,
                properties: {
                  key: { type: "string" },
                  value: { type: "string" },
                  unit: { type: "string" },
                  confidence: { type: "number" },
                  legible: { type: "boolean" },
                },
                required: ["key", "value", "unit", "confidence", "legible"],
              },
            },
            other_text: { type: "string" },
            raw_text: { type: "string" },
          },
          required: ["equipment_class", "fields", "other_text", "raw_text"],
        },
      },
    },
    required: ["nameplates"],
  };
}
