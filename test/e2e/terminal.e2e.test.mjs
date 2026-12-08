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

/** The terminal driver: a real shell in xterm.js over node-pty, recorded like a page (design §5.5). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readdirSync as rd, existsSync } from "node:fs";
import { join } from "node:path";
import { captureTerminal } from "../helpers/capture-term.mjs";
import { makeContext } from "../../src/context.mjs";
import { startPty } from "../../src/capture/terminal/server.mjs";

const EX = new URL("../../examples/terminal-hello/", import.meta.url).pathname;
const ctx = makeContext(EX);
const dir = (n) => join(ctx.dirs.workDir, "e2e", n);
const spec = (steps) => ({ id: "t", type: "terminal", title: "t", steps, narration: ctx.config.narration, overlays: ctx.config.overlays });

test("run a script and wait for its output, recorded", async () => {
  const { steps } = await captureTerminal(spec([
    { caption: "run", narration: "Run it.", action: { run: "./hello.sh 1" }, expect: { text: "hello from hello.sh" } },
    { caption: "wait", narration: "Wait.", actions: [{ wait_for: { text: "done in 1 s", timeout_s: 20 } }, { wait_exit: { code: 0 } }] },
  ]), ctx, dir("term-ok"));
  assert.ok(existsSync(join(dir("term-ok"), "capture.mp4")));
  assert.match(steps[1].text, /done in 1 s/);
});

test("wait_exit reports a wrong exit code", async () => {
  await assert.rejects(captureTerminal(spec([
    { caption: "fail", narration: "Fail.", actions: [{ run: "false" }, { wait_exit: { code: 0 } }] },
  ]), ctx, dir("term-exit")), /exit code 1/);
});

test("wait_for gives up after its timeout and names what it waited for", async () => {
  await assert.rejects(captureTerminal(spec([
    { caption: "wait", narration: "Wait.", actions: [{ run: "sleep 30" }, { wait_for: { text: "never printed", timeout_s: 2 } }] },
  ]), ctx, dir("term-timeout")), /never printed/);
});

test("the pty server is on 127.0.0.1 and refuses requests without its token", async () => {
  const pty = await startPty(ctx);
  try {
    const u = new URL(pty.url);
    assert.equal(u.hostname, "127.0.0.1");
    assert.equal((await fetch(`${u.origin}/`)).status, 403);
    assert.equal((await fetch(pty.url)).status, 200);
  } finally { await pty.close(); }
});

test("closing kills the shell and its background jobs", async () => {
  let pty, bgPid;
  const { steps } = await captureTerminal(spec([
    { caption: "bg", narration: "Background.", action: { run: "sleep 300 & echo BG=$!" }, expect: { regex: "BG=\\d+" } },
  ]), ctx, dir("term-kill"), { onPty: (p) => { pty = p; } });
  bgPid = Number(steps[0].text.match(/BG=(\d+)/)[1]);
  const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
  await new Promise((r) => setTimeout(r, 300));
  assert.equal(alive(pty.pid), false);
  assert.equal(alive(bgPid), false);
});

test("frames are recorded at full resolution (1920 wide), not upscaled", async () => {
  const { run } = await import("../../src/sys.mjs");
  const rec = JSON.parse((await import("node:fs")).readFileSync(join(ctx.dirs.workDir, "e2e", "term-ok", "capture.json"), "utf8"));
  const frames = join(rec.frames_dir, rd(rec.frames_dir)[0]);
  const f = join(frames, rd(frames).sort()[2]);
  const r = await run(new URL("../../node_modules/ffprobe-static/bin/linux/x64/ffprobe", import.meta.url).pathname, ["-v", "error", "-show_entries", "stream=width", "-of", "csv=p=0", f]);
  assert.equal(r.stdout.trim(), "1920");
});

test("I1: wait_for ignores the typed command line and earlier output", async () => {
  const { steps } = await captureTerminal(spec([
    { caption: "wait", narration: "Wait.", actions: [{ run: "sleep 3 && echo FINISHED" }, { wait_for: { text: "FINISHED", timeout_s: 15 } }] },
  ]), ctx, dir("term-i1"));
  assert.ok(steps[0].action_s >= 3, `matched after ${steps[0].action_s} s, before the command finished`);
});

test("M5: a malformed message to the terminal server is ignored", async () => {
  const { WebSocket } = await import("ws");
  const pty = await startPty(ctx);
  try {
    const u = new URL(pty.url);
    const ws = new WebSocket(`ws://${u.host}/ws?t=${pty.token}`);
    let seen = "";
    ws.on("message", (m) => { seen += m; });
    await new Promise((ok) => ws.on("open", ok));
    ws.send("this is not json");
    ws.send(JSON.stringify({ t: "in", d: "echo still-alive\r" }));
    for (let i = 0; i < 50 && !seen.includes("still-alive\r\n"); i++) await new Promise((ok) => setTimeout(ok, 100));
    assert.match(seen, /still-alive\r\n/);
    ws.close();
  } finally { await pty.close(); }
});

test("M6: when the shell's rc overwrites PROMPT_COMMAND, wait_exit fails at once and says why", async () => {
  const { writeFileSync, mkdirSync } = await import("node:fs");
  const rcDir = join(ctx.dirs.workDir, "e2e", "rc"); mkdirSync(rcDir, { recursive: true });
  const rc = join(rcDir, "bashrc"); writeFileSync(rc, "PROMPT_COMMAND=':'\nPS1='$ '\n");
  const saved = ctx.config.terminal.shell; ctx.config.terminal.shell = ["bash", "--noprofile", "--rcfile", rc];
  const t = Date.now();
  try {
    await assert.rejects(captureTerminal(spec([{ caption: "x", narration: "X.", actions: [{ run: "false" }, { wait_exit: { code: 0 } }] }]), ctx, dir("term-m6")), /PROMPT_COMMAND/);
    assert.ok(Date.now() - t < 30000);
  } finally { ctx.config.terminal.shell = saved; }
});
