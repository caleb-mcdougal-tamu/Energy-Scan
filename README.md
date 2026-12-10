# EnergyScan

Read industrial equipment nameplates from photos and build an equipment list for plant and energy managers.

EnergyScan is a mobile-friendly web app and a sister app to [Energy Lens](https://github.com/caleb-mcdougal-tamu/Energy-Lens). You photograph each nameplate, filed under Site → Equipment Type → Equipment. The app reads each plate: manufacturer, model, serial, and the ratings for that type of equipment (HP/kW, volts, amps, flow, capacity, efficiency and so on). You check and correct the values, add your own notes, and export the whole site as an Excel or CSV equipment list.

There is no backend or database. Photos, results and exports live in each user's own **Google Drive**, so hosting is free. The app is a static site; Vercel's free tier works well.

## How it works

1. **Create a site.** It starts with nine standard equipment types: Motors, Pumps, Compressed Air, HVAC, Chiller, Cooling Tower, Steam, Water and Lighting. You can add your own types, such as Fans or Transformers.
2. **Add equipment and photos.** Under a type, add each piece of equipment and photograph its nameplate.
   - **Camera:** take a photo on a phone in the field.
   - **Library:** pick photos from your files at a desk.
   - **Drive:** import photos already in Google Drive.
   - Photos tagged **NAMEPLATE** (the default) are read. **EQUIPMENT** and **OTHER** photos are only stored.
3. **Read the nameplates.**
   - New nameplate photos are read as soon as they upload (you can turn this off in Settings).
   - **Read N nameplates** catches up on any photos not read yet. It's on the site, type and equipment pages.
   - Each field is matched to that equipment type's field list (`src/lib/nameplate/nameplate_schemas.json`).
   - A motor plate found under a pump or fan becomes its own row, for example "CHW Pump 1 – Motor" under Motors.
4. **Review.** Each equipment page shows what was read, a confidence score for each value, and anything that needs review. **Edit** lets you:
   - correct values (a hand-entered value always wins);
   - add optional notes: Location / Area, Asset Tag, Quantity, Operating Hours, Average Load, Age / Condition, Efficiency / Replacement Notes, and Other Notes;
   - mark the item reviewed.
5. **Equipment list and export.** The **Equipment list** page shows the whole site. It is a table on a computer and cards on a phone, with filters for "needs review" and "no nameplate photo". **Export** writes:
   - **Excel:** a Summary tab with a review list, an *Equipment List* tab with one row per piece of equipment (key fields, ratings and your notes), and one tab per equipment type with every nameplate field. Each row links to its nameplate photo in Drive.
   - **CSV:** one row per piece of equipment with every field.

   Each export is downloaded and also saved in the site's `Exports` folder in Drive.

## How nameplates are read

Choose the engine in **Settings** (gear icon). The choice is saved per browser.

| Engine | What it does |
|---|---|
| **Demo** (default) | Fills in sample values marked "Demo data" so you can try the whole flow. Nothing is actually read. |
| **AI vision (your API key)** | Sends each nameplate photo to a vision AI model, using the user's **own API key**. This is by far the most accurate engine. **No AI service is connected yet**: see *Connecting an AI service* below. |
| **OCR (on this device)** | Free and private. Tesseract runs in the browser and a rule-based parser maps the text to fields. Works on clean printed labels but struggles with stamped, embossed, painted or angled plates. Downloads about 10 MB of OCR data the first time. |

Values the engine isn't confident about (below 60%) are left blank and flagged for review rather than guessed.

### Connecting an AI service

The AI call is a stub, so whoever deploys EnergyScan can choose their own vendor. Everything else is already in place:
- the prompt and the JSON answer format (`src/lib/extract/prompt.js`);
- the key box in Settings, with the key kept in the user's browser;
- turning the answer into fields (`src/lib/extract/normalize.js`).

To connect a vendor:

1. In [`src/lib/extract/providers/byok.js`](src/lib/extract/providers/byok.js), implement `callVisionModel({ apiKey, prompt, schema, image })`. Send `prompt` and the image (`image.base64`, `image.mimeType`) to the vendor's vision model with its official SDK, ask for JSON matching `schema`, and return the parsed object (`{ nameplates: [...] }`). The vendor must allow calls straight from the browser (CORS).
2. Set `AI_VENDOR_CONNECTED = true` and `AI_VENDOR_LABEL` (for example "Anthropic API key") in the same file.
3. Optionally, set `VITE_EXTRACT_PROVIDER=ai` so new browsers default to AI.

Each user then pastes their own key in Settings, and requests go straight from their browser to the AI service. The key is kept in that browser's local storage. That is fine for personal and team use, but users should clear it on shared computers. [`docs/ai-ocr-options.md`](docs/ai-ocr-options.md) covers other designs that were considered, such as a server-side key or a local model.

## How data is stored

When a user signs in with Google, the app creates an `EnergyScan` folder in their My Drive:

```
My Drive/
└─ EnergyScan/
   └─ Plant 4 Survey/                ← a site
      ├─ Motors/                     ← equipment type
      │   ├─ nameplate_….jpg         ← "General" photo for the type
      │   └─ AHU-1 Supply Fan/       ← equipment
      │       └─ nameplate_….jpg
      ├─ Pumps/ …
      ├─ EnergyScan Data/            ← what was read (scan_<photo>.json) and your edits/notes (equipment_<id>.json)
      └─ Exports/                    ← every Excel/CSV equipment list you export (timestamped)
```

- Photos are ordinary Drive files. Photo tags and other details are saved as Drive file *properties*.
- Images dropped straight into these folders in Drive appear in the app and are treated as nameplates.
- **Teams:** share a site folder in Drive with **Editor** access. It then appears for teammates, and everyone sees the same photos, results and notes.
- **Deleting** moves things to the owner's Drive trash, where they can be restored for 30 days.
- EnergyScan is separate from Energy Lens: it marks its folders with its own Drive property (`es_kind`), so neither app lists the other's folders.

## Setup

### 1. Google OAuth client ID

EnergyScan uses Google sign-in with the full Drive scope, like Energy Lens.

**To reuse the Energy Lens Google Cloud project:**
1. Open [Google Cloud Console](https://console.cloud.google.com/) → *APIs & Services → Credentials*, and open the Energy Lens OAuth client.
2. Add EnergyScan's Vercel URL (for example `https://energy-scan.vercel.app`) under **Authorized JavaScript origins**. Keep `http://localhost:5173` for local development.
3. Use the same client ID in step 2 below.

The Google sign-in screen will show that project's app name (Energy Lens). To show "EnergyScan" instead, create a separate project following the Energy Lens README's setup steps.

### 2. Deploy to Vercel

1. In [Vercel](https://vercel.com/new), **Import** this GitHub repository. Vercel detects Vite, and `vercel.json` sets the install and build commands, the `dist` output folder and the single-page-app rewrites.
2. Under **Environment Variables**, add `VITE_GOOGLE_CLIENT_ID` (the client ID from step 1). Optionally add `VITE_EXTRACT_PROVIDER` (`demo`, `ai` or `ocr`).
3. Deploy. Then make sure the deployed URL is listed in the OAuth client's **Authorized JavaScript origins**; changes can take a few minutes to apply.

### Local development (optional)

Needs Node.js 20 or later.

```bash
npm install
cp .env.example .env.local   # then set VITE_GOOGLE_CLIENT_ID
npm run dev                  # http://localhost:5173
npm test                     # parser + equipment-list tests
```

## Project structure

```
src/
  api/db.js                       Data layer: sites, types, equipment, photos, scans, edits ↔ Drive
  lib/google/                     Google sign-in and a small Drive v3 REST client
  lib/extract/                    Nameplate reading
    index.js                        readNameplates(): picks the engine
    prompt.js                       Vendor-neutral AI prompt and JSON answer format
    normalize.js                    AI answer → field values, confidence and review flags
    providers/byok.js               Bring-your-own-key AI provider (stub to fill in)
    providers/demo.js               Demo data
    settings.js                     Engine choice and auto-read setting (per browser)
  lib/nameplate/
    nameplate_schemas.json          Equipment types, fields, units, value ranges, ~250 manufacturers
    parser.js, browserOcr.js        Rule-based OCR text parser and in-browser Tesseract engine
    scan.js                         Reads photos and saves results to Drive
    equipmentList.js                Merges photos, results and edits into equipment-list rows
    exportList.js                   Excel and CSV export
  pages/                          Sites, site, equipment type, equipment, equipment list
  components/                     NameplatePanel, ScanControl, ExportButton, SettingsDialog, photo grid/upload
test/                             Parser parity tests and equipment-list tests (npm test)
```

Built with React, Vite, Tailwind CSS, shadcn/ui, TanStack Query, ExcelJS and Tesseract.js.

## Changing fields or equipment types

- **Add a field or unit:** edit `fields` in `src/lib/nameplate/nameplate_schemas.json` (label, units, range and hint) and list it under the right types in `schemas`. Bump `"version"` so earlier reads are redone the next time you choose **Read nameplates**.
- **Add an equipment type schema:** add it to `schemas` with `match` keywords and to `schema_match_order`. Custom folder names are matched to a schema by those keywords; anything unmatched uses the General field list.
- **Missing manufacturer:** add `"Name|ALIAS|ALIAS"` to `manufacturers`.

## License and citation

Released under the [MIT License](LICENSE). If you use EnergyScan in your work, please cite it using the metadata in [CITATION.cff](CITATION.cff).
