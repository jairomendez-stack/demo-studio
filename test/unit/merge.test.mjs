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

/** Merging the frames of two recorded pages by which one is active (design §5.4 "Mixing"). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { mergeFrames } from "../../src/capture/index.mjs";

test("frames come from the active page, starting with its last frame before the switch", () => {
  const web = [{ file: "w0", t: 0 }, { file: "w1", t: 1 }, { file: "w2", t: 5 }];
  const term = [{ file: "t0", t: 0.5 }, { file: "t1", t: 3.5 }];
  const merged = mergeFrames({ web, terminal: term }, [{ from: 0, to: 3, src: "web" }, { from: 3, to: 6, src: "terminal" }]);
  assert.deepEqual(merged.map((f) => [f.file, f.t]), [["w0", 0], ["w1", 1], ["t0", 3], ["t1", 3.5]]);
});

test("a page with no frame yet at its switch is skipped until its first frame", () => {
  const merged = mergeFrames({ web: [{ file: "w0", t: 0 }], terminal: [{ file: "t0", t: 4 }] },
    [{ from: 0, to: 2, src: "web" }, { from: 2, to: 6, src: "terminal" }]);
  assert.deepEqual(merged.map((f) => f.file), ["w0", "t0"]);
});
