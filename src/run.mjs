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
 * `demo-studio run <spec>` (design §5.2): the pipeline tts → capture → edit → (slides) → compose → render → qa.
 * Each stage first removes its own outputs (so a rerun never mixes in stale files) and reads only the files
 * earlier stages wrote. Heavy stages go to the executor (local or Slurm). The environment gate is checked
 * before capture. Outputs land in `<project>/.demo-studio/out/<id>/`: video.mp4, slides.pdf, qa-report.md,
 * meta.json, frames/.
 */
import { copyFileSync, createReadStream, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join, resolve } from "node:path";
import { makeContext } from "./context.mjs";
import { loadSpec, checkSpec, findProject, specRelative } from "./spec/load.mjs";
import { ttsRequest, runTts } from "./tts/index.mjs";
import { capture } from "./capture/index.mjs";
import { edit } from "./edit.mjs";
import { loadDeck, renderSlides } from "./slides/index.mjs";
import { buildFilm } from "./compose/index.mjs";
import { render } from "./render.mjs";
import { qa } from "./qa.mjs";
import { runHeavy } from "./exec/index.mjs";
import { checkGate } from "./config.mjs";
import { run, toolPath } from "./sys.mjs";
import { CliError } from "./cli.mjs";

export function stagesFor(spec) {
  return spec.type === "presentation" ? ["tts", "capture", "edit", "slides", "compose", "render", "qa"] : ["tts", "capture", "edit", "compose", "render", "qa"];
}

/** Run `stages` in order (all, one with `stage`, or the rest with `from`), each after clearing its outputs. */
export async function runStages(spec, runDir, stages, { stage, from, log = () => {} } = {}) {
  const order = stagesFor(spec);
  for (const s of [stage, from].filter(Boolean)) if (!order.includes(s)) throw new CliError(`unknown stage ${s} (${order.join(", ")})`, 2);
  const list = stage ? [stage] : from ? order.slice(order.indexOf(from)) : order;
  const times = {};
  for (const name of list) {
    for (const o of stages[name].outputs) rmSync(join(runDir, o), { recursive: true, force: true });
    const t = Date.now();
    log(`== ${name}`);
    await stages[name].run();
    times[name] = +((Date.now() - t) / 1000).toFixed(1);
  }
  return times;
}

/** The recorded parts of a spec: itself (web/terminal) or its demos (presentation), with their run dirs. */
function recordedRuns(spec, runDir, config) {
  if (spec.type !== "presentation") return [{ spec, runDir, label: spec.id }];
  return spec.sections.filter((s) => s.demo).map((s) => {
    const demo = loadSpec(specRelative(spec, s.demo.spec), config);
    return { spec: { ...demo, inputs: [...(demo.inputs ?? []), ...Object.keys(s.demo.inputs ?? {})] }, runDir: join(runDir, `demo-${demo.id}`), label: demo.id };
  });
}

/** A frame of each demo's edited recording, for its slide's video box. */
async function demoStill(dir) {
  const d = Number((await run(toolPath("ffprobe"), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", join(dir, "edited.mp4")])).stdout);
  await run(toolPath("ffmpeg"), ["-hide_banner", "-loglevel", "error", "-y", "-ss", (d * 0.6).toFixed(2), "-i", join(dir, "edited.mp4"), "-frames:v", "1", "-q:v", "2", join(dir, "still.jpg")]);
}

const sha256 = (f) => new Promise((ok, no) => { const h = createHash("sha256"); createReadStream(f).on("data", (d) => h.update(d)).on("end", () => ok(h.digest("hex"))).on("error", no); });

export async function runPipeline(specPath, { stage, from, local, runDir: runDirOpt, project, log = console.log } = {}) {
  const proj = resolve(project ?? findProject(specPath));
  const ctx = makeContext(proj);
  const spec = loadSpec(specPath, ctx.config);
  const errors = checkSpec(spec);
  if (errors.length) throw new CliError(`${specPath}:\n  ${errors.join("\n  ")}`, 2);
  const runDir = resolve(runDirOpt ?? join(ctx.dirs.runsDir, spec.id));
  const outDir = join(proj, ".demo-studio", "out", spec.id);
  mkdirSync(runDir, { recursive: true }); mkdirSync(outDir, { recursive: true });
  const runs = recordedRuns(spec, runDir, ctx.config);
  const narrated = spec.type === "presentation" ? [{ spec, runDir }, ...runs] : runs;
  const heavy = (name, dir, fn) => runHeavy(name, { runDir: dir, ctx, local, log }, fn);
  const each = (fn) => async () => { for (const r of runs) await fn(r); };
  const stages = {
    tts: { outputs: ["tts", "timing.json", "tts-request.json"], run: async () => {
      for (const n of narrated) {
        mkdirSync(n.runDir, { recursive: true });
        const req = ttsRequest(n.spec);
        writeFileSync(join(n.runDir, "tts-request.json"), JSON.stringify(req, null, 2) + "\n");
        await heavy("tts", n.runDir, () => runTts(req, n.runDir, ctx));
      }
    } },
    capture: { outputs: [], run: async () => { checkGate(ctx.config); await capture(runs.map(({ spec: s, runDir: d }) => ({ spec: s, runDir: d })), ctx, { log }); } },
    edit: { outputs: [], run: each(async (r) => { await edit(r.spec, r.runDir, ctx); if (spec.type === "presentation") await demoStill(r.runDir); }) },
    slides: { outputs: ["slides", "slides.pdf"], run: async () => {
      const stills = Object.fromEntries(spec.sections.filter((s) => s.demo).map((s) => [s.slide, join(runs.find((r) => r.spec._path === specRelative(spec, s.demo.spec)).runDir, "still.jpg")]));
      await renderSlides(loadDeck(spec, ctx.config, { stills }), runDir, ctx);
    } },
    compose: { outputs: ["film"], run: async () => { buildFilm(spec, runDir, ctx); } },
    render: { outputs: ["video.mp4"], run: async () => heavy("render", runDir, () => render(runDir, ctx, { log })) },
    qa: { outputs: [], run: async () => {
      for (const f of ["video.mp4", "slides.pdf"]) if (existsSync(join(runDir, f))) copyFileSync(join(runDir, f), join(outDir, f));
      const r = await qa(spec, runDir, outDir, ctx, { runs: runs.map((x) => ({ label: x.label, dir: x.runDir })) });
      log(readFileSync(join(outDir, "qa-report.md"), "utf8").split("\n## Warnings")[0]);
      if (!r.pass) throw new CliError(`QA failed: see ${join(outDir, "qa-report.md")}`);
    } },
  };
  const times = await runStages(spec, runDir, stages, { stage, from, log });
  if (!stage || stage === "qa") {
    const model = join(ctx.dirs.installDir, "models", "kokoro", "kokoro-v1.0.onnx");
    const meta = {
      spec: spec._path, spec_sha256: await sha256(spec._path), created: new Date().toISOString(), environment: ctx.config.environment.name,
      reproducible: runs.every((r) => r.spec.reproducible !== false),
      versions: { demo_studio: JSON.parse(readFileSync(new URL("../package.json", import.meta.url))).version, hyperframes: "0.10.22",
        ffmpeg: (await run(toolPath("ffmpeg"), ["-version"])).stdout.split("\n")[0], kokoro_model_sha256: existsSync(model) ? await sha256(model) : null },
      stage_seconds: times, run_dir: runDir,
    };
    writeFileSync(join(outDir, "meta.json"), JSON.stringify(meta, null, 2) + "\n");
    log(`outputs: ${outDir}`);
  }
}

export function register(program) {
  program.command("run").argument("<spec>", "spec file").description("render a spec: narration, recording, edit, slides, composition, video, QA")
    .option("--stage <stage>", "run only this stage").option("--from <stage>", "run from this stage on")
    .option("--local", "run heavy stages here, not on Slurm").option("--run-dir <dir>", "where intermediate files go")
    .option("--project <dir>", "the project (default: the folder holding .demo-studio above the spec)")
    .action(async (specPath, o) => runPipeline(specPath, { stage: o.stage, from: o.from, local: o.local, runDir: o.runDir, project: o.project }));
}

