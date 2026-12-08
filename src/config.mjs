// Copyright (C) 2026, All rights reserved by Niobium Microsystems Inc.
//
// The contents of this file and all related materials provided herein (the "Product")
// may not be used except pursuant to a separate written agreement signed by a duly
// authorized officer of Niobium Microsystems, Inc. (a "License Agreement").
//
// Without limiting the foregoing, you may not, at any time or for any reason,
// directly or indirectly, in whole or in part: (i) copy, modify, or create
// derivative works of the Product; (ii) rent, lease, lend, sell, sublicense,
// assign, distribute, publish, transfer, or otherwise make available the Product;
// (iii) reverse engineer, disassemble, decompile, decode, or adapt the Product;
// or (iv) remove any proprietary notices from the Product.

/**
 * Per-project config (`.demo-studio/config.yaml`, design §5.3): defaults, validation and the environment
 * gate (design 2026-12-07 §7): only testing or staging environments, unless the person granted permission,
 * and web navigation only inside `web.allowed_urls`.
 */
import { readFileSync, existsSync, mkdirSync, writeFileSync, copyFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { Ajv } from "ajv";
import { CliError } from "./cli.mjs";

const SCHEMA = JSON.parse(readFileSync(new URL("./schemas/config.schema.json", import.meta.url), "utf8"));
const TEMPLATES = new URL("../templates/", import.meta.url).pathname;

/** Defaults for every key (design §5.3, voice from the spike: Jairo's pick, sample 5). */
export const DEFAULTS = {
  version: 1, install_dir: null, runs_dir: null, work_dir: null, executor: "auto",
  slurm: { partition: "batch", cpus: 16, mem: "32G", time: { tts: "00:30:00", render: "02:00:00", slides: "00:30:00" }, extra: [] },
  cpu: { cores: 16, nice: 19 },
  environment: { name: "test", kind: "testing", user_permission_granted: false },
  web: { base_url: null, allowed_urls: [], viewport: { width: 1280, height: 720, scale: 1.5 }, login: { method: "none" } },
  terminal: { shell: ["bash", "--noprofile", "--norc"], cwd: ".", env: {}, secret_env: [], size: { cols: 110, rows: 30 }, font: { family: "DejaVu Sans Mono", size: 18 } },
  brand: { colors: { ink: "#14213D", paper: "#F6F5F1", accent: "#E07A2E", accent_2: "#2A78D6" }, fonts: { heading: "Space Grotesk", body: "Inter" }, logo: null },
  narration: { engine: "kokoro", voice: "af_bella", speed: 0.95, master: "default", slide_pad_s: 1.0, beat_gap_s: 0.2 },
  overlays: { badge: null, highlight_clicks: true },
  sensitive_patterns: [],
};

const isObj = (v) => v && typeof v === "object" && !Array.isArray(v);
/** Deep-merge `over` onto `base`; arrays and scalars replace. */
export function merge(base, over) {
  if (!isObj(base) || !isObj(over)) return over === undefined ? base : over;
  const out = { ...base };
  for (const [k, v] of Object.entries(over)) out[k] = merge(base[k], v);
  return out;
}

const validate = new Ajv({ allErrors: true }).compile(SCHEMA);

/** Load, validate and complete the project's config. `projectDir` is kept on the result as `_dir`. */
export function loadConfig(projectDir) {
  const dir = resolve(projectDir);
  const file = join(dir, ".demo-studio", "config.yaml");
  if (!existsSync(file)) throw new CliError(`no ${file}; run "demo-studio init" in the project first`);
  const raw = parse(readFileSync(file, "utf8")) ?? {};
  if (!validate(raw)) {
    const lines = validate.errors.map((e) => `${e.instancePath || "/"} ${e.message}${e.params?.additionalProperty ? ` (${e.params.additionalProperty})` : ""}`);
    throw new CliError(`invalid ${file}:\n  ${lines.join("\n  ")}`);
  }
  return { ...merge(DEFAULTS, raw), _dir: dir };
}

/** `**` matches anything, `*` anything but `/`; everything else literally. */
function globToRegExp(glob) {
  const esc = glob.replace(/[.+?^${}()|[\]\\]/g, "\\$&").replace(/\*\*/g, "\u0000").replace(/\*/g, "[^/]*").replace(/\u0000/g, ".*");
  return new RegExp(`^${esc}$`);
}

/** Whether a URL is inside `web.allowed_urls` (no list means only `web.base_url` and below). */
export function urlAllowed(config, url) {
  const globs = config.web.allowed_urls.length ? config.web.allowed_urls : config.web.base_url ? [`${config.web.base_url.replace(/\/$/, "")}/**`, config.web.base_url] : [];
  return globs.some((g) => globToRegExp(g).test(url));
}

/** Refuse (exit 3) an environment the config has not cleared, or a URL outside it. */
export function checkGate(config, { url } = {}) {
  const env = config.environment;
  if (env.kind === "other" && !env.user_permission_granted)
    throw new CliError(`environment "${env.name}" is kind "other": set environment.user_permission_granted: true only with the owner's permission`, 3);
  if (url && !urlAllowed(config, url)) throw new CliError(`${url} is outside web.allowed_urls`, 3);
}

/** `demo-studio init [dir]`: write a commented config and example specs; never overwrite. */
export function init(projectDir = ".") {
  const base = join(resolve(projectDir), ".demo-studio");
  const target = join(base, "config.yaml");
  if (existsSync(target)) throw new CliError(`${target} exists; not overwriting`);
  mkdirSync(join(base, "specs"), { recursive: true });
  copyFileSync(join(TEMPLATES, "config.yaml"), target);
  for (const k of ["web", "terminal"]) {
    const f = join(base, "specs", `example-${k}.yaml`);
    if (!existsSync(f)) copyFileSync(join(TEMPLATES, `spec-${k}.yaml`), f);
  }
  writeFileSync(join(base, ".gitignore"), "out/\n");
  console.log(`wrote ${target} and example specs; edit them, then: demo-studio doctor`);
}

export function register(program) {
  program.command("init").argument("[dir]", "project directory", ".").description("write .demo-studio/config.yaml and example specs").action((dir) => init(dir));
}
