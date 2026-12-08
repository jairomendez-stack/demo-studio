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

/** The edit stage on a real recording: the example's 30 s wait becomes about 3 s (design §5.6). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { makeContext } from "../../src/context.mjs";
import { loadSpec } from "../../src/spec/load.mjs";
import { synthesize } from "../../src/tts/index.mjs";
import { capture } from "../../src/capture/index.mjs";
import { edit } from "../../src/edit.mjs";
import { probeDuration } from "../../src/sys.mjs";

const EX = new URL("../../examples/terminal-hello/", import.meta.url).pathname;

test("the 30 s wait is fast-forwarded and steps are retimed", async () => {
  const ctx = makeContext(EX);
  const spec = loadSpec(join(EX, ".demo-studio", "specs", "hello.yaml"), ctx.config);
  const runDir = join(ctx.dirs.workDir, "e2e", "edit-hello");
  await synthesize(spec, runDir, ctx);
  await capture([{ spec, runDir }], ctx, { log: () => {} });
  await edit(spec, runDir, ctx);
  const before = await probeDuration(join(runDir, "capture.mp4"));
  const after = await probeDuration(join(runDir, "edited.mp4"));
  assert.ok(before - after >= 25, `${before} -> ${after}`);
  const e = JSON.parse(readFileSync(join(runDir, "edited.json"), "utf8"));
  const s2 = e.steps.find((s) => s.key === "step-02");
  assert.ok(s2.end_s - s2.start_s >= s2.floor_s - 0.05);
  assert.ok(Math.abs(e.steps.at(-1).end_s - after) < 0.5);
});
