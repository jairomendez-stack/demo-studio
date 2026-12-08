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
 * Test harness: record one web spec with the production pieces (login, web driver, recorder, runner).
 * The capture stage (Task 10) does the same for real runs; this keeps Task 8's tests independent of it.
 */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { webDriver } from "../../src/capture/web.mjs";
import { login } from "../../src/capture/login.mjs";
import { Recorder, framesToVideo } from "../../src/capture/recorder.mjs";
import { runSteps } from "../../src/capture/runner.mjs";
import { synthesize } from "../../src/tts/index.mjs";

export async function captureWeb(spec, ctx, runDir, { log = () => {} } = {}) {
  mkdirSync(runDir, { recursive: true });
  const timing = await synthesize(spec, runDir, ctx);
  const vp = ctx.config.web.viewport;
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  try {
    const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: vp.scale });
    const page = await context.newPage();
    await login(page, ctx, runDir, { log });
    const rec = new Recorder(page, { size: [vp.width * vp.scale, vp.height * vp.scale] });
    const t0 = await rec.start(join(runDir, "capture", "frames"));
    const vars = {};
    const steps = await runSteps({ spec, timing, drivers: { web: webDriver(page, ctx) }, vars, t0, log });
    const shot = await rec.stop();
    await framesToVideo(shot, join(runDir, "capture.mp4"), { size: rec.size });
    writeFileSync(join(runDir, "capture.json"), JSON.stringify({ steps, vars }, null, 2));
    return { steps, vars };
  } finally { await browser.close(); }
}
