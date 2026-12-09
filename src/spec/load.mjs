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
 * Specs (design §5.4): load and validate a web, terminal or presentation spec, check what a schema cannot
 * (actions per driver, variables used before they exist, cues, demo files, beats against approved
 * narration), and list the narration segments in play order.
 */
import { readFileSync, existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { parse } from "yaml";
import { Ajv } from "ajv";
import { CliError } from "../cli.mjs";
import { merge, loadConfig } from "../config.mjs";

const SCHEMA = JSON.parse(readFileSync(new URL("./spec.schema.json", import.meta.url), "utf8"));
const validate = new Ajv({ allErrors: true }).compile(SCHEMA);

/** Actions each driver understands (design §5.4). */
export const ACTIONS = {
  web: ["goto", "click", "type", "scroll_to", "hover", "upload", "save", "key", "wait"],
  terminal: ["run", "type", "key", "wait_for", "wait_exit", "clear", "wait"],
};
/** Presentation cues and entrance effects (design §5.4, proven in the spike's v2). */
export const CUES = ["in", "count", "focus", "unfocus", "dim", "undim", "pulse", "flow", "zoom", "zoomimg"];
export const FX = ["rise", "fade", "pop", "grow", "draw", "ghost"];

/** Read a spec, validate its shape, and fill narration/overlay defaults from the project config. */
export function loadSpec(path, config) {
  const file = resolve(path);
  if (!existsSync(file)) throw new CliError(`no spec ${file}`);
  const raw = parse(readFileSync(file, "utf8")) ?? {};
  if (!validate(raw)) {
    const lines = validate.errors.filter((e) => e.keyword !== "if").map((e) => `${e.instancePath || "/"} ${e.message}${e.params?.additionalProperty ? ` (${e.params.additionalProperty})` : ""}`);
    throw new CliError(`invalid spec ${file}:\n  ${[...new Set(lines)].join("\n  ")}`);
  }
  return {
    ...raw,
    narration: merge(config.narration, raw.narration ?? {}),
    overlays: merge(config.overlays, raw.overlays ?? {}),
    _path: file,
  };
}

/** The project a spec belongs to: the nearest parent folder holding `.demo-studio/config.yaml`. */
export function findProject(specPath) {
  for (let d = dirname(resolve(specPath)); ; d = dirname(d)) {
    if (existsSync(join(d, ".demo-studio", "config.yaml"))) return d;
    if (d === dirname(d)) throw new CliError(`no .demo-studio/config.yaml above ${specPath}`);
  }
}

/** Resolve a path written in a spec (relative to that spec's folder). */
export const specRelative = (spec, p) => resolve(dirname(spec._path), p);

const VARS = /\{(\w+)\}/g;
const norm = (s) => s.replace(/\s+/g, " ").trim();

/** Semantic checks a schema cannot express. Returns error strings (empty = valid). */
export function checkSpec(spec, known = new Set(spec.inputs ?? [])) {
  const errors = [];
  const vars = new Set(known);
  const checkVars = (where, value) => {
    for (const m of JSON.stringify(value ?? "").matchAll(VARS)) if (!vars.has(m[1])) errors.push(`${where}: {${m[1]}} is used before any step captures it`);
  };
  const checkAction = (where, driver, a) => {
    const name = Object.keys(a)[0];
    if (!ACTIONS[driver]?.includes(name)) errors.push(`${where}: "${name}" is not a ${driver} action (${ACTIONS[driver].join(", ")})`);
    checkVars(where, a);
  };
  (spec.steps ?? []).forEach((step, i) => {
    const driver = step.use ?? spec.type;
    for (const a of step.actions ?? [step.action]) checkAction(`steps[${i}]`, driver, a);
    for (const k of Object.keys(step.capture ?? {})) vars.add(k);
  });
  (spec.cleanup ?? []).forEach((a, i) => {
    const name = Object.keys(a)[0];
    const driver = ACTIONS.terminal.includes(name) && !ACTIONS.web.includes(name) ? "terminal" : spec.type === "presentation" ? "terminal" : spec.type;
    if (![...ACTIONS.web, ...ACTIONS.terminal].includes(name)) errors.push(`cleanup[${i}]: unknown action "${name}"`);
    void driver;
  });
  if (spec.type === "presentation") {
    for (const [i, sec] of spec.sections.entries()) {
      for (const [j, beat] of (sec.beats ?? []).entries()) for (const cue of beat.do ?? []) {
        const name = Object.keys(cue).find((k) => CUES.includes(k));
        if (!name) errors.push(`sections[${i}] (${sec.slide}) beat ${j + 1}: unknown cue ${JSON.stringify(cue)}`);
        if (cue.fx && !FX.includes(cue.fx)) errors.push(`sections[${i}] (${sec.slide}) beat ${j + 1}: unknown fx "${cue.fx}"`);
      }
      if (sec.demo && !existsSync(specRelative(spec, sec.demo.spec))) errors.push(`sections[${i}] (${sec.slide}): demo spec ${sec.demo.spec} not found`);
    }
    if (spec.base) {
      const basePath = specRelative(spec, spec.base);
      if (!existsSync(basePath)) errors.push(`base ${spec.base} not found`);
      else {
        const base = parse(readFileSync(basePath, "utf8"));
        for (const sec of spec.sections) {
          const approved = base.sections?.find((b) => b.slide === sec.slide);
          const said = sec.beats ? sec.beats.map((b) => b.say).join(" ") : sec.narration;
          const want = approved ? approved.narration ?? (approved.beats ?? []).map((b) => b.say).join(" ") : "";
          if (norm(said) !== norm(want)) errors.push(`slide ${sec.slide}: narration does not match the approved base ${spec.base}`);
        }
      }
    }
  }
  return errors;
}

/**
 * Narration segments in play order: `step-NN` then `outro` for web/terminal specs; `slide-<id>-bNN` for
 * presentations, where a section with plain `narration` is a single beat.
 */
export function segments(spec) {
  if (spec.type === "presentation")
    return spec.sections.flatMap((s) => (s.beats ?? [{ say: s.narration }]).map((b, i) =>
      ({ key: `slide-${s.slide}-b${String(i + 1).padStart(2, "0")}`, narration: b.say, caption: s.slide })));
  const out = spec.steps.map((s, i) => ({ key: `step-${String(i + 1).padStart(2, "0")}`, narration: s.narration, caption: s.caption }));
  if (spec.outro) out.push({ key: "outro", narration: spec.outro.narration, caption: spec.outro.caption });
  return out;
}

export function register(program) {
  program.command("validate").argument("<spec>", "spec file").description("check a spec's shape and meaning")
    .action((path) => {
      const spec = loadSpec(path, loadConfig(findProject(path)));
      const errors = checkSpec(spec);
      if (errors.length) throw new CliError(`${path}:\n  ${errors.join("\n  ")}`);
      console.log(`${path}: valid (${segments(spec).length} narration segments)`);
    });
}
