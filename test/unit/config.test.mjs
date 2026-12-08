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

/** Config loading, defaults, validation, the environment gate and `init` (design §5.3). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { loadConfig, checkGate, urlAllowed } from "../../src/config.mjs";

const SCRATCH = new URL("../../.superpowers/test-scratch/", import.meta.url).pathname; // never /tmp
mkdirSync(SCRATCH, { recursive: true });
const BIN = new URL("../../bin/demo-studio.mjs", import.meta.url).pathname;
function project(yaml) {
  const dir = mkdtempSync(join(SCRATCH, "proj-"));
  if (yaml !== undefined) { mkdirSync(join(dir, ".demo-studio")); writeFileSync(join(dir, ".demo-studio", "config.yaml"), yaml); }
  return dir;
}

test("defaults are applied", () => {
  const c = loadConfig(project("version: 1\n"));
  assert.equal(c.narration.voice, "af_bella");
  assert.equal(c.narration.speed, 0.95);
  assert.equal(c.executor, "auto");
  assert.equal(c.slurm.cpus, 16);
  assert.equal(c.environment.kind, "testing");
});

test("kind other without permission is refused with exit code 3", () => {
  const c = loadConfig(project("version: 1\nenvironment: { name: prod, kind: other }\n"));
  assert.throws(() => checkGate(c), (e) => e.code === 3);
});

test("kind other with permission passes", () => {
  const c = loadConfig(project("version: 1\nenvironment: { name: prod, kind: other, user_permission_granted: true }\n"));
  assert.doesNotThrow(() => checkGate(c));
});

test("an unknown key is reported with its path", () => {
  assert.throws(() => loadConfig(project("version: 1\nweb: { basee_url: x }\n")), /\/web/);
});

test("a missing config says to run init", () => {
  assert.throws(() => loadConfig(project()), /demo-studio init/);
});

test("urlAllowed matches allowed_urls globs", () => {
  const c = loadConfig(project("version: 1\nweb: { base_url: 'http://127.0.0.1:8771', allowed_urls: ['http://127.0.0.1:8771/**'] }\n"));
  assert.equal(urlAllowed(c, "http://127.0.0.1:8771/waivers"), true);
  assert.equal(urlAllowed(c, "http://127.0.0.1:8770/"), false);
});

test("checkGate refuses a URL outside allowed_urls", () => {
  const c = loadConfig(project("version: 1\nweb: { base_url: 'http://127.0.0.1:8771', allowed_urls: ['http://127.0.0.1:8771/**'] }\n"));
  assert.throws(() => checkGate(c, { url: "http://127.0.0.1:8770/" }), (e) => e.code === 3);
});

test("init writes config and examples once, never overwrites", () => {
  const dir = project();
  assert.equal(spawnSync(process.execPath, [BIN, "init", dir]).status, 0);
  const f = join(dir, ".demo-studio", "config.yaml");
  assert.ok(existsSync(f));
  assert.ok(existsSync(join(dir, ".demo-studio", "specs", "example-web.yaml")));
  assert.doesNotThrow(() => loadConfig(dir)); // the template itself parses and validates
  writeFileSync(f, "version: 1 # mine\n");
  assert.equal(spawnSync(process.execPath, [BIN, "init", dir]).status, 1);
  assert.equal(readFileSync(f, "utf8"), "version: 1 # mine\n");
  assert.doesNotThrow(() => loadConfig(dir));
});
