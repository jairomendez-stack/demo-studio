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
 * The recording browser context. Chrome's screencast sends frames at the page's layout size and ignores the
 * device scale factor (measured 2026-12-08: a 1280x720 viewport at scale 1.5 gives 1280x720 frames, so the
 * spike's videos were upscaled). So the page is laid out at the full video size and zoomed with CSS `zoom`:
 * the app still sees a 1280-wide layout (`web.viewport`), and every frame is a real 1920x1080 image.
 */

import { chromium } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

/**
 * Start Chrome with HOME and TMPDIR in the work dir: otherwise it writes crash-report settings under
 * ~/.config/google-chrome and fetcher files under /tmp (found by the examples e2e test, design §7.2).
 */
export async function launchBrowser(ctx) {
  const home = join(ctx.dirs.workDir, "home");
  mkdirSync(home, { recursive: true }); mkdirSync(ctx.dirs.tmpDir, { recursive: true });
  // Playwright closes the browser on SIGINT/SIGTERM by default; capture's own handler runs cleanup first and then
  // closes it (final review I3), so Playwright must leave the signals alone.
  return chromium.launch({ channel: "chrome", headless: true, handleSIGINT: false, handleSIGTERM: false, handleSIGHUP: false,
    env: { ...ctx.env, HOME: home, TMPDIR: ctx.dirs.tmpDir, XDG_CONFIG_HOME: join(home, ".config") } });
}

/** The video size for a config's viewport: width and height times `scale`. */
export function recordSize(config) {
  const v = config.web.viewport;
  return [Math.round(v.width * v.scale), Math.round(v.height * v.scale)];
}

/** A Playwright context whose pages lay out at `web.viewport` and render at `recordSize`. */
export async function newRecordingContext(browser, config, options = {}) {
  const [w, h] = recordSize(config);
  const context = await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: 1, locale: "en-US", timezoneId: "UTC", ...options });
  const zoom = String(config.web.viewport.scale);
  await context.addInitScript((z) => {
    const apply = () => { document.documentElement.style.zoom = z; };
    if (document.documentElement) apply();
    document.addEventListener("DOMContentLoaded", apply);
  }, zoom);
  return context;
}
