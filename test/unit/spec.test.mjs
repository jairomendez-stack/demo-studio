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

/** Spec loading, schemas, semantic checks and narration segments (design §5.4). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { loadSpec, checkSpec, segments } from "../../src/spec/load.mjs";
import { loadConfig } from "../../src/config.mjs";

const PROJ = new URL("../fixtures/proj/", import.meta.url).pathname;
const SPECS = join(PROJ, ".demo-studio", "specs");
const config = loadConfig(PROJ);
const load = (name) => loadSpec(join(SPECS, name), config);
const SCRATCH = new URL("../../.superpowers/test-scratch/specs/", import.meta.url).pathname;
mkdirSync(SCRATCH, { recursive: true });
const tmpSpec = (name, yaml) => { const f = join(SCRATCH, name); writeFileSync(f, yaml); return f; };

for (const name of ["web-ok.yaml", "term-ok.yaml", "mixed-ok.yaml", "pres-ok.yaml"])
  test(`fixture ${name} is valid`, () => assert.deepEqual(checkSpec(load(name)), []));

test("narration defaults come from the config", () => {
  assert.equal(load("web-ok.yaml").narration.voice, "af_bella");
});

test("a variable used before it is captured is an error naming it", () => {
  const f = tmpSpec("early.yaml", "id: e\ntype: web\ntitle: t\nsteps:\n  - { caption: a, narration: b, action: { goto: '/x/{rule_id}' } }\n");
  assert.match(checkSpec(loadSpec(f, config)).join("\n"), /rule_id/);
});

test("an unknown action for the driver is an error", () => {
  const f = tmpSpec("badact.yaml", "id: e\ntype: terminal\ntitle: t\nsteps:\n  - { caption: a, narration: b, action: { click: { css: x } } }\n");
  assert.match(checkSpec(loadSpec(f, config)).join("\n"), /click/);
});

test("beats that do not match the base narration name the slide", () => {
  const f = tmpSpec("drift.yaml", "id: d\ntype: presentation\ntitle: t\nbase: " + join(SPECS, "pres-base.yaml") +
    "\ndeck: { adapter: generated }\nsections:\n  - { slide: cover, content: { layout: title, title: x }, beats: [{ say: Welcome to the outro. }] }\n  - { slide: why, narration: There are two reasons. Here is the first. }\n");
  assert.match(checkSpec(loadSpec(f, config)).join("\n"), /cover/);
});

test("schema errors carry the path", () => {
  const f = tmpSpec("schema.yaml", "id: e\ntype: web\ntitle: t\nsteps:\n  - { caption: a, narration: b, action: { goto: '/' }, hold: 3 }\n");
  assert.throws(() => loadSpec(f, config), /\/steps\/0/);
});

test("segment keys for a feature spec", () => {
  assert.deepEqual(segments(load("web-ok.yaml")).map((s) => s.key), ["step-01", "step-02", "step-03", "outro"]);
});

test("segment keys for a presentation: plain narration is one beat", () => {
  assert.deepEqual(segments(load("pres-ok.yaml")).map((s) => s.key), ["slide-cover-b01", "slide-why-b01", "slide-why-b02"]);
});

for (const k of ["web", "terminal"])
  test(`the init template spec-${k}.yaml is valid`, () => {
    const f = new URL(`../../templates/spec-${k}.yaml`, import.meta.url).pathname;
    assert.deepEqual(checkSpec(loadSpec(f, config)), []);
  });

const webSpec = (action) => tmpSpec("web-actions.yaml", `id: e\ntype: web\ntitle: t\nsteps:\n  - { caption: a, narration: b, action: ${action} }\n`);

test("hover, upload and key are valid web actions", () => {
  for (const a of ["{ hover: { css: '#tip' } }", "{ hover: { role: button, name: Help } }",
    "{ upload: { into: { css: '#file' }, files: ['a.log', '/abs/b.log'] } }", "{ key: Escape }"]) {
    const spec = loadSpec(webSpec(a), config);
    assert.deepEqual(checkSpec(spec), [], a);
  }
});

test("hover needs a selector, upload needs into and files", () => {
  assert.throws(() => loadSpec(webSpec("{ hover: 'x' }"), config), /action\/hover/);
  assert.throws(() => loadSpec(webSpec("{ hover: { colour: red } }"), config), /action\/hover/);
  assert.throws(() => loadSpec(webSpec("{ upload: { files: ['a'] } }"), config), /upload must have required property 'into'/);
  assert.throws(() => loadSpec(webSpec("{ upload: { into: { css: '#f' } } }"), config), /upload must have required property 'files'/);
  assert.throws(() => loadSpec(webSpec("{ upload: { into: 'x', files: ['a'] } }"), config), /action\/upload\/into/);
  assert.throws(() => loadSpec(webSpec("{ upload: { into: { css: '#f' }, files: [] } }"), config), /upload\/files/);
  assert.throws(() => loadSpec(webSpec("{ key: 5 }"), config), /action\/key/);
});

test("the terminal's key and type actions keep their own shapes", () => {
  assert.deepEqual(checkSpec(load("term-ok.yaml")), []);
});
