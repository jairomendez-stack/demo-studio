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

/** Key names for the terminal `key` action. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { keyCode } from "../../src/capture/terminal/driver.mjs";

test("key names map to terminal input", () => {
  assert.equal(keyCode("Enter"), "\r");
  assert.equal(keyCode("Ctrl+C"), "\x03");
  assert.equal(keyCode("Ctrl+D"), "\x04");
  assert.equal(keyCode("Tab"), "\t");
  assert.equal(keyCode("Up"), "\x1b[A");
  assert.equal(keyCode("Down"), "\x1b[B");
  assert.equal(keyCode("Escape"), "\x1b");
  assert.throws(() => keyCode("Hyper+Q"), /Hyper\+Q/);
});

test("web key names map to Playwright's", async () => {
  const { playwrightKey } = await import("../../src/capture/web.mjs");
  assert.equal(playwrightKey("Enter"), "Enter");
  assert.equal(playwrightKey("Up"), "ArrowUp");
  assert.equal(playwrightKey("Down"), "ArrowDown");
  assert.equal(playwrightKey("Ctrl+A"), "Control+A");
  assert.equal(playwrightKey("PageDown"), "PageDown");
  assert.equal(playwrightKey("Escape"), "Escape");
});
