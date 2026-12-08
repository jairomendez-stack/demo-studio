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
 * The system layer (design §3): where Demo Studio keeps files, the environment its child processes get,
 * CPU pinning for heavy work, and spawning that never leaks a secret.
 *
 * Defaults: on the Niobium cluster (detected by /share/basingse) the install and the runs live on /share so
 * every node sees them (§5.9), scratch on node-local /opt/$USER; elsewhere the XDG directories. Nothing
 * defaults to /tmp or under $HOME on the cluster.
 */
import { existsSync } from "node:fs";
import { spawn } from "node:child_process";
import { join } from "node:path";
import { CliError } from "./cli.mjs";

/**
 * Resolve the directories for this user.
 * @param {object} config  the loaded config (install_dir, runs_dir, work_dir may override)
 * @param {{env?: object, exists?: (p: string) => boolean}} probe  injectable for tests
 * @returns {{installDir: string, runsDir: string, workDir: string, tmpDir: string, cluster: boolean}}
 */
export function resolveDirs(config = {}, { env = process.env, exists = existsSync } = {}) {
  const user = env.USER;
  const cluster = exists("/share/basingse");
  const share = `/share/basingse/scratch/${user}/demo-studio`;
  const optDir = `/opt/${user}`;
  // XDG fallbacks are computed only when used: a job's environment may have no HOME.
  const xdgData = () => env.XDG_DATA_HOME ?? join(env.HOME, ".local", "share");
  const xdgCache = () => env.XDG_CACHE_HOME ?? join(env.HOME, ".cache");
  const installDir = config.install_dir ?? (cluster ? `${share}/install` : join(xdgData(), "demo-studio"));
  const runsDir = config.runs_dir ?? (cluster ? `${share}/runs` : join(xdgCache(), "demo-studio", "runs"));
  // A Slurm job sets DEMO_STUDIO_WORK_DIR to its own /opt/$USER/demo-studio_<jobid> (exec/slurm.mjs), which the
  // Epilog wipes; caches that should outlive one job (the voice model) live in the persistent cacheDir.
  const persistent = exists(optDir) ? join(optDir, "demo-studio") : null;
  if (cluster && !persistent && !config.work_dir && !env.DEMO_STUDIO_WORK_DIR)
    throw new CliError(`${optDir} does not exist on this host; create it (node-local scratch) or set work_dir: nothing heavy goes under $HOME on the cluster`);
  const workDir = config.work_dir ?? env.DEMO_STUDIO_WORK_DIR ?? persistent ?? join(xdgCache(), "demo-studio");
  return { installDir, runsDir, workDir, cacheDir: config.work_dir ?? persistent ?? workDir, tmpDir: join(workDir, "tmp"), cluster };
}

/**
 * The environment for every child process: caches and temp under the work dir, HyperFrames isolated from
 * $HOME with telemetry, update checks and skill installation off (spike NOTES, stage 1).
 */
export function childEnv(dirs, base = process.env, extra = {}) {
  // Node-local and private: HyperFrames refuses a cache under a group-writable parent, and the cluster's
  // /share/basingse/scratch/$USER is one. The Kokoro model is seeded from the shared install (tts/kokoro.mjs).
  const hf = join(dirs.cacheDir ?? dirs.workDir, "hyperframes");
  return {
    ...base,
    TMPDIR: dirs.tmpDir,
    npm_config_cache: join(dirs.workDir, "cache", "npm"),
    PIP_CACHE_DIR: join(dirs.workDir, "cache", "pip"),
    HF_HOME: join(dirs.workDir, "cache", "hf"),
    XDG_CACHE_HOME: join(dirs.workDir, "cache"),
    HYPERFRAMES_CACHE_DIR: hf,
    HYPERFRAMES_CONFIG_DIR: join(dirs.workDir, "hyperframes-config"),
    HYPERFRAMES_PYTHON: join(dirs.installDir, "venv", "bin", "python"),
    // The browser HyperFrames renders with, installed once by setup: without it every render (every Slurm job on a
    // fresh node) downloads chrome-headless-shell (final review C1).
    HYPERFRAMES_BROWSER_PATH: join(dirs.installDir, "browser", "chrome-headless-shell"),
    HYPERFRAMES_NO_TELEMETRY: "1",
    HYPERFRAMES_NO_UPDATE_CHECK: "1",
    HYPERFRAMES_SKIP_SKILLS: "1",
    DO_NOT_TRACK: "1",
    ORT_DISABLE_TELEMETRY: "1",
    PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD: "1",
    PATH: `${join(dirs.installDir, "bin")}:${base.PATH ?? ""}`,
    ...extra,
  };
}

/**
 * Wrap a command in `taskset -c 0-<cores-1>` and `nice -n <nice>`; `cores: "all"` keeps only nice. Inside a
 * Slurm job only nice: Slurm already confines the job, and its CPUs need not include 0..N (final review I10).
 */
export function pinned(cmd, args, { cores = 16, nice = 19 } = {}, env = process.env) {
  const niced = ["-n", String(nice), cmd, ...args];
  return cores === "all" || env.SLURM_JOB_ID ? ["nice", niced] : ["taskset", ["-c", `0-${cores - 1}`, "nice", ...niced]];
}

/**
 * Run a command (no shell, so arguments with spaces or quotes pass unchanged) and collect its output.
 * With `secret`, a failure becomes a generic CliError: the output may hold a token or login URL.
 */
export function run(cmd, args, { env, cwd, secret = false, timeoutMs, input } = {}) {
  return new Promise((resolve, reject) => {
    // stdin is a pipe only when there is input: a child that exits without reading it would raise EPIPE.
    // With a timeout the child leads its own process group, and the whole group is killed when time is up: killing
    // only the child would leave grandchildren holding the output pipe open (review M3).
    const child = spawn(cmd, args, { env, cwd, stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"], detached: !!timeoutMs });
    let timedOut = false;
    const timer = timeoutMs && setTimeout(() => { timedOut = true; try { process.kill(-child.pid, "SIGKILL"); } catch { /* gone */ } }, timeoutMs);
    let stdout = "", stderr = "";
    child.stdout.on("data", (d) => { stdout += d; });
    child.stderr.on("data", (d) => { stderr += d; });
    child.on("error", (e) => reject(secret ? new CliError(`${cmd} failed (output withheld)`) : e));
    child.on("close", (code) => {
      if (timer) clearTimeout(timer);
      if (timedOut) return reject(new CliError(`${cmd} did not finish within ${timeoutMs / 1000} s${secret ? " (output withheld)" : ""}`));
      if (code === 0) return resolve({ code, stdout, stderr });
      if (secret) return reject(new CliError(`${cmd} failed with exit ${code} (output withheld)`));
      const err = new CliError(`${cmd} ${args.join(" ")} failed with exit ${code}: ${(stderr.trim() || stdout.trim()).slice(-500)}`);
      err.result = { code, stdout, stderr };
      reject(err);
    });
    if (input !== undefined) { child.stdin.on("error", () => {}); child.stdin.end(input); }
  });
}

const ROOT = new URL("../", import.meta.url).pathname;
/** Path of a bundled tool: ffmpeg and ffprobe (static, pinned) and hyperframes (pinned in package.json). */
export function toolPath(name) {
  if (name === "ffmpeg") return join(ROOT, "node_modules", "ffmpeg-static", "ffmpeg");
  if (name === "ffprobe") return join(ROOT, "node_modules", "ffprobe-static", "bin", "linux", "x64", "ffprobe");
  if (name === "hyperframes") return join(ROOT, "node_modules", ".bin", "hyperframes");
  throw new Error(`unknown tool ${name}`);
}

/** Duration of a media file in seconds (ffprobe, the design's QA tool). */
export async function probeDuration(file) {
  const r = await run(toolPath("ffprobe"), ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
  return Number(r.stdout.trim());
}
