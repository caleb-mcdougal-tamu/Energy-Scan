// Minimal Node loader so the app's Vite-style imports (no extension, JSON) run in plain Node.
import { register } from "node:module";
register("./hooks.mjs", import.meta.url);
