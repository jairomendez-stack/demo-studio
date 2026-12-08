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

/** Planning speed-ups of long waits (design §5.6). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { planEdit } from "../../src/edit.mjs";

const steps = [
  { key: "step-01", start_s: 0, end_s: 2, floor_s: 2 },
  { key: "step-02", start_s: 2, end_s: 32, floor_s: 2.4 },
  { key: "step-03", start_s: 32, end_s: 35, floor_s: 3 },
];

test("fit_s squeezes a step to that length and shifts later steps", () => {
  const p = planEdit(steps, { "step-02": { fit_s: 3 } }, 35);
  const seg = p.segments.find((s) => s.from === 2);
  assert.equal(seg.factor, 10);
  assert.equal(p.remap(2), 2);
  assert.equal(p.remap(32), 5);
  assert.equal(p.remap(35), 8);
  assert.equal(p.remap(17), 3.5);
});

test("speedup divides the step's time", () => {
  const p = planEdit(steps, { "step-02": { speedup: 4 } }, 35);
  assert.equal(p.remap(32), 9.5);
});

test("a squeezed step shorter than its floor holds its last frame up to the floor", () => {
  const p = planEdit(steps, { "step-02": { fit_s: 1 } }, 35);
  const seg = p.segments.find((s) => s.from === 2);
  assert.equal(seg.factor, 30);
  assert.ok(Math.abs(seg.pad - 1.4) < 1e-9);
  assert.ok(Math.abs(p.remap(32) - 4.4) < 1e-9); // 2 + 1 s squeezed + 1.4 s held
});

test("no edits keeps the timeline", () => {
  const p = planEdit(steps, {}, 35);
  assert.equal(p.segments.length, 1);
  assert.equal(p.remap(20), 20);
});
