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
 * Every source file carries the Niobium licence header (design §7.1). This test walks the source
 * folders and fails on the first file without the header's copyright line.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import { join, extname } from "node:path";

const ROOT = new URL("../../", import.meta.url).pathname;
const FIRST = readFileSync(join(ROOT, "LICENSE_HEADER"), "utf8").split("\n")[0].trim();
const DIRS = ["bin", "src", "templates", "plugin", "examples", "test"];
const EXT = new Set([".mjs", ".js", ".sh", ".py", ".css", ".html", ".yaml", ".yml", ".tmpl"]);

function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules" || name.startsWith(".") && name !== ".demo-studio") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (EXT.has(extname(name))) yield p;
  }
}

test("every source file carries the Niobium licence header", () => {
  const missing = [];
  for (const d of DIRS) if (existsSync(join(ROOT, d))) for (const f of files(join(ROOT, d)))
    if (!readFileSync(f, "utf8").includes(FIRST)) missing.push(f.slice(ROOT.length));
  assert.deepEqual(missing, []);
});
