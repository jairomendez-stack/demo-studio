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
 * The terminal driver (design §5.4): actions typed through the recorded page, so what is typed is what is
 * seen. `wait_for` and `expect` read the terminal's text (scrollback included); `wait_exit` reads the exit
 * code the shell's prompt hook reports.
 */
import { parseRegex } from "../selectors.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEYS = { Enter: "\r", Tab: "\t", Escape: "\x1b", Backspace: "\x7f", Up: "\x1b[A", Down: "\x1b[B", Right: "\x1b[C", Left: "\x1b[D" };

/** The bytes a key name sends: Enter, Tab, Escape, Backspace, arrows, Ctrl+<letter>. */
export function keyCode(name) {
  if (KEYS[name]) return KEYS[name];
  const m = name.match(/^Ctrl\+([A-Za-z])$/);
  if (m) return String.fromCharCode(m[1].toUpperCase().charCodeAt(0) - 64);
  throw new Error(`unknown key ${name}`);
}

const matcher = (sel) => {
  if (sel.regex) return { test: (t) => new RegExp(sel.regex).test(t), what: `/${sel.regex}/` };
  const want = typeof sel.text === "string" ? parseRegex(sel.text) : sel.text;
  return want instanceof RegExp ? { test: (t) => want.test(t), what: String(want) } : { test: (t) => t.includes(want), what: `"${want}"` };
};

/** Open the pty's page and return the driver `{act, expect, text}`. */
export async function terminalDriver(page, pty) {
  await page.goto(pty.url);
  await page.evaluate(() => window.__ds.ready);
  // bash runs PROMPT_COMMAND before its first prompt too: no marker within a few seconds means the user's rc
  // replaced the hook, so wait_exit cannot work and must say so at once (review M6).
  let hook = false;
  for (const end = Date.now() + 4000; Date.now() < end && !hook; await sleep(100)) hook = (await page.evaluate(() => window.__ds.exits())).length > 0;
  let exitIndex = 0; // index into the exit-code list where the last `run` started
  let from = 0; // wait_for/expect look only at text after the last `run`'s command line (final review I1)
  const text = () => page.evaluate(() => window.__ds.text());
  const output = async () => {
    const t = await text();
    if (!from) return t;
    const nl = t.indexOf("\n", from);
    return nl < 0 ? "" : t.slice(nl + 1);
  };
  const typeText = async (s, delay) => { for (const ch of s) { await page.evaluate((c) => window.__ds.send(c), ch); await sleep(delay); } };
  const waitFor = async (sel, timeoutMs) => {
    const m = matcher(sel); const end = Date.now() + timeoutMs;
    while (Date.now() < end) { if (m.test(await output())) return; await sleep(100); }
    throw new Error(`waited ${timeoutMs / 1000} s for ${m.what} in the terminal`);
  };
  const ACT = {
    run: async (cmd) => {
      exitIndex = (await page.evaluate(() => window.__ds.exits())).length;
      from = (await text()).length; // the prompt line; the command is typed on it
      await typeText(cmd, 35); await page.evaluate(() => window.__ds.send("\r"));
    },
    type: async ({ text: s, delay_ms = 35 }) => typeText(s, delay_ms),
    key: async (name) => page.evaluate((k) => window.__ds.send(k), keyCode(name)),
    wait_for: async ({ timeout_s = 600, ...sel }) => waitFor(sel, timeout_s * 1000),
    wait_exit: async ({ code = 0, timeout_s = 600 }) => {
      if (!hook) throw new Error("wait_exit needs the shell's exit-code hook, but the shell's rc overwrites PROMPT_COMMAND: use terminal.shell [bash, --noprofile, --norc], or append the hook in your rc");
      const end = Date.now() + timeout_s * 1000;
      for (;;) {
        const exits = await page.evaluate(() => window.__ds.exits());
        if (exits.length > exitIndex) {
          if (exits[exitIndex] !== code) throw new Error(`the command ended with exit code ${exits[exitIndex]}, expected ${code}`);
          return;
        }
        if (Date.now() > end) throw new Error(`the command did not end within ${timeout_s} s`);
        await sleep(100);
      }
    },
    clear: async () => page.evaluate(() => window.__ds.clear()),
    wait: async (s) => sleep(s * 1000),
  };
  return {
    page,
    /** Stop whatever runs in the foreground (Ctrl+C) and wait for the prompt, e.g. before cleanup (final review I2). */
    async interrupt() {
      for (let i = 0; i < 3; i++) {
        const n = (await page.evaluate(() => window.__ds.exits())).length;
        await page.evaluate(() => window.__ds.send("\x03"));
        const end = Date.now() + 3000;
        while (Date.now() < end) { if ((await page.evaluate(() => window.__ds.exits())).length > n) return; await sleep(100); }
      }
    },
    async act(action) {
      const [name, arg] = Object.entries(action)[0];
      if (!ACT[name]) throw new Error(`"${name}" is not a terminal action`);
      await ACT[name](arg);
    },
    async expect(sel, { timeoutMs = 30000 } = {}) { await waitFor(sel, timeoutMs); },
    text,
  };
}
