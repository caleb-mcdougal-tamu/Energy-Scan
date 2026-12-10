// Node loader hooks so the app's Vite-style modules run in plain Node for tests:
//   - "@/x" resolves to src/x, extensionless relative imports get ".js"
//   - JSON imports become ES modules
//   - import.meta.env is replaced with an empty object
//   - "react" is stubbed (only hooks are imported by the modules under test)
import { readFile } from "node:fs/promises";

const SRC = new URL("../src/", import.meta.url);
const REACT_STUB = "data:text/javascript,export const useSyncExternalStore=()=>undefined;export default {};";

export async function resolve(spec, ctx, next) {
  if (spec === "react") return { url: REACT_STUB, shortCircuit: true };
  if (spec.startsWith("@/")) spec = new URL(spec.slice(2), SRC).href;
  const local = spec.startsWith("./") || spec.startsWith("../") || spec.startsWith("file:");
  if (local && !/\.[a-z]+$/i.test(spec)) {
    for (const ext of [".js", "/index.js"]) {
      try {
        return await next(spec + ext, ctx);
      } catch {
        /* try the next form */
      }
    }
  }
  return next(spec, ctx);
}

export async function load(url, ctx, next) {
  if (url.endsWith(".json")) {
    const src = await readFile(new URL(url), "utf8");
    return { format: "module", source: `export default ${src};`, shortCircuit: true };
  }
  if (url.startsWith(SRC.href) && url.endsWith(".js")) {
    const src = (await readFile(new URL(url), "utf8")).replace(/import\.meta\.env/g, "({})");
    return { format: "module", source: src, shortCircuit: true };
  }
  return next(url, ctx);
}
