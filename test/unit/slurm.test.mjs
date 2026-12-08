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

/** The Slurm runner: job script, submit rules, waiting (design §5.9, cluster rules 1 and 3). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { jobScript, checkSubmitDir } from "../../src/exec/slurm.mjs";

const base = { stage: "render", runDir: "/share/basingse/scratch/ana/demo-studio/runs/a",
  slurm: { partition: "batch", cpus: 16, mem: "32G", time: { render: "02:00:00", tts: "00:30:00" }, extra: ["--constraint=el9"] }, node: "/usr/bin/node", cli: "/share/basingse/scratch/ana/demo-studio/install/app/bin/demo-studio.mjs" };

test("the job works in node-local job-tagged scratch and runs from its /share run dir", () => {
  const s = jobScript(base);
  assert.match(s, /^#SBATCH --chdir='\/share\/basingse\/scratch\/ana\/demo-studio\/runs\/a'$/m);
  assert.match(s, /^#SBATCH --partition=batch$/m);
  assert.match(s, /^#SBATCH --cpus-per-task=16$/m);
  assert.match(s, /^#SBATCH --time=02:00:00$/m);
  assert.match(s, /^#SBATCH --constraint=el9$/m);
  assert.match(s, /work="\/opt\/\$USER\/demo-studio_\$SLURM_JOB_ID"/);
  assert.match(s, /export DEMO_STUDIO_WORK_DIR="\$work"/);
  // the job runs the shared copy of the tool and reads only its run dir (no project, no $HOME)
  assert.match(s, /'\/usr\/bin\/node' '\/share\/basingse\/scratch\/ana\/demo-studio\/install\/app\/bin\/demo-studio\.mjs' job render --run-dir '\/share\/basingse\/scratch\/ana\/demo-studio\/runs\/a'$/m);
});

test("job script survives spaces and quotes in paths", () => {
  const s = jobScript({ ...base, runDir: "/share/x/my runs/it's" });
  assert.match(s, /--chdir='\/share\/x\/my runs\/it'\\''s'/);
  assert.match(s, /job render --run-dir '\/share\/x\/my runs\/it'\\''s'$/m);
});

test("on the cluster a run dir under /opt is refused (the job may land on another node)", () => {
  assert.throws(() => checkSubmitDir("/opt/ana/demo-studio/runs/a", true), /\/share/);
  assert.doesNotThrow(() => checkSubmitDir("/share/basingse/scratch/ana/x", true));
});

test("waiting never polls squeue or sacct", () => {
  const dir = new URL("../../src/exec/", import.meta.url).pathname;
  for (const f of readdirSync(dir)) {
    const text = readFileSync(join(dir, f), "utf8").replace(/\/\*[\s\S]*?\*\/|\/\/.*$/gm, "");
    assert.ok(!/\bsqueue\b|\bsacct\b/.test(text), f);
  }
  assert.match(readFileSync(join(dir, "slurm.mjs"), "utf8"), /slurm-wait-job/);
});

test("partition auto follows the cluster's routing: niobium -> batch, contractors -> batch-contr", async () => {
  const { resolvePartition } = await import("../../src/exec/slurm.mjs");
  assert.equal(resolvePartition("auto", ["users", "niobium"]), "batch");
  assert.equal(resolvePartition("auto", ["niobium", "contractor_cr"]), "batch");
  assert.equal(resolvePartition("auto", ["contractor_cr"]), "batch-contr");
  assert.equal(resolvePartition("sim", ["contractor_cr"]), "sim");
});

test("a job's context is rebuilt from the run dir alone", async () => {
  const { mkdirSync, writeFileSync } = await import("node:fs");
  const { contextFromRun } = await import("../../src/context.mjs");
  const dir = new URL("../../.superpowers/test-scratch/jobctx/", import.meta.url).pathname; mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, "job-context.json"), JSON.stringify({ dirs: { installDir: "/share/i", runsDir: "/share/r", cluster: true }, config: { cpu: { cores: 8, nice: 10 } } }));
  const work = join(dir, "demo-studio_9"); // stands in for /opt/$USER/demo-studio_$SLURM_JOB_ID
  const ctx = contextFromRun(dir, { DEMO_STUDIO_WORK_DIR: work, PATH: "/usr/bin" });
  assert.equal(ctx.dirs.installDir, "/share/i");
  assert.equal(ctx.dirs.workDir, work);
  assert.equal(ctx.config.cpu.cores, 8);
  assert.equal(ctx.env.HYPERFRAMES_CACHE_DIR, join(work, "hyperframes"));
});
