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
 * Web login methods (design §5.3), before recording starts and never on camera. A login link or a password is
 * a secret: it is read from a command's output or an environment variable, kept in memory only, and out of
 * every error and log (Playwright errors quote URLs).
 */
import { run } from "../sys.mjs";
import { urlAllowed } from "../config.mjs";
import { CliError } from "../cli.mjs";
import { locate } from "./web.mjs";

/** Only the host `localhost` becomes 127.0.0.1 (the app may listen on IPv4 only); nothing else in the URL changes. */
export function normalizeLink(link) {
  try { const u = new URL(link); if (u.hostname === "localhost") { u.hostname = "127.0.0.1"; return u.href; } } catch { /* not a URL: left as is */ }
  return link;
}

export async function login(page, ctx, runDir, { log = () => {} } = {}) {
  const { config } = ctx;
  const l = config.web.login ?? { method: "none" };
  if (l.method === "none") return;
  if (l.method === "storage_state") return; // applied when the browser context is created (capture stage)
  if (l.method === "link_command") {
    const [cmd, ...args] = l.command;
    log(`login: running ${cmd}`);
    // A command that hangs must not hang the capture: it is stopped after timeout_s (review M3).
    const r = await run(cmd, args, { env: ctx.env, cwd: config._dir, secret: true, timeoutMs: (l.timeout_s ?? 60) * 1000 });
    const first = r.stdout.split("\n").map((s) => s.trim()).find(Boolean);
    const link = first && normalizeLink(first);
    if (!link) throw new CliError(`${cmd} printed no login link`);
    // The link lives only in memory. Every error after this point is replaced: Playwright's messages and logs
    // can quote the page URL, which here carries the one-time token (final review I6).
    if (!urlAllowed(config, link)) throw new CliError("the login link is outside web.allowed_urls (link withheld)", 3);
    try { await page.goto(link, { waitUntil: "networkidle" }); } catch { throw new CliError("login: could not open the login link (link withheld)"); }
    try {
      if (l.then_click) await locate(page, l.then_click).click({ timeout: 15000 });
      await page.waitForLoadState("networkidle");
    } catch { throw new CliError("login: the step after opening the login link failed (then_click or page load; link withheld)"); }
    log("login: done");
    return;
  }
  if (l.method === "form") {
    const f = l.form;
    if (!urlAllowed(config, new URL(f.url, config.web.base_url ?? undefined).href)) throw new CliError("the login form is outside web.allowed_urls", 3);
    await page.goto(new URL(f.url, config.web.base_url ?? undefined).href, { waitUntil: "networkidle" });
    for (const [label, envName] of Object.entries(f.fields ?? {})) {
      const value = process.env[envName];
      if (value === undefined) throw new CliError(`login form: environment variable ${envName} is not set`);
      await locate(page, { label }).fill(value);
    }
    await locate(page, f.submit).click();
    await page.waitForLoadState("networkidle");
    log("login: done");
    return;
  }
  throw new CliError(`unknown login method ${l.method}`, 2);
}
