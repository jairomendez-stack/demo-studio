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
/** The deferred minor findings of the 2026-12-08 review (M1–M11), one test each. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, existsSync, rmSync, chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";

const SCRATCH = new URL("../../.superpowers/test-scratch/minors/", import.meta.url).pathname;
const fresh = (n) => { const d = join(SCRATCH, n); rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true }); return d; };

test("M1: fit_s longer than the real wait never slows the video down", async () => {
  const { planEdit } = await import("../../src/edit.mjs");
  const p = planEdit([{ key: "step-01", start_s: 0, end_s: 30, floor_s: 2 }], { "step-01": { fit_s: 50 } }, 30);
  assert.ok(p.segments.every((s) => s.factor >= 1));
  assert.equal(p.remap(30), 30);
});

test("M1: a fast-forward with overlay: none draws no label", async () => {
  const { ffClips } = await import("../../src/compose/index.mjs");
  assert.equal(ffClips([{ from: 1, to: 2, real_s: 60, overlay: "none" }], 0, 0, "d").length, 0);
  assert.equal(ffClips([{ from: 1, to: 2, real_s: 60 }], 0, 0, "d").length, 1);
});

test("M2: captions wrap instead of running off screen", async () => {
  const { FILM_CSS } = await import("../../src/compose/overlays.mjs");
  const cap = FILM_CSS.match(/\.fx-cap \{[^}]*\}/)[0];
  assert.ok(!/nowrap/.test(cap)); assert.match(cap, /max-width: 1600px/);
});

test("M3: only the host localhost becomes 127.0.0.1", async () => {
  const { normalizeLink } = await import("../../src/capture/login.mjs");
  assert.equal(normalizeLink("http://localhost:8771/a?t=1"), "http://127.0.0.1:8771/a?t=1");
  assert.equal(normalizeLink("https://localhost.corp.example/x"), "https://localhost.corp.example/x");
  assert.equal(normalizeLink("http://h/x?next=//localhost/y"), "http://h/x?next=//localhost/y");
});

test("M7: auto picks Slurm only when sbatch and slurm-wait-job are both there", async () => {
  const { executorKind } = await import("../../src/exec/index.mjs");
  const cfg = { executor: "auto" };
  assert.equal(await executorKind(cfg, { has: async (c) => c === "sbatch" }), "local");
  assert.equal(await executorKind(cfg, { has: async () => true }), "slurm");
});

test("M7: a failed wait cancels the job, and SIGTERM is handled while waiting", async () => {
  const { submitAndWait } = await import("../../src/exec/slurm.mjs");
  const dir = fresh("wait"); const calls = []; let termHandled = false;
  const run = async (cmd, args) => {
    calls.push([cmd, ...args].join(" "));
    if (cmd === "sbatch") return { stdout: "4242\n" };
    if (cmd === "bash") { termHandled = process.listenerCount("SIGTERM") > 0; throw new Error("slurm-wait-job: command not found"); }
    return { stdout: "" };
  };
  await assert.rejects(submitAndWait("#!/bin/bash\n", dir, { run, log: () => {}, label: "render-1" }), /4242/);
  assert.ok(calls.includes("scancel 4242"), calls.join("; "));
  assert.equal(termHandled, true);
});

test("M8: a presentation whose demo spec is broken is refused before anything runs", async () => {
  const { runPipeline } = await import("../../src/run.mjs");
  const proj = fresh("m8proj"); const specs = join(proj, ".demo-studio", "specs"); mkdirSync(specs, { recursive: true });
  writeFileSync(join(proj, ".demo-studio", "config.yaml"), "version: 1\n");
  writeFileSync(join(specs, "bad-demo.yaml"), "id: bad-demo\ntype: terminal\ntitle: t\nsteps:\n  - { caption: a, narration: b, action: { click: { css: x } } }\n");
  writeFileSync(join(specs, "p.yaml"), "id: p\ntype: presentation\ntitle: t\ndeck: { adapter: generated }\nsections:\n  - { slide: s, narration: x, demo: { spec: bad-demo.yaml } }\n");
  await assert.rejects(runPipeline(join(specs, "p.yaml"), { local: true, log: () => {} }), /bad-demo.*click/s);
});

test("M9: with the Slurm executor on the cluster, a node-local install dir is refused", async () => {
  const { checkInstallForSlurm } = await import("../../src/setup.mjs");
  assert.throws(() => checkInstallForSlurm({ cluster: true, installDir: "/opt/ana/x" }, "slurm"), /\/share/);
  assert.doesNotThrow(() => checkInstallForSlurm({ cluster: true, installDir: "/share/basingse/scratch/ana/i" }, "slurm"));
  assert.doesNotThrow(() => checkInstallForSlurm({ cluster: true, installDir: "/opt/ana/x" }, "local"));
});

test("M10: the probe's report is read and its run dir removed", async () => {
  const { readProbe } = await import("../../src/doctor.mjs");
  const dir = fresh("probe"); mkdirSync(join(dir, "jobs"));
  writeFileSync(join(dir, "jobs", "doctor_9.log"), 'demo-studio doctor on node7 in /opt/x\n{"ok":true,"checks":[]}\n');
  const r = readProbe(dir);
  assert.equal(r.node, "node7"); assert.equal(r.ok, true);
  assert.equal(existsSync(dir), false);
});

test("M11: QA writes a contact sheet of its frames", async () => {
  const { contactSheet } = await import("../../src/qa.mjs");
  const { run, toolPath } = await import("../../src/sys.mjs");
  const dir = fresh("sheet"); mkdirSync(join(dir, "frames"));
  for (const n of ["001-a", "002-b"]) await run(toolPath("ffmpeg"), ["-hide_banner", "-loglevel", "error", "-f", "lavfi", "-i", "color=c=blue:s=960x540", "-frames:v", "1", join(dir, "frames", `${n}.png`)]);
  await contactSheet(join(dir, "frames"), join(dir, "contact.png"));
  assert.ok(existsSync(join(dir, "contact.png")));
});

test("M11: meta has the captured values and the browser version", async () => {
  const { capturedValues, browserVersion } = await import("../../src/run.mjs");
  const dir = fresh("meta"); const a = join(dir, "a"), b = join(dir, "b"); mkdirSync(a); mkdirSync(b);
  writeFileSync(join(a, "capture.json"), JSON.stringify({ vars: { rule_id: "R-1" } }));
  writeFileSync(join(b, "capture.json"), JSON.stringify({ vars: { item_id: "42" } }));
  assert.deepEqual(capturedValues([{ runDir: a }, { runDir: b }]), { rule_id: "R-1", item_id: "42" });
  const bin = join(dir, "browser"); mkdirSync(bin); writeFileSync(join(bin, "chrome-headless-shell"), "#!/bin/sh\necho 'Google Chrome for Testing 158.0.8127.88'\n"); chmodSync(join(bin, "chrome-headless-shell"), 0o755);
  assert.match(await browserVersion({ dirs: { installDir: dir } }), /158\.0\.8127\.88/);
});
