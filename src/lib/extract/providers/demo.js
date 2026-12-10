// Demo provider: returns a canned nameplate so the whole app (review table,
// equipment list, Excel export) works on a fresh GitHub clone with no AI key.
// Every value is marked as demo data in raw_text so it can't be mistaken for a real read.
export const demoProvider = {
  async extract({ classes }) {
    await new Promise((r) => setTimeout(r, 400)); // feel like a network call
    const cls = classes[0].key;
    const has = (k) => classes[0].fields.some((f) => f.key === k);
    const fields = [
      ["manufacturer", "DEMO MFR", ""],
      ["model_number", "DEMO-1234", ""],
      ["serial_number", "SN-000000", ""],
      ["power", "25", "HP"],
      ["volts", "460", ""],
      ["phase", "3", ""],
      ["hz", "60", ""],
    ]
      .filter(([k]) => has(k))
      .map(([key, value, unit]) => ({ key, value, unit, confidence: 0.9, legible: true }));
    return {
      nameplates: [
        {
          equipment_class: cls,
          fields,
          other_text: "",
          raw_text: "DEMO DATA: no AI provider is connected. Set VITE_EXTRACT_PROVIDER (see docs/ai-ocr-options.md).",
        },
      ],
    };
  },
};
