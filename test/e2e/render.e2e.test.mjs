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

/** Compose and render a real feature film locally (design §5.7): the terminal example end to end. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { makeContext } from "../../src/context.mjs";
import { loadSpec } from "../../src/spec/load.mjs";
import { synthesize } from "../../src/tts/index.mjs";
import { capture } from "../../src/capture/index.mjs";
import { edit } from "../../src/edit.mjs";
import { buildFilm } from "../../src/compose/index.mjs";
import { render } from "../../src/render.mjs";
import { run, toolPath } from "../../src/sys.mjs";

const EX = new URL("../../examples/terminal-hello/", import.meta.url).pathname;

test("the terminal example renders to an MP4 with narration", async () => {
  const ctx = makeContext(EX);
  const spec = loadSpec(join(EX, ".demo-studio", "specs", "hello.yaml"), ctx.config);
  const runDir = join(ctx.dirs.workDir, "e2e", "render-hello");
  await synthesize(spec, runDir, ctx);
  await capture([{ spec, runDir }], ctx, { log: () => {} });
  await edit(spec, runDir, ctx);
  const { timeline } = buildFilm(spec, runDir, ctx);
  const out = await render(runDir, ctx, { log: () => {} });
  const p = JSON.parse((await run(toolPath("ffprobe"), ["-v", "error", "-show_streams", "-show_format", "-of", "json", out])).stdout);
  const v = p.streams.find((s) => s.codec_type === "video"), a = p.streams.find((s) => s.codec_type === "audio");
  assert.equal(`${v.codec_name} ${v.width}x${v.height}`, "h264 1920x1080");
  assert.equal(a?.codec_name, "aac");
  assert.ok(Math.abs(Number(p.format.duration) - timeline.total_s) < 0.5, `${p.format.duration} vs ${timeline.total_s}`);
});
