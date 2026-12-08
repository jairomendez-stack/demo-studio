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
 * The three examples through `run`, locally (design §8 "Done means"): each gives video.mp4 and a PASS
 * qa-report.md, and nothing new appears under /tmp or $HOME (design §7.2).
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, readFileSync, rmSync, writeFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { serve } from "../helpers/serve.mjs";
import { runPipeline } from "../../src/run.mjs";
import { resolveDirs } from "../../src/sys.mjs";

const EX = new URL("../../examples/", import.meta.url).pathname;
const SCRATCH = join(resolveDirs({}).workDir, "e2e", "examples");
let srv, marker;
const HOME = process.env.HOME;

before(async () => {
  rmSync(SCRATCH, { recursive: true, force: true }); mkdirSync(SCRATCH, { recursive: true });
  cpSync(EX, SCRATCH, { recursive: true });
  srv = await serve(join(SCRATCH, "web-fixture"));
  for (const p of ["web-fixture", "presentation"]) {
    const f = join(SCRATCH, p, ".demo-studio", "config.yaml");
    writeFileSync(f, readFileSync(f, "utf8").replace("http://127.0.0.1:8080", srv.url));
  }
  marker = join(SCRATCH, ".marker"); writeFileSync(marker, "");
});
after(() => srv.close());

const pass = (p, id) => {
  const out = join(SCRATCH, p, ".demo-studio", "out", id);
  assert.ok(existsSync(join(out, "video.mp4")));
  assert.match(readFileSync(join(out, "qa-report.md"), "utf8"), /Result: \*\*PASS\*\*/);
  assert.ok(JSON.parse(readFileSync(join(out, "meta.json"), "utf8")).spec_sha256);
};
const quiet = () => {};

test("web example", async () => {
  await runPipeline(join(SCRATCH, "web-fixture", ".demo-studio", "specs", "add-item.yaml"), { local: true, log: quiet });
  pass("web-fixture", "add-item");
});

test("terminal example, with its 30 s wait fast-forwarded", async () => {
  await runPipeline(join(SCRATCH, "terminal-hello", ".demo-studio", "specs", "hello.yaml"), { local: true, log: quiet });
  pass("terminal-hello", "hello");
});

test("presentation example: generated slides, a web demo and a terminal demo, plus slides.pdf", async () => {
  await runPipeline(join(SCRATCH, "presentation", ".demo-studio", "specs", "intro.yaml"), { local: true, log: quiet });
  pass("presentation", "intro");
  assert.ok(existsSync(join(SCRATCH, "presentation", ".demo-studio", "out", "intro", "slides.pdf")));
});

test("nothing new was written under /tmp or $HOME", () => {
  const find = (root, extra) => spawnSync("find", [root, "-maxdepth", "4", ...extra, "-newer", marker, "-print"], { encoding: "utf8" }).stdout.trim().split("\n").filter(Boolean);
  const tmp = find("/tmp", ["-user", process.env.USER, "-not", "-path", "/tmp/claude-*"]);
  // Excluded: the checkout, Claude Code's own state, VS Code's server, and two desktop-session daemons unrelated to this tool.
  const home = find(HOME, ["-not", "-path", `${HOME}/code*`, "-not", "-path", `${HOME}/.claude*`, "-not", "-path", HOME,
    "-not", "-path", `${HOME}/.vscode-server*`, "-not", "-path", `${HOME}/.local/state/wireplumber*`, "-not", "-path", `${HOME}/.local/state/herdr-core*`, "-not", "-path", `${HOME}/.local/state`, "-not", "-path", `${HOME}/.local`]);
  assert.deepEqual({ tmp, home }, { tmp: [], home: [] });
});
