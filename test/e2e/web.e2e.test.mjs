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

/** The web driver and login methods against the example app (design §5.4, §5.3 login, §7 gate). */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { readdirSync as rd, rmSync, existsSync, readFileSync, readdirSync, writeFileSync, mkdirSync, chmodSync, statSync } from "node:fs";
import { join } from "node:path";
import { serve } from "../helpers/serve.mjs";
import { captureWeb } from "../helpers/capture-web.mjs";
import { makeContext } from "../../src/context.mjs";
import { loadSpec } from "../../src/spec/load.mjs";
import { probeDuration } from "../../src/sys.mjs";

const EX = new URL("../../examples/web-fixture/", import.meta.url).pathname;
let srv, ctx;
before(async () => { srv = await serve(EX); ctx = makeContext(EX); ctx.config.web.base_url = srv.url; ctx.config.web.allowed_urls = [`${srv.url}/**`]; });
after(() => srv.close());
const runDir = (n) => join(ctx.dirs.workDir, "e2e", n);
const spec = () => loadSpec(join(EX, ".demo-studio", "specs", "add-item.yaml"), ctx.config);

test("the example spec records at 1920x1080 and holds every step to its floor", async () => {
  const dir = runDir("web-ok");
  const { steps, vars } = await captureWeb(spec(), ctx, dir);
  assert.ok(existsSync(join(dir, "capture.mp4")));
  assert.equal(vars.item_id, "42");
  for (const s of steps) assert.ok(s.end_s - s.start_s >= s.floor_s - 0.02, `${s.key} ${s.end_s - s.start_s} < ${s.floor_s}`);
  assert.ok(await probeDuration(join(dir, "capture.mp4")) > steps.at(-1).end_s - 0.5);
});

test("navigation outside allowed_urls fails the step and names the URL", async () => {
  const s = spec(); s.steps = [{ caption: "out", narration: "Out.", action: { goto: "http://127.0.0.1:9/elsewhere" } }]; delete s.outro;
  await assert.rejects(captureWeb(s, ctx, runDir("web-out")), /127\.0\.0\.1:9\/elsewhere/);
});

function scriptFile(name, body) {
  const d = join(ctx.dirs.workDir, "e2e", "scripts"); mkdirSync(d, { recursive: true });
  const f = join(d, name); writeFileSync(f, `#!/bin/sh\n${body}\n`); chmodSync(f, 0o755); return f;
}

test("link_command failure does not leak output", async () => {
  ctx.config.web.login = { method: "link_command", command: [scriptFile("fail.sh", "echo SECRET123; echo SECRET456 >&2; exit 1")] };
  const logs = [];
  await assert.rejects(captureWeb(spec(), ctx, runDir("web-loginfail"), { log: (l) => logs.push(l) }),
    (e) => !/SECRET/.test(e.message) && /fail\.sh/.test(e.message));
  assert.ok(!logs.join("\n").includes("SECRET"));
  ctx.config.web.login = { method: "none" };
});

test("a link_command URL never reaches logs or capture files", async () => {
  ctx.config.web.login = { method: "link_command", command: [scriptFile("ok.sh", `echo "${srv.url}/index.html?token=tok-abc123"`)] };
  const logs = []; const dir = runDir("web-loginok");
  await captureWeb(spec(), ctx, dir, { log: (l) => logs.push(l) });
  assert.ok(!logs.join("\n").includes("abc123"));
  assert.ok(!readFileSync(join(dir, "capture.json"), "utf8").includes("abc123"));
  assert.ok(!readdirSync(dir).some((f) => f.includes("login")), "the link file is deleted");
  ctx.config.web.login = { method: "none" };
});

test("frames are recorded at full resolution (1920 wide), not upscaled", async () => {
  const { run } = await import("../../src/sys.mjs");
  const rec = JSON.parse((await import("node:fs")).readFileSync(join(ctx.dirs.workDir, "e2e", "web-ok", "capture.json"), "utf8"));
  const frames = join(rec.frames_dir, rd(rec.frames_dir)[0]);
  const f = join(frames, rd(frames).sort()[2]);
  const r = await run(new URL("../../node_modules/ffprobe-static/bin/linux/x64/ffprobe", import.meta.url).pathname, ["-v", "error", "-show_entries", "stream=width", "-of", "csv=p=0", f]);
  assert.equal(r.stdout.trim(), "1920");
});

test("I6: a failure after opening the login link never shows the link", async () => {
  ctx.config.web.login = { method: "link_command", command: [scriptFile("ok2.sh", `echo "${srv.url}/index.html?token=tok-zzz999"`)], then_click: { css: "#no-such-button" } };
  await assert.rejects(captureWeb(spec(), ctx, runDir("web-i6")), (e) => !e.message.includes("zzz999") && /login/i.test(e.message));
  ctx.config.web.login = { method: "none" };
});

test("M4: a popup to an outside URL is blocked too and fails the step", async () => {
  const s = spec(); s.steps = [{ caption: "pop", narration: "Pop.", actions: [{ goto: "/index.html" }, { click: { css: "#popout" } }, { wait: 1 }] }]; delete s.outro;
  await assert.rejects(captureWeb(s, ctx, runDir("web-popup")), /example\.com/);
});

test("M3: a login command that never finishes times out", async () => {
  ctx.config.web.login = { method: "link_command", command: [scriptFile("slow.sh", "sleep 60")], timeout_s: 2 };
  const t = Date.now();
  await assert.rejects(captureWeb(spec(), ctx, runDir("web-slowlogin")), /slow\.sh/);
  assert.ok(Date.now() - t < 20000, `${(Date.now() - t) / 1000} s`);
  ctx.config.web.login = { method: "none" };
});

const webSteps = (steps) => { const s = spec(); s.steps = steps; delete s.outro; return s; };
const step = (caption, actions, expect) => ({ caption, narration: `${caption}.`, actions, ...(expect ? { expect } : {}), settle_s: 0.2 });

test("hover shows a CSS tooltip, upload fills a hidden file input, key Escape closes a panel", async () => {
  const s = webSteps([
    step("Open", [{ goto: "/index.html" }]),
    step("Tooltip", [{ hover: { css: "#tip" } }], { text: "The rule id is stable across edits." }),
    step("Upload", [{ upload: { into: { css: "#file" }, files: ["sample-upload.log"] } }], { text: "Chosen: sample-upload.log" }),
    step("Help", [{ click: { role: "button", name: "Help" } }], { text: "Help open" }),
    step("Escape", [{ key: "Escape" }], { text: "Help closed" }),
  ]);
  const { steps } = await captureWeb(s, ctx, runDir("web-new-actions"));
  assert.match(steps[1].text, /stable across edits/);
  assert.match(steps[2].text, /Chosen: sample-upload\.log/);
  assert.match(steps[4].text, /Help closed/);
});

test("save writes a page value to a private file and nowhere else", async () => {
  const dest = join(ctx.dirs.workDir, "e2e", "save-secret", "nested", "token");
  rmSync(join(ctx.dirs.workDir, "e2e", "save-secret"), { recursive: true, force: true });
  const s = webSteps([
    step("Open", [{ goto: "/index.html" }]),
    step("Show", [{ save: { from: { css: "#token" }, file: dest } }, { save: { from: { css: "#token-input" }, file: `${dest}-input` } }], { text: "tok_TEST123" }),
  ]);
  const dir = runDir("web-save");
  const logs = [];
  const { steps, record } = await captureWeb(s, ctx, dir, { log: (l) => logs.push(l) });
  assert.equal(readFileSync(dest, "utf8"), "tok_TEST123");
  assert.equal(readFileSync(`${dest}-input`, "utf8"), "tok_TEST123");
  assert.equal(statSync(dest).mode & 0o777, 0o600);
  assert.equal(statSync(join(dest, "..")).mode & 0o777, 0o700);
  assert.deepEqual(steps[1].saved, [dest, `${dest}-input`]);
  assert.ok(!logs.join("\n").includes("tok_TEST123"));
  const leaks = [];
  const walk = (d) => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else if (/\.(json|txt|md|log|yaml)$/.test(e.name) && readFileSync(p, "utf8").includes("tok_TEST123")) leaks.push(p); } };
  walk(dir);
  assert.deepEqual(leaks, []);
  assert.ok(!JSON.stringify(record).includes("tok_TEST123") && !/"length"/.test(JSON.stringify(record)));
  assert.match(steps[1].text, /\[saved\]/);
  // Saving again replaces the file and keeps it private.
  chmodSync(dest, 0o644);
  await captureWeb(s, ctx, dir);
  assert.equal(statSync(dest).mode & 0o777, 0o600);
});

test("save fails clearly on an empty element and never names a value", async () => {
  const s = webSteps([step("Open", [{ goto: "/index.html" }]), step("Save", [{ save: { from: { css: "#item" }, file: join(ctx.dirs.workDir, "e2e", "save-empty") } }])]);
  await assert.rejects(captureWeb(s, ctx, runDir("web-save-empty")), /save: .*#item.* is empty/);
});

test("the tooltip is not there without a hover", async () => {
  const s = webSteps([step("Open", [{ goto: "/index.html" }], { css: "#tip" })]);
  const { steps } = await captureWeb(s, ctx, runDir("web-no-hover"));
  assert.doesNotMatch(steps[0].text, /stable across edits/);
});

test("upload of a missing file fails before capture starts", async () => {
  const s = webSteps([step("Open", [{ goto: "/index.html" }]), step("Upload", [{ upload: { into: { css: "#file" }, files: ["no-such.log"] } }])]);
  const dir = runDir("web-upload-missing"); rmSync(dir, { recursive: true, force: true });
  await assert.rejects(captureWeb(s, ctx, dir), /upload: no such file: .*no-such\.log/);
  assert.ok(!existsSync(join(dir, "capture.mp4")) && !existsSync(join(dir, "capture.json")));
});
