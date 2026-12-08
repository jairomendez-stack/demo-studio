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

/** QA's sensitive-data scan and the pipeline's stage order and stale-output handling (design §5.7, §5.2). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdirSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { join } from "node:path";
import { sensitiveFindings } from "../../src/qa.mjs";
import { stagesFor, runStages } from "../../src/run.mjs";

const SCRATCH = new URL("../../.superpowers/test-scratch/qa/", import.meta.url).pathname;

test("an email in a step's text is reported with the step", () => {
  const dir = join(SCRATCH, "run"); rmSync(dir, { recursive: true, force: true }); mkdirSync(join(dir, "text"), { recursive: true });
  writeFileSync(join(dir, "text", "step-01.txt"), "Owner: ana.perez@example.com");
  writeFileSync(join(dir, "text", "step-02.txt"), "nothing here");
  const f = sensitiveFindings([{ label: "waive", dir }], { patterns: [] });
  assert.equal(f.length, 1);
  assert.match(f[0], /waive step-01.*email/);
});

test("long tokens, extra patterns and secret_env values are found; secret values are never printed", () => {
  const dir = join(SCRATCH, "run2"); rmSync(dir, { recursive: true, force: true }); mkdirSync(join(dir, "text"), { recursive: true });
  writeFileSync(join(dir, "text", "step-01.txt"), "key abcdefghijklmnopqrstuvwxyz0123456789ABCD and R-0107 and hunter22");
  const f = sensitiveFindings([{ label: "t", dir }], { patterns: ["R-\\d{4}"], secrets: { DEMO_PASSWORD: "hunter22" } }).join("\n");
  assert.match(f, /token/); assert.match(f, /R-\\d\{4\}/); assert.match(f, /DEMO_PASSWORD/);
  assert.ok(!f.includes("hunter22"));
});

test("stage order for a feature spec and for a presentation", () => {
  assert.deepEqual(stagesFor({ type: "terminal" }), ["tts", "capture", "edit", "compose", "render", "qa"]);
  assert.deepEqual(stagesFor({ type: "presentation" }), ["tts", "capture", "edit", "slides", "compose", "render", "qa"]);
});

test("rerun from a stage ignores stale outputs", async () => {
  const runDir = join(SCRATCH, "stale"); rmSync(runDir, { recursive: true, force: true }); mkdirSync(join(runDir, "film"), { recursive: true });
  writeFileSync(join(runDir, "video.mp4"), "stale"); writeFileSync(join(runDir, "film", "index.html"), "stale");
  const ran = [];
  const stub = (name) => ({ outputs: name === "compose" ? ["film"] : name === "render" ? ["video.mp4"] : [], run: async () => { ran.push([name, existsSync(join(runDir, name === "compose" ? "film" : "video.mp4"))]); } });
  const stages = Object.fromEntries(["tts", "capture", "edit", "compose", "render", "qa"].map((n) => [n, stub(n)]));
  await runStages({ type: "web" }, runDir, stages, { from: "compose" });
  assert.deepEqual(ran, [["compose", false], ["render", false], ["qa", false]]);
});

test("clean removes the run dir and, with --all, caches, never the install dir", async () => {
  const { clean } = await import("../../src/clean.mjs");
  const root = join(SCRATCH, "clean"); rmSync(root, { recursive: true, force: true });
  const dirs = { runsDir: join(root, "runs"), workDir: join(root, "work"), installDir: join(root, "install") };
  for (const d of [join(dirs.runsDir, "s1"), join(dirs.runsDir, "s2"), join(dirs.workDir, "cache"), dirs.installDir]) mkdirSync(d, { recursive: true });
  clean({ id: "s1" }, { dirs });
  assert.deepEqual([existsSync(join(dirs.runsDir, "s1")), existsSync(join(dirs.runsDir, "s2")), existsSync(join(dirs.workDir, "cache"))], [false, true, true]);
  clean({ id: "s2" }, { dirs }, { all: true });
  assert.deepEqual([existsSync(join(dirs.workDir, "cache")), existsSync(dirs.installDir)], [false, true]);
});
