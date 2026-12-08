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
 * before each click, no spell-check underlines in typed fields, and the environment gate on every navigation.
 */
import { parseRegex } from "./selectors.mjs";
import { urlAllowed } from "../config.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/**
 * A Playwright locator for a spec selector: {css} {label} {placeholder} {role, name} {text}. Only visible
 * elements count (a page can hold a hidden form with the same labels). Labels match non-exactly: a required
 * field's label ends in " *".
 */
export function locate(page, sel) {
  let l;
  if (sel.css) l = page.locator(sel.css);
  else if (sel.label) l = page.getByLabel(parseRegex(sel.label));
  else if (sel.placeholder) l = page.getByPlaceholder(parseRegex(sel.placeholder));
  else if (sel.role) l = page.getByRole(sel.role, sel.name ? { name: parseRegex(sel.name) } : {});
  else if (sel.text) l = page.getByText(parseRegex(sel.text));
  else throw new Error(`unknown selector ${JSON.stringify(sel)}`);
  return l.filter({ visible: true }).first();
}

/** @returns {Promise<{act, expect, text, exempt}>} */
export async function webDriver(page, ctx) {
  const { config } = ctx;
  const accent = config.brand.colors.accent;
  let blocked = null;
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
    scroll_to: async (sel) => { await locate(page, sel).evaluate((e) => e.scrollIntoView({ behavior: "smooth", block: "center" })); await sleep(800); },
    wait: async (s) => sleep(s * 1000),
  };
  return {
    page,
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
