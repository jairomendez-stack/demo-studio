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
/** The CLI entry: version, help, and exit code 2 on usage errors (design §5.2). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { readFileSync } from "node:fs";

const BIN = new URL("../../bin/demo-studio.mjs", import.meta.url).pathname;
const PKG = JSON.parse(readFileSync(new URL("../../package.json", import.meta.url), "utf8"));
const cli = (...a) => spawnSync(process.execPath, [BIN, ...a], { encoding: "utf8" });

test("--version prints the package version", () => {
  const r = cli("--version");
  assert.equal(r.status, 0);
  assert.equal(r.stdout.trim(), PKG.version);
});

test("an unknown command exits 2", () => {
  const r = cli("no-such-command");
  assert.equal(r.status, 2);
});
