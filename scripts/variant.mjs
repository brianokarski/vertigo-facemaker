// Which build we're making. Default = your personal face (repo root). VARIANT=public (etc.) = a variant from
// watchface.config.json > variants, built into its own folder (variants/<name>/) with its own app id, Figma frame,
// manifest and jungle. Every generated path is `${out}/<same relative path as the root build>`.
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

export const root = join(dirname(fileURLToPath(import.meta.url)), "..");

export function loadConfig() {
  const base = JSON.parse(readFileSync(join(root, "watchface.config.json"), "utf8"));
  const name = process.env.VARIANT || "";
  let cfg;
  if (!name) {
    cfg = { ...base, variant: "", out: "." };
  } else {
    const v = base.variants?.[name];
    if (!v) throw new Error(`Unknown VARIANT "${name}". Variants in watchface.config.json: ${Object.keys(base.variants ?? {}).join(", ") || "none"}`);
    cfg = {
      ...base,
      ...v,
      figma: { ...base.figma, ...(v.figma ?? {}) },
      fonts: { ...base.fonts, ...(v.fonts ?? {}) },
      variant: name,
      out: v.out ?? `variants/${name}`,
    };
  }
  delete cfg.variants;
  if (process.env.FIGMA_FILE) cfg.figma.file = process.env.FIGMA_FILE;
  // one-off override, e.g. to test another frame: FIGMA_FACE="My test / fr965" npm run sync
  if (process.env.FIGMA_FACE) cfg.figma.face = cfg.figma.aod = process.env.FIGMA_FACE;
  return cfg;
}

/** Absolute path of a generated file for this build. */
export const outPath = (cfg, rel) => join(root, cfg.out, rel);
