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

/** Test harness: record one terminal spec with the production pieces (pty server, terminal driver, recorder). */
import { chromium } from "playwright";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startPty } from "../../src/capture/terminal/server.mjs";
import { terminalDriver } from "../../src/capture/terminal/driver.mjs";
import { Recorder, framesToVideo } from "../../src/capture/recorder.mjs";
import { newRecordingContext, recordSize } from "../../src/capture/browser.mjs";
import { runSteps } from "../../src/capture/runner.mjs";
import { synthesize } from "../../src/tts/index.mjs";

export async function captureTerminal(spec, ctx, runDir, { onPty } = {}) {
  mkdirSync(runDir, { recursive: true });
  const timing = await synthesize(spec, runDir, ctx);
  const browser = await chromium.launch({ channel: "chrome", headless: true });
  const pty = await startPty(ctx);
  onPty?.(pty);
  try {
    const page = await (await newRecordingContext(browser, ctx.config)).newPage();
    const driver = await terminalDriver(page, pty);
    const rec = new Recorder(page, { size: recordSize(ctx.config) });
    const t0 = await rec.start(join(runDir, "capture", "frames"));
    const steps = await runSteps({ spec, timing, drivers: { terminal: driver }, vars: {}, t0 });
    await framesToVideo(await rec.stop(), join(runDir, "capture.mp4"), { size: rec.size });
    writeFileSync(join(runDir, "capture.json"), JSON.stringify({ steps }, null, 2));
    return { steps };
  } finally { await pty.close(); await browser.close(); }
}
