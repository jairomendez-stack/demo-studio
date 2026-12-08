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
 * Opt-in: a real render as a Slurm job (design §7.2; review M12). Runs only with DEMO_STUDIO_TEST_SLURM=1 on the
 * cluster, after `demo-studio setup`, because it queues a job and may wait for a node.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { cpSync, rmSync, mkdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { makeContext } from "../../src/context.mjs";
import { loadSpec } from "../../src/spec/load.mjs";
import { synthesize } from "../../src/tts/index.mjs";
import { capture } from "../../src/capture/index.mjs";
import { edit } from "../../src/edit.mjs";
import { buildFilm } from "../../src/compose/index.mjs";
import { runHeavy } from "../../src/exec/index.mjs";
import { probeDuration } from "../../src/sys.mjs";

const EX = new URL("../../examples/terminal-hello/", import.meta.url).pathname;

test("the terminal example renders as a Slurm job", { skip: process.env.DEMO_STUDIO_TEST_SLURM !== "1" && "set DEMO_STUDIO_TEST_SLURM=1 to queue a real job" }, async () => {
  const ctx = makeContext(EX);
  const spec = loadSpec(join(EX, ".demo-studio", "specs", "hello.yaml"), ctx.config);
  const local = join(ctx.dirs.workDir, "e2e", "slurm-hello");
  await synthesize(spec, local, ctx);
  await capture([{ spec, runDir: local }], ctx, { log: () => {} });
  await edit(spec, local, ctx);
  buildFilm(spec, local, ctx);
  const runDir = join(ctx.dirs.runsDir, "e2e-slurm-hello");
  rmSync(runDir, { recursive: true, force: true }); mkdirSync(runDir, { recursive: true });
  cpSync(join(local, "film"), join(runDir, "film"), { recursive: true });
  await runHeavy("render", { runDir, ctx, log: () => {} }, () => { throw new Error("ran locally"); });
  assert.ok(existsSync(join(runDir, "video.mp4")));
  assert.ok(await probeDuration(join(runDir, "video.mp4")) > 5);
});
