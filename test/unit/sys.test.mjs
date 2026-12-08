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

/** The system layer: where files go, the environment children get, CPU pinning, safe spawning (design §3). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { resolveDirs, childEnv, pinned, run } from "../../src/sys.mjs";
import { CliError } from "../../src/cli.mjs";

const env = { USER: "ana", HOME: "/home/users/ana" };
const cluster = (p) => ["/share/basingse", "/opt/ana"].includes(p);
const laptop = () => false;

test("cluster defaults: install and runs on /share, work on /opt", () => {
  const d = resolveDirs({}, { env, exists: cluster });
  assert.equal(d.cluster, true);
  assert.equal(d.installDir, "/share/basingse/scratch/ana/demo-studio/install");
  assert.equal(d.runsDir, "/share/basingse/scratch/ana/demo-studio/runs");
  assert.equal(d.workDir, "/opt/ana/demo-studio");
  assert.equal(d.tmpDir, "/opt/ana/demo-studio/tmp");
});

test("laptop defaults follow XDG, never /tmp", () => {
  const d = resolveDirs({}, { env: { ...env, XDG_DATA_HOME: "/x/data", XDG_CACHE_HOME: "/x/cache" }, exists: laptop });
  assert.equal(d.cluster, false);
  assert.equal(d.installDir, "/x/data/demo-studio");
  assert.equal(d.workDir, "/x/cache/demo-studio");
  for (const v of Object.values(d)) if (typeof v === "string") assert.ok(!v.startsWith("/tmp"), v);
});

test("on the cluster no default dir is under $HOME", () => {
  const d = resolveDirs({}, { env, exists: cluster });
  for (const k of ["installDir", "runsDir", "workDir", "tmpDir"]) assert.ok(!d[k].startsWith(env.HOME), k);
});

test("config overrides win", () => {
  const d = resolveDirs({ install_dir: "/a", runs_dir: "/b", work_dir: "/c" }, { env, exists: cluster });
  assert.deepEqual([d.installDir, d.runsDir, d.workDir, d.tmpDir], ["/a", "/b", "/c", "/c/tmp"]);
});

test("childEnv redirects caches and HyperFrames, telemetry off", () => {
  const d = resolveDirs({}, { env, exists: cluster });
  const e = childEnv(d, { PATH: "/usr/bin" });
  assert.equal(e.TMPDIR, d.tmpDir);
  // node-local, private and persistent: HyperFrames refuses caches under a group-writable parent (/share scratch)
  assert.equal(e.HYPERFRAMES_CACHE_DIR, "/opt/ana/demo-studio/hyperframes");
  assert.equal(e.HYPERFRAMES_NO_TELEMETRY, "1");
  assert.equal(e.HYPERFRAMES_SKIP_SKILLS, "1");
  assert.equal(e.DO_NOT_TRACK, "1");
  assert.ok(e.PATH.startsWith(`${d.installDir}/bin:`));
  for (const k of ["npm_config_cache", "PIP_CACHE_DIR", "HF_HOME", "XDG_CACHE_HOME"]) assert.ok(e[k].startsWith(d.workDir), k);
});

test("pinned wraps in taskset and nice", () => {
  assert.deepEqual(pinned("hyperframes", ["render"], { cores: 16, nice: 19 }),
    ["taskset", ["-c", "0-15", "nice", "-n", "19", "hyperframes", "render"]]);
  assert.deepEqual(pinned("x", [], { cores: "all", nice: 19 }), ["nice", ["-n", "19", "x"]]);
});

test("quotes paths with spaces", async () => {
  const r = await run("printf", ["%s", "/share/a dir/with 'quotes'"], {});
  assert.equal(r.stdout, "/share/a dir/with 'quotes'");
});

test("a secret command failure withholds its output", async () => {
  await assert.rejects(run("sh", ["-c", "echo SECRET123; echo SECRET456 >&2; exit 1"], { secret: true }),
    (e) => e instanceof CliError && !/SECRET/.test(e.message) && /withheld/.test(e.message));
});

test("a failure with empty stderr reports the end of stdout", async () => {
  // the output ("reason") does not occur in the arguments ("reas%s"), so only stdout can supply it
  await assert.rejects(run("sh", ["-c", "printf 'reas%s\\n' on; exit 1"], {}), /reason/);
});

test("DEMO_STUDIO_WORK_DIR (set by a Slurm job) picks the work dir", () => {
  const d = resolveDirs({}, { env: { ...env, DEMO_STUDIO_WORK_DIR: "/opt/ana/demo-studio_123" }, exists: cluster });
  assert.equal(d.workDir, "/opt/ana/demo-studio_123");
});

test("C1: HyperFrames uses the browser from the shared install and a persistent node cache, also inside a job", () => {
  const d = resolveDirs({}, { env: { ...env, DEMO_STUDIO_WORK_DIR: "/opt/ana/demo-studio_77" }, exists: cluster });
  const e = childEnv(d, { PATH: "/usr/bin" });
  assert.equal(e.HYPERFRAMES_BROWSER_PATH, `${d.installDir}/browser/chrome-headless-shell`);
  assert.equal(e.HYPERFRAMES_CACHE_DIR, "/opt/ana/demo-studio/hyperframes");
});

test("I10: inside a Slurm job nothing is pinned with taskset (Slurm confines the job)", () => {
  assert.deepEqual(pinned("x", ["a"], { cores: 16, nice: 19 }, { SLURM_JOB_ID: "5" }), ["nice", ["-n", "19", "x", "a"]]);
});

test("I11: on the cluster without /opt/$USER there is no fallback to $HOME", () => {
  assert.throws(() => resolveDirs({}, { env, exists: (p) => p === "/share/basingse" }), /\/opt\/ana/);
});

test("M3: a timeout kills the command's children too, so the call returns on time", async () => {
  const t = Date.now();
  await assert.rejects(run("sh", ["-c", "sleep 30; echo late"], { timeoutMs: 1000 }), /did not finish within 1 s/);
  assert.ok(Date.now() - t < 5000, `${Date.now() - t} ms`);
});
