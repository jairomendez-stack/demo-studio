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
 * `demo-studio doctor` (design §5.2): what is missing or wrong, each with its fix. Probes are injectable so
 * the checks can be tested without the real system. `doctor --json` prints the report (used by the Slurm
 * probe job, design §5.9).
 */
import * as fs from "node:fs";
import { accessSync, constants, existsSync } from "node:fs";
import { join } from "node:path";
import { run, toolPath } from "./sys.mjs";
import { CliError } from "./cli.mjs";

const PY_CANDIDATES = ["python3.13", "python3.12", "python3.11", "python3.10", "python3"];

/** The real system, as the checks see it. */
export function realProbe(ctx) {
  const which = async (c) => (await run("sh", ["-c", `command -v ${c}`]).catch(() => null))?.stdout.trim() || null;
  return {
    chrome: async () => (await which("google-chrome")) ?? (await which("chromium")) ?? (await which("chromium-browser")),
    nodeVersion: () => process.version,
    pythons: async () => {
      const out = [];
      for (const c of PY_CANDIDATES) {
        const p = await which(c); if (!p) continue;
        const r = await run(p, ["-c", "import sys;print(sys.version_info[0],sys.version_info[1])"]).catch(() => null);
        if (r) out.push({ path: p, version: r.stdout.trim().split(" ").map(Number) });
      }
      return out;
    },
    venvKokoro: async () => !!(await run(join(ctx.dirs.installDir, "venv", "bin", "python"), ["-c", "import kokoro_onnx, soundfile"]).catch(() => null)),
    model: (dir) => existsSync(join(dir, "kokoro-v1.0.onnx")),
    ffmpegEncoders: async () => (await run(toolPath("ffmpeg"), ["-hide_banner", "-encoders"]).catch(() => ({ stdout: "" }))).stdout,
    nodePty: async () => { try { await import("node-pty"); return true; } catch { return false; } },
    asset: (name) => existsSync(join(ctx.dirs.installDir, "assets", name)),
    browser: () => existsSync(join(ctx.dirs.installDir, "browser", "chrome-headless-shell")),
    writable: (d) => { try { accessSync(d, constants.W_OK); return true; } catch { return false; } },
  };
}

/** The newest Python >= 3.10 (Kokoro's floor), or null. */
export async function findPython(pythons) {
  const ok = (await pythons()).filter((p) => p.version[0] > 3 || (p.version[0] === 3 && p.version[1] >= 10));
  ok.sort((a, b) => b.version[1] - a.version[1]);
  return ok[0]?.path ?? null;
}

/** Run every check. Returns {ok, checks:[{name, ok, detail, fix}]}; ok is false if any check fails. */
export async function doctor(ctx, probe = realProbe(ctx)) {
  const { dirs } = ctx;
  const checks = [];
  const add = (name, ok, detail, fix) => checks.push({ name, ok: !!ok, detail, fix: ok ? undefined : fix });
  const chrome = await probe.chrome();
  add("chrome", chrome, chrome ?? "not found", "install Google Chrome or Chromium on this host (Playwright uses it)");
  const nv = Number(probe.nodeVersion().replace(/^v/, "").split(".")[0]);
  add("node", nv >= 22, probe.nodeVersion(), "Node 22 or newer is required");
  const py = await findPython(probe.pythons);
  add("python", py, py ?? "no Python >= 3.10", "install Python 3.10 or newer (Kokoro TTS needs it), then demo-studio setup");
  add("kokoro venv", await probe.venvKokoro(), join(dirs.installDir, "venv"), "run demo-studio setup");
  const modelDir = join(dirs.installDir, "models", "kokoro");
  add("kokoro model", probe.model(modelDir), modelDir, "run demo-studio setup (downloads the 325 MB model once)");
  const enc = await probe.ffmpegEncoders();
  add("ffmpeg", /libx264/.test(enc) && /\baac\b/.test(enc), "needs libx264 and aac encoders", "npm ci (ffmpeg-static) and approve its install script");
  add("node-pty", await probe.nodePty(), "terminal demos", "npm ci with the node-pty install script approved, or a C++ toolchain to build it");
  add("gsap", probe.asset("gsap.min.js"), "render page animation library", "run demo-studio setup");
  add("render browser", probe.browser(), join(dirs.installDir, "browser"), "run demo-studio setup (installs it once, so renders never download it)");
  add("install dir", probe.writable(dirs.installDir) && (!dirs.cluster || dirs.installDir.startsWith("/share/")),
    dirs.installDir, dirs.cluster ? "on the cluster the install must be on /share so Slurm jobs see it (install_dir)" : "make install_dir writable");
  const noTmp = ![dirs.workDir, dirs.tmpDir, dirs.installDir, dirs.runsDir].some((d) => d.startsWith("/tmp"));
  add("no /tmp", noTmp, dirs.workDir, "set work_dir, install_dir and runs_dir away from /tmp");
  return { ok: checks.every((c) => c.ok), checks };
}

/**
 * `doctor --slurm` (design §5.9): run the checks inside a one-minute job, so they see a compute node (Chrome,
 * Node, Python, the shared install), and return that node's report.
 */
export async function doctorOnSlurm(ctx) {
  const { jobScript, submitAndWait, checkSubmitDir, resolvePartition, userGroups } = await import("./exec/slurm.mjs");
  const { writeJobContext } = await import("./context.mjs");
  const { appCli } = await import("./setup.mjs");
  const { mkdirSync } = fs;
  const runDir = join(ctx.dirs.runsDir, `_probe-${Date.now()}`);
  checkSubmitDir(runDir, ctx.dirs.cluster);
  mkdirSync(runDir, { recursive: true });
  writeJobContext(ctx, runDir);
  const slurm = { ...ctx.config.slurm, partition: resolvePartition(ctx.config.slurm.partition, await userGroups()), cpus: 1, mem: "2G", time: { doctor: "00:05:00" } };
  await submitAndWait(jobScript({ stage: "doctor", runDir, slurm, node: process.execPath, cli: appCli(ctx) }), runDir, { label: "doctor" });
  return readProbe(runDir);
}

/** The probe job's report from its log; its run dir is removed afterwards (review M10). */
export function readProbe(runDir) {
  const { readdirSync, readFileSync, rmSync } = fs;
  const log = readdirSync(join(runDir, "jobs")).find((f) => f.endsWith(".log"));
  const text = log ? readFileSync(join(runDir, "jobs", log), "utf8") : "";
  const json = text.split("\n").find((l) => l.startsWith("{"));
  if (!json) throw new CliError(`the probe job printed no report (kept: ${runDir}):\n${text.slice(-800)}`);
  rmSync(runDir, { recursive: true, force: true });
  return { node: text.match(/on (\S+) in/)?.[1], ...JSON.parse(json) };
}

export function register(program) {
  program.command("doctor").description("check what Demo Studio needs, with fixes")
    .option("--json", "print the report as JSON").option("--slurm", "run the checks on a compute node, as a Slurm job")
    .option("--project <dir>", "project directory", ".")
    .action(async (opts) => {
      const { makeContext } = await import("./context.mjs");
      const ctx = makeContext(opts.project);
      const r = opts.slurm ? await doctorOnSlurm(ctx) : await doctor(ctx);
      if (opts.slurm) console.log(`checks on compute node ${r.node ?? "?"}:`);
      if (opts.json) console.log(JSON.stringify(r));
      else for (const c of r.checks) console.log(`${c.ok ? "ok  " : "FAIL"} ${c.name.padEnd(13)} ${c.detail ?? ""}${c.fix ? `\n     fix: ${c.fix}` : ""}`);
      if (!r.ok) throw new CliError("some checks failed", 1);
    });
}
