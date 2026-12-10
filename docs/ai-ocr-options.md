# OCR and AI options

> **Decision (2026-12-10):** option **B**, bring your own key, with no vendor chosen. The scaffold has Demo, OCR and a stubbed `ai` provider (`src/lib/extract/providers/byok.js`). Options A, C and D can be added later as extra providers using the same contract.

Nameplate reading needs a vision model: the Base44 tests showed Tesseract gets about 12–18% of values right on real plates, while AI vision got nearly all of them. The app sends every engine the same field list and expects the same JSON back (`src/lib/extract/prompt.js`), so you can change engines without touching the UI.

## Where the AI call runs

| # | Option | How it works | Pros | Cons |
|---|---|---|---|---|
| **A** | **Server proxy** (Vercel function `api/extract.js`) | Browser sends the photo to `/api/extract`. The function holds the API key as an environment variable and calls the vendor. | The key is never in the browser. One bill, set by you. Can add rate limits or a password. Works with any vendor. | Anyone who finds the URL can spend your credits, so it needs a gate (sign-in, shared passcode or allow-list). Vercel Hobby limits: about 4.5 MB request body and a per-request time limit, so photos must be resized first (already done in EnergyLens). |
| **B** | **Bring your own key** (browser) | User pastes their own API key in Settings. It is stored in that browser and the call goes straight to the vendor. | No server and no cost to you. Fits a public GitHub template. | Each user needs a key. The key sits in browser storage, so it is fine for personal or internal use but not for a public site. Not every vendor allows browser calls. |
| **C** | **Your own endpoint** | `VITE_EXTRACT_ENDPOINT` points at any URL that implements the same contract (a Cloudflare Worker, Azure Function, or a university or company gateway). | Fits an IT-approved AI gateway, such as a TAMU or Azure OpenAI tenant. | Someone has to host it. |
| **D** | **Local model** | Endpoint points at Ollama or LM Studio running a vision model on a PC on the LAN. | Free, and photos never leave the site, which helps with plant confidentiality. | Lower accuracy than the large hosted models. Needs a GPU box. Only works on that network. |
| **E** | **OCR only** (Tesseract.js, already ported) | Runs on the device with the existing rule-based parser. | Free and offline. | Poor on stamped, embossed, painted or angled plates. Best kept as a fallback. |

The scaffold includes B (stubbed until a vendor is wired in), E, and a **Demo** provider that returns labelled sample data, so the app runs from a fresh clone.

## Which vision model (for A, B, C)

All of these accept an image plus a JSON schema and return structured output, which is what `prompt.js` produces.

| Vendor | Notes |
|---|---|
| **Anthropic Claude** (Claude Opus 5.5 / Sonnet 5.5 / Haiku 5.5) | Strong at dense label text and following "copy exactly, never guess" instructions. Has structured JSON output. Allows direct browser calls for option B (opt-in header). Haiku 5.5 is the low-cost choice for large batches; Sonnet or Opus suit hard plates. |
| **OpenAI** (GPT vision models) | Also has structured outputs. Browser calls are possible but discouraged. |
| **Google Gemini** | Cheap at volume, with a free tier. Has a JSON schema mode. |
| **Azure OpenAI / Bedrock / Vertex** | The same models behind an enterprise tenant. Use these if the university or a client requires data to stay in its cloud. |
| **Dedicated OCR APIs** (Azure Document Intelligence, Google Cloud Vision, AWS Textract) | Return raw text and word boxes only. They would feed the existing rule parser (`parseLines`) instead of the AI prompt: better text than Tesseract, but still rule-based field mapping. A middle ground if LLM use is not allowed. |

Cost scales with image size. Resizing photos to about 1,600 px on the long side before sending keeps each read small, and results are cached per photo so re-exports are free.

## Wiring a vendor in

See "Connecting an AI vendor" in the README. In short, implement `callVisionModel()` in `src/lib/extract/providers/byok.js` and set `VITE_EXTRACT_PROVIDER=ai`.
