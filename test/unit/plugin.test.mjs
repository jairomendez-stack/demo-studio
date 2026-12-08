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

/** The Claude Code plugin: manifests, skill frontmatter, and skills that call only real CLI commands (design §5.8). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { join } from "node:path";
import { buildProgram } from "../../src/cli.mjs";

const ROOT = new URL("../../", import.meta.url).pathname;
const SKILLS = join(ROOT, "plugin", "skills");

test("the marketplace and the plugin manifest name the plugin demo-studio", () => {
  const market = JSON.parse(readFileSync(join(ROOT, ".claude-plugin", "marketplace.json"), "utf8"));
  const entry = market.plugins.find((p) => p.name === "demo-studio");
  assert.ok(entry);
  assert.ok(existsSync(join(ROOT, entry.source, ".claude-plugin", "plugin.json")));
  assert.equal(JSON.parse(readFileSync(join(ROOT, "plugin", ".claude-plugin", "plugin.json"), "utf8")).name, "demo-studio");
});

test("there are the four skills of the design, each with name and description", () => {
  assert.deepEqual(readdirSync(SKILLS).sort(), ["demo-feature", "demo-init", "demo-presentation", "demo-update"]);
  for (const s of readdirSync(SKILLS)) {
    const md = readFileSync(join(SKILLS, s, "SKILL.md"), "utf8");
    const fm = md.match(/^---\n([\s\S]*?)\n---/)?.[1] ?? "";
    assert.match(fm, new RegExp(`^name: ${s}$`, "m"), s);
    assert.match(fm, /^description: .{40,}/m, s);
  }
});

test("every demo-studio command a skill mentions exists", async () => {
  const commands = new Set((await buildProgram()).commands.map((c) => c.name()));
  for (const s of readdirSync(SKILLS)) {
    const md = readFileSync(join(SKILLS, s, "SKILL.md"), "utf8");
    for (const m of md.matchAll(/demo-studio ([a-z-]+)/g)) assert.ok(commands.has(m[1]), `${s}: demo-studio ${m[1]}`);
  }
});

test("skills require approved narration before run, keep secrets out of specs, and respect the gate", () => {
  for (const s of ["demo-feature", "demo-presentation", "demo-update"]) {
    const md = readFileSync(join(SKILLS, s, "SKILL.md"), "utf8");
    assert.match(md, /approv/i, s);
    assert.match(md, /secret/i, s);
  }
  assert.match(readFileSync(join(SKILLS, "demo-init", "SKILL.md"), "utf8"), /kind: other|user_permission_granted/);
});

test("I9: skills call demo-studio directly, never through npx (which would fetch from the public registry)", () => {
  for (const s of readdirSync(SKILLS)) assert.ok(!/npx\s+demo-studio/.test(readFileSync(join(SKILLS, s, "SKILL.md"), "utf8")), s);
});
