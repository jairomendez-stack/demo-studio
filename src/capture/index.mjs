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
 * The capture stage (design §5.4, §5.5): record one or more specs in one browser session.
 *
 * - The environment gate is checked first. Login happens once, off camera.
 * - A web page and a terminal page (a real shell) are opened as needed; `use:` switches the recorded page for a
 *   step. Both pages are recorded and the video takes each moment from the page that was active.
 * - Specs share captured values, so a later spec can use an earlier one's (`inputs`).
 * - `cleanup` runs after recording, always (also after a failure), never recorded; a cleanup action that
 *   needs a value nobody captured is skipped and reported.
 * Writes per run dir: capture.mp4, capture.json and text/<step>.txt (the page or terminal text of each step).
 */
import { existsSync, mkdirSync, readFileSync, writeFileSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { checkGate } from "../config.mjs";
import { CliError } from "../cli.mjs";
import { newRecordingContext, recordSize, launchBrowser } from "./browser.mjs";
import { Recorder, framesToVideo } from "./recorder.mjs";
import { runSteps, fill } from "./runner.mjs";
import { webDriver, missingUpload } from "./web.mjs";
import { login } from "./login.mjs";
import { startPty } from "./terminal/server.mjs";
import { terminalDriver } from "./terminal/driver.mjs";

const TERMINAL_ONLY = new Set(["run", "key", "wait_for", "wait_exit", "clear"]);

/** Which drivers a spec needs. */
const needs = (spec) => new Set([spec.type, ...(spec.steps ?? []).map((s) => s.use).filter(Boolean)]);

/**
 * Merge two pages' frames by which page is active: for each segment `{from, to, src}`, the frames of `src` in
 * [from, to), preceded by that page's last earlier frame re-stamped at `from` (so a switch shows the page at once).
 */
export function mergeFrames(sources, segments) {
  const out = [];
  for (const seg of segments) {
    const frames = sources[seg.src] ?? [];
    const before = frames.filter((f) => f.t < seg.from).at(-1);
    if (before) out.push({ ...before, t: seg.from });
    out.push(...frames.filter((f) => f.t >= seg.from && f.t < seg.to));
  }
  return out;
}

/** Fail before any browser starts when an `upload` names a file that is not there. */
function checkUploads(spec, ctx) {
  (spec.steps ?? []).forEach((step, i) => {
    for (const a of step.actions ?? [step.action]) {
      const files = a.upload?.files;
      const missing = Array.isArray(files) ? missingUpload(files, ctx.projectDir) : null;
      if (missing) throw new CliError(`step-${String(i + 1).padStart(2, "0")} (${step.caption}): upload: no such file: ${missing}`);
    }
  });
}

/** Record `[{spec, runDir}]` in order. Returns `{vars}`. Throws the first step failure, after cleanup. */
export async function capture(runs, ctx, { log = (l) => console.log(l), onPty, keepFrames = false } = {}) {
  const { config } = ctx;
  checkGate(config);
  for (const { spec } of runs) checkUploads(spec, ctx);
  const all = new Set(runs.flatMap((r) => [...needs(r.spec)]));
  const loginCfg = config.web.login ?? { method: "none" };
  const browser = await launchBrowser(ctx);
  const vars = {};
  const done = []; let pty, failure;
  const pages = {}, drivers = {};
  const openTerminal = async () => {
    if (drivers.terminal) return drivers.terminal;
    pty = await startPty(ctx);
    onPty?.(pty);
    drivers.web?.exempt(new URL(pty.url).origin);
    pages.terminal = await context.newPage();
    drivers.terminal = await terminalDriver(pages.terminal, pty);
    return drivers.terminal;
  };
  // Ctrl+C or a kill: run cleanup, kill the shell's session and close the browser before exiting (final review I3;
  // design §5.4, §5.5). Without this, Node exits at once and no finally block runs.
  let stopping = false;
  const onSignal = async () => {
    if (stopping) return; stopping = true;
    log("interrupted: cleaning up");
    const t = setTimeout(() => process.exit(130), 60000); t.unref();
    for (const r of done) await cleanup(r, { ctx, drivers, vars, openTerminal, log, interrupted: true }).catch(() => {});
    await pty?.close().catch(() => {});
    await browser.close().catch(() => {});
    process.exit(130);
  };
  process.on("SIGINT", onSignal); process.on("SIGTERM", onSignal);
  let context;
  try {
    context = await newRecordingContext(browser, config, loginCfg.method === "storage_state" ? { storageState: resolve(config._dir, loginCfg.storage_state) } : {});
    if (all.has("web")) {
      pages.web = await context.newPage();
      await login(pages.web, ctx, runs[0].runDir, { log });
      drivers.web = await webDriver(pages.web, ctx);
    }
    if (all.has("terminal")) await openTerminal();
    for (const run of runs) {
      done.push(run);
      await captureOne(run, { ctx, pages, drivers, vars, log, keepFrames });
    }
  } catch (e) { failure = e; }
  finally {
    if (!stopping) {
      for (const run of done) await cleanup(run, { ctx, drivers, vars, openTerminal, log }).catch((e) => log(`cleanup: ${e.message}`));
      await pty?.close();
      await browser.close();
    }
    process.removeListener("SIGINT", onSignal); process.removeListener("SIGTERM", onSignal);
  }
  if (failure) throw failure;
  return { vars };
}

async function captureOne({ spec, runDir }, { ctx, pages, drivers, vars, log, keepFrames }) {
  const timingFile = join(runDir, "timing.json");
  if (!existsSync(timingFile)) throw new CliError(`${spec.id}: no timing.json; run the tts stage first`);
  const timing = JSON.parse(readFileSync(timingFile, "utf8"));
  for (const k of spec.inputs ?? []) if (!(k in vars)) throw new CliError(`${spec.id} needs {${k}}, which no earlier spec captured`);
  for (const f of ["capture.mp4", "capture.json", "text", "capture"]) rmSync(join(runDir, f), { recursive: true, force: true });
  // Frames are many small files: keep them on node-local scratch, only capture.mp4 goes to the run dir (final review I11).
  const framesRoot = join(ctx.dirs.workDir, "frames", `${spec.id}-${process.pid}-${Date.now()}`);
  const size = recordSize(ctx.config);
  const used = [...needs(spec)];
  const recs = {};
  for (const src of used) recs[src] = new Recorder(pages[src], { size });
  const starts = [];
  for (const src of used) starts.push(await recs[src].start(join(framesRoot, src)));
  const t0 = Math.min(...starts);
  const switches = [];
  let steps, error;
  try {
    steps = await runSteps({ spec, timing, drivers, vars, t0, log: (l) => log(`${spec.id} ${l}`),
      onStep: (src) => { if (switches.at(-1)?.src !== src) switches.push({ t: Date.now() / 1000, src }); } });
  } catch (e) { error = e; }
  const shots = {};
  for (const src of used) shots[src] = await recs[src].stop();
  const tEnd = Math.max(...Object.values(shots).map((s) => s.tEnd));
  const segs = switches.map((s, i) => ({ from: i === 0 ? t0 : s.t, to: switches[i + 1]?.t ?? tEnd, src: s.src }));
  const frames = used.length === 1 ? shots[used[0]].frames : mergeFrames(Object.fromEntries(used.map((u) => [u, shots[u].frames])), segs);
  const record = {
    spec: spec._path ?? spec.id, environment: ctx.config.environment.name, reproducible: spec.reproducible ?? true,
    size, steps: (steps ?? []).map(({ text, ...s }) => s), vars: { ...vars },
    terminal: used.includes("terminal") ? { shell: ctx.config.terminal.shell, cwd: resolve(ctx.config._dir, ctx.config.terminal.cwd) } : undefined,
    failed: error ? error.message : undefined,
  };
  // A cleanup that already ran (Ctrl+C) wrote its report here first: keep it (review M13).
  const prev = existsSync(join(runDir, "capture.json")) ? JSON.parse(readFileSync(join(runDir, "capture.json"), "utf8")) : {};
  writeFileSync(join(runDir, "capture.json"), JSON.stringify({ ...record, ...(prev.cleanup ? { cleanup: prev.cleanup } : {}), ...(prev.interrupted ? { interrupted: true } : {}) }, null, 2) + "\n");
  if (error) throw error;
  mkdirSync(join(runDir, "text"), { recursive: true });
  for (const s of steps) writeFileSync(join(runDir, "text", `${s.key}.txt`), s.text);
  await framesToVideo({ frames, t0, tEnd }, join(runDir, "capture.mp4"), { size });
  if (keepFrames) writeFileSync(join(runDir, "capture.json"), JSON.stringify({ ...JSON.parse(readFileSync(join(runDir, "capture.json"), "utf8")), frames_dir: framesRoot }, null, 2) + "\n");
  else rmSync(framesRoot, { recursive: true, force: true });
  log(`${spec.id}: captured ${frames.length} frames, ${(tEnd - t0).toFixed(1)} s`);
}

async function cleanup({ spec, runDir }, { ctx, drivers, vars, openTerminal, log, interrupted = false }) {
  const report = [];
  // A step may have left a command running (a wait that timed out): stop it, or cleanup would be typed into it.
  if ((spec.cleanup ?? []).length && drivers.terminal) await drivers.terminal.interrupt().catch(() => {});
  for (const action of spec.cleanup ?? []) {
    const [name] = Object.keys(action);
    let filled;
    try { filled = JSON.parse(JSON.stringify(action), (k, v) => typeof v === "string" ? fill(v, vars) : v); }
    catch (e) { report.push({ action: name, status: "skipped", reason: e.message }); continue; }
    try {
      const driver = TERMINAL_ONLY.has(name) || spec.type === "terminal" || !drivers.web ? await openTerminal() : drivers.web;
      await driver.act(filled);
      if (name === "run") await driver.act({ wait_exit: { code: 0, timeout_s: 120 } }); // let it finish before the shell is closed
      report.push({ action: name, status: "done" });
    } catch (e) { report.push({ action: name, status: "failed", reason: e.message }); }
  }
  if (!report.length && !interrupted) return;
  log(`${spec.id}: cleanup ${report.map((r) => r.status).join(", ")}`);
  const f = join(runDir, "capture.json");
  const rec = existsSync(f) ? JSON.parse(readFileSync(f, "utf8")) : {};
  writeFileSync(f, JSON.stringify({ ...rec, cleanup: report, ...(interrupted ? { interrupted: true } : {}) }, null, 2) + "\n");
}
