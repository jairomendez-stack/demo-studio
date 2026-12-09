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
 * The web driver (design §5.4, ported from the spike): Playwright actions on visible elements, a highlight
 * before each click or hover, no spell-check underlines in typed fields, and the environment gate on every
 * navigation. `hover`, `upload` and `key` are the actions a demo needs for tooltips, file inputs and shortcuts.
 */
import { existsSync, mkdirSync, unlinkSync, writeFileSync, chmodSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, resolve } from "node:path";
import { parseRegex } from "./selectors.mjs";
import { urlAllowed } from "../config.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** The file paths of an `upload` action: absolute, or relative to the project folder. */
export const uploadPaths = (files, projectDir) => files.map((f) => resolve(projectDir ?? process.cwd(), f));

/** The first path an `upload` names that does not exist, or null. Paths with an unfilled `{var}` are not checked. */
export function missingUpload(files, projectDir) {
  return uploadPaths(files.filter((f) => !/\{\w+\}/.test(f)), projectDir).find((p) => !existsSync(p)) ?? null;
}

/**
 * A path written in a spec: `~` and `$VAR` / `${VAR}` expand, a relative path is relative to the project folder.
 * An unset variable is an error (a silent empty string would write somewhere unintended).
 */
export function expandPath(p, projectDir) {
  const home = p.replace(/^~(?=\/|$)/, homedir());
  const filled = home.replace(/\$(?:(\w+)|\{(\w+)\})/g, (_, a, b) => {
    const v = process.env[a ?? b];
    if (v === undefined) throw new Error(`$${a ?? b} is not set`);
    return v;
  });
  return resolve(projectDir ?? process.cwd(), filled);
}

/**
 * Write a secret to `file` with mode 0600 (any folder this creates is 0700). An old file is unlinked first, so one
 * that was once world-readable cannot keep its mode. The value is never returned, logged or put in an error.
 */
export function writeSecretFile(file, value) {
  const parent = dirname(file);
  if (!existsSync(parent)) mkdirSync(parent, { recursive: true, mode: 0o700 });
  if (existsSync(file)) unlinkSync(file);
  writeFileSync(file, value, { mode: 0o600 });
  chmodSync(file, 0o600); // explicit: the process umask must not matter
}

/** A spec key name as Playwright spells it: Up/Down/Left/Right are arrows, Ctrl is Control (Enter, Escape, Tab... as is). */
export function playwrightKey(name) {
  return name.replace(/^(?:(.*)\+)?(Up|Down|Left|Right)$/, (_, mod, k) => `${mod ? `${mod}+` : ""}Arrow${k}`).replace(/\bCtrl\b/g, "Control");
}

/**
 * A Playwright locator for a spec selector: {css} {label} {placeholder} {role, name} {text}. Only visible
 * elements count (a page can hold a hidden form with the same labels), unless `visibleOnly` is false (an
 * upload's target is often a hidden `<input type=file>` behind a styled button). Labels match non-exactly: a
 * required field's label ends in " *".
 */
export function locate(page, sel, { visibleOnly = true } = {}) {
  let l;
  if (sel.css) l = page.locator(sel.css);
  else if (sel.label) l = page.getByLabel(parseRegex(sel.label));
  else if (sel.placeholder) l = page.getByPlaceholder(parseRegex(sel.placeholder));
  else if (sel.role) l = page.getByRole(sel.role, sel.name ? { name: parseRegex(sel.name) } : {});
  else if (sel.text) l = page.getByText(parseRegex(sel.text));
  else throw new Error(`unknown selector ${JSON.stringify(sel)}`);
  return (visibleOnly ? l.filter({ visible: true }) : l).first();
}

/** @returns {Promise<{act, expect, text, exempt}>} */
export async function webDriver(page, ctx) {
  const { config } = ctx;
  const accent = config.brand.colors.accent;
  let blocked = null;
  const secrets = new Set(); // values `save` wrote to files: redacted from every text Demo Studio keeps
  let saved = [];            // the files `save` wrote since the last takeSaved() (paths only)
  const exempt = new Set(); // origins of Demo Studio's own pages in this browser (the terminal page)
  // Any top-level navigation outside allowed_urls is aborted and fails the current step, in this page and in any
  // window it opens (popups share the context; review M4).
  await page.context().route("**/*", (route) => {
    const req = route.request();
    // A popup's first navigation has no frame yet (Playwright throws): that is a top-level navigation too.
    let top = false;
    if (req.isNavigationRequest()) { try { top = !req.frame().parentFrame(); } catch { top = true; } }
    if (top && !exempt.has(new URL(req.url()).origin) && !urlAllowed(config, req.url())) { blocked = req.url(); return route.abort("blockedbyclient"); }
    return route.continue();
  });
  page.on("popup", (p) => { p.waitForLoadState().catch(() => {}).finally(() => { if (blocked) p.close().catch(() => {}); }); });
  const check = () => { if (blocked) { const u = blocked; blocked = null; throw new Error(`${u} is outside web.allowed_urls`); } };
  const highlight = async (l, ms) => {
    if (!config.overlays.highlight_clicks) return;
    await l.evaluate((e, c) => { e.style.setProperty("outline", `4px solid ${c}`, "important"); e.style.setProperty("outline-offset", "3px", "important"); }, accent);
    await sleep(ms);
    await l.evaluate((e) => { e.style.removeProperty("outline"); e.style.removeProperty("outline-offset"); }).catch(() => {});
  };
  const ACT = {
    goto: async (path) => {
      const url = new URL(path, config.web.base_url ?? undefined).href;
      if (!urlAllowed(config, url)) throw new Error(`${url} is outside web.allowed_urls`);
      await page.goto(url, { waitUntil: "networkidle" });
    },
    click: async (sel) => { const l = locate(page, sel); await l.scrollIntoViewIfNeeded(); await highlight(l, 700); await l.click(); },
    type: async ({ into, text, delay_ms = 40 }) => {
      const l = locate(page, into); await l.scrollIntoViewIfNeeded();
      await l.evaluate((e) => { e.spellcheck = false; });
      await l.click(); await l.pressSequentially(text, { delay: delay_ms });
    },
    // The pointer stays over the target until the next action, so a tooltip or hover state is on screen for the hold.
    hover: async (sel) => { const l = locate(page, sel); await l.scrollIntoViewIfNeeded(); await highlight(l, 700); await l.hover(); },
    upload: async ({ into, files }) => {
      const missing = missingUpload(files, ctx.projectDir);
      if (missing) throw new Error(`upload: no such file: ${missing}`);
      await locate(page, into, { visibleOnly: false }).setInputFiles(uploadPaths(files, ctx.projectDir));
    },
    // The text or input value of an element goes to a private file, not into a spec variable (meta.json lists those).
    save: async ({ from, file }) => {
      const l = locate(page, from);
      const value = (await l.evaluate((e) => ("value" in e && typeof e.value === "string" ? e.value : e.innerText ?? e.textContent ?? ""))).trim();
      if (!value) throw new Error(`save: ${JSON.stringify(from)} is empty`);
      const path = expandPath(file, ctx.projectDir);
      writeSecretFile(path, value);
      secrets.add(value);
      saved.push(path);
    },
    key: async (name) => { await page.keyboard.press(playwrightKey(name)); },
    scroll_to: async (sel) => { await locate(page, sel).evaluate((e) => e.scrollIntoView({ behavior: "smooth", block: "center" })); await sleep(800); },
    wait: async (s) => sleep(s * 1000),
  };
  return {
    page,
    /** Values `save` wrote to files; kept in memory only, to redact them from step text and error messages. */
    secrets,
    /** The paths `save` wrote since the last call (the step's record says only this). */
    takeSaved() { const s = saved; saved = []; return s; },
    /** Let navigation to one of Demo Studio's own pages through (the terminal page). */
    exempt(origin) { exempt.add(origin); },
    async act(action) {
      const [name, arg] = Object.entries(action)[0];
      if (!ACT[name]) throw new Error(`"${name}" is not a web action`);
      try { await ACT[name](arg); } finally { await page.waitForTimeout(50).catch(() => {}); }
      check();
    },
    async expect(sel, { timeoutMs = 30000 } = {}) { await locate(page, sel).waitFor({ state: "visible", timeout: timeoutMs }); check(); },
    async text() { return page.locator("body").innerText(); },
  };
}
