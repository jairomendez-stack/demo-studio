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

/** The capture stage: mixed drivers, specs sharing values, cleanup (design §5.4, §5.5). */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { serve } from "../helpers/serve.mjs";
import { makeContext } from "../../src/context.mjs";
import { capture } from "../../src/capture/index.mjs";
import { synthesize } from "../../src/tts/index.mjs";

const EX = new URL("../../examples/web-fixture/", import.meta.url).pathname;
let srv, ctx, scratch;
before(async () => {
  srv = await serve(EX); ctx = makeContext(EX);
  ctx.config.web.base_url = srv.url; ctx.config.web.allowed_urls = [`${srv.url}/**`];
  scratch = join(ctx.dirs.workDir, "e2e", "capture-cwd"); rmSync(scratch, { recursive: true, force: true }); mkdirSync(scratch, { recursive: true });
  ctx.config.terminal.cwd = scratch;
});
after(() => srv.close());
const mk = (id, type, steps, extra = {}) => ({ id, type, title: id, steps, narration: ctx.config.narration, overlays: ctx.config.overlays, ...extra });
async function prepared(spec) {
  const runDir = join(ctx.dirs.workDir, "e2e", "cap", spec.id);
  await synthesize(spec, runDir, ctx);
  return { spec, runDir };
}

test("a web step then a terminal step record into one video", async () => {
  const r = await prepared(mk("mixed", "web", [
    { caption: "page", narration: "The page.", action: { goto: "/index.html" }, expect: { label: "Item" } },
    { caption: "shell", narration: "The shell.", use: "terminal", action: { run: "echo from-the-shell" }, expect: { text: "from-the-shell" } },
  ]));
  await capture([r], ctx);
  const c = JSON.parse(readFileSync(join(r.runDir, "capture.json"), "utf8"));
  assert.deepEqual(c.steps.map((s) => s.driver), ["web", "terminal"]);
  assert.ok(existsSync(join(r.runDir, "capture.mp4")));
  assert.match(readFileSync(join(r.runDir, "text", "step-02.txt"), "utf8"), /from-the-shell/);
});

test("cleanup runs even when a step fails, and skips steps whose value is missing", async () => {
  const r = await prepared(mk("fails", "terminal", [
    { caption: "ok", narration: "Fine.", action: { run: "true" } },
    { caption: "bad", narration: "Broken.", actions: [{ run: "false" }, { wait_exit: { code: 0 } }] },
  ], { cleanup: [{ run: "touch cleaned" }, { run: "rm -f {missing}" }] }));
  await assert.rejects(capture([r], ctx), /exit code 1/);
  assert.ok(existsSync(join(scratch, "cleaned")), "cleanup ran");
  const c = JSON.parse(readFileSync(join(r.runDir, "capture.json"), "utf8"));
  assert.deepEqual(c.cleanup.map((x) => x.status), ["done", "skipped"]);
  assert.match(c.cleanup[1].reason, /missing/);
});

test("a second spec uses the first spec's captured value", async () => {
  const a = await prepared(mk("first", "web", [
    { caption: "add", narration: "Add.", actions: [{ goto: "/index.html" }, { type: { into: { label: "Item" }, text: "Tea" } }, { click: { role: "button", name: "Add" } }],
      expect: { text: "/Item \\d+ added/" }, capture: { item_id: "/Item (\\d+) added/" } },
  ]));
  const b = await prepared(mk("second", "web", [
    { caption: "open", narration: "Open.", action: { goto: "/item.html?id={item_id}&name=Tea" }, expect: { text: "Item 42: Tea" } },
  ], { inputs: ["item_id"] }));
  const { vars } = await capture([a, b], ctx);
  assert.equal(vars.item_id, "42");
  assert.ok(existsSync(join(b.runDir, "capture.mp4")));
});

test("I11: frames are kept off the run dir (node-local work dir), only capture.mp4 lands there", async () => {
  const r = await prepared(mk("frames", "terminal", [{ caption: "a", narration: "A.", action: { run: "true" } }]));
  await capture([r], ctx, { log: () => {} });
  assert.ok(existsSync(join(r.runDir, "capture.mp4")));
  assert.ok(!existsSync(join(r.runDir, "capture")), "no frames folder in the run dir");
});

test("I2: after a hung command, cleanup still runs, quickly", async () => {
  const r = await prepared(mk("hang", "terminal", [
    { caption: "hang", narration: "Hang.", actions: [{ run: "sleep 600" }, { wait_for: { text: "never", timeout_s: 2 } }] },
  ], { cleanup: [{ run: "touch cleaned-after-hang" }] }));
  const t = Date.now();
  await assert.rejects(capture([r], ctx, { log: () => {} }), /never/);
  assert.ok(existsSync(join(scratch, "cleaned-after-hang")), "cleanup ran");
  assert.ok(Date.now() - t < 40000, `took ${(Date.now() - t) / 1000} s`);
});

test("I3: Ctrl+C during capture runs cleanup and kills the shell", async () => {
  const { spawn } = await import("node:child_process");
  const r = await prepared(mk("sigint", "terminal", [
    { caption: "long", narration: "Long.", actions: [{ run: "sleep 600" }, { wait_for: { text: "never", timeout_s: 120 } }] },
  ], { cleanup: [{ run: "touch cleaned-after-sigint" }] }));
  const pidFile = join(r.runDir, "pty.pid");
  rmSync(pidFile, { force: true });
  const child = spawn(process.execPath, [new URL("../helpers/sigint-capture.mjs", import.meta.url).pathname, JSON.stringify({ project: EX, spec: r.spec, runDir: r.runDir, cwd: scratch, base: srv.url, pidFile })], { stdio: "ignore" });
  for (let i = 0; i < 100 && !existsSync(pidFile); i++) await new Promise((ok) => setTimeout(ok, 200));
  await new Promise((ok) => setTimeout(ok, 3000));
  child.kill("SIGINT");
  const code = await new Promise((ok) => child.on("exit", (c) => ok(c)));
  const pid = Number(readFileSync(pidFile, "utf8"));
  const alive = (p) => { try { process.kill(p, 0); return true; } catch { return false; } };
  assert.equal(code, 130);
  assert.ok(existsSync(join(scratch, "cleaned-after-sigint")), "cleanup ran");
  assert.equal(alive(pid), false, "the shell is gone");
  // M13: the report says what cleanup did, even though the step's own record is written as the browser closes
  const rec = JSON.parse(readFileSync(join(r.runDir, "capture.json"), "utf8"));
  assert.deepEqual(rec.cleanup?.map((c) => c.status), ["done"]);
  assert.equal(rec.interrupted, true);
});
