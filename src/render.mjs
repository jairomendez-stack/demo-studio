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
 * The render stage (design §5.7): `hyperframes lint` must report no errors (it caught silent audio and overlays
 * that start visible in the spike), then `hyperframes render`, under the CPU limit: HyperFrames sizes ffmpeg's
 * threads from the CPUs it may use, and ffmpeg 7's mjpeg encoder fails above 64 threads (spike NOTES).
 * HyperFrames runs with HOME and caches redirected (childEnv). Writes <runDir>/video.mp4.
 */
import { join } from "node:path";
import { rmSync } from "node:fs";
import { run, pinned, toolPath } from "./sys.mjs";

export async function render(runDir, ctx, { log = console.log } = {}) {
  const film = join(runDir, "film"), out = join(runDir, "video.mp4");
  rmSync(out, { force: true });
  const env = { ...ctx.env, HOME: join(ctx.dirs.workDir, "home") };
  const lintCmd = pinned(toolPath("hyperframes"), ["lint", "--json", film], ctx.config.cpu, ctx.env);
  const lint = JSON.parse((await run(...lintCmd, { env, cwd: film })).stdout.replace(/^[^{]*/, ""));
  if (lint.errorCount) throw new Error(`hyperframes lint found ${lint.errorCount} error(s):\n  ${lint.findings.filter((f) => f.severity === "error").map((f) => `${f.code}: ${f.message}`).join("\n  ")}`);
  const workers = String(Math.max(1, Math.min(6, Math.floor((ctx.config.cpu.cores === "all" ? 16 : ctx.config.cpu.cores) / 2))));
  const [cmd, args] = pinned(toolPath("hyperframes"), ["render", film, "--strict", "--workers", workers, "--quiet", "--no-wait", "-o", out], ctx.config.cpu, ctx.env);
  const t = Date.now();
  await run(cmd, args, { env: { ...env, HYPERFRAMES_RENDER_LOCK: "off" }, cwd: film });
  log(`render: ${out} in ${((Date.now() - t) / 1000).toFixed(0)} s`);
  return out;
}
