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

/** Frame timing, the timing rule and the driver-independent step runner (design §5.4, spike capture.mjs). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { concatList } from "../../src/capture/recorder.mjs";
import { floorFor, runSteps, fill } from "../../src/capture/runner.mjs";

test("concatList: each frame lasts until the next, the start is padded", () => {
  const frames = [{ file: "a.jpg", t: 10.5 }, { file: "b.jpg", t: 11 }, { file: "c.jpg", t: 13 }];
  const { list, offset } = concatList(frames, 10, 14);
  assert.equal(offset, 0.5);
  const durs = [...list.matchAll(/duration ([\d.]+)/g)].map((m) => Number(m[1]));
  assert.deepEqual(durs, [0.5, 2, 1]);
  assert.ok(Math.abs(durs.reduce((a, b) => a + b, 0) + offset - 4) < 1e-9);
  assert.match(list, /file 'c\.jpg'\n$/); // concat repeats the last file so its duration is honoured
});

test("concatList quotes file names with a quote", () => {
  const { list } = concatList([{ file: "/x/it's.jpg", t: 0 }], 0, 1);
  assert.match(list, /file '\/x\/it'\\''s\.jpg'/);
});

test("floorFor: narration plus 0.4 s, or hold_min_s when longer", () => {
  assert.equal(floorFor({}, 2), 2.4);
  assert.equal(floorFor({ hold_min_s: 4 }, 2), 4);
  assert.equal(floorFor({ hold_min_s: 1 }, 2), 2.4);
});

function fakeWorld() {
  let t = 100;
  const clock = { now: () => t, sleep: async (ms) => { t += ms / 1000; } };
  const acted = [];
  const driver = {
    act: async (a) => { acted.push(a); if (a.slow) t += a.slow; },
    expect: async () => {},
    text: async () => "Item 42 added",
  };
  return { clock, driver, acted, now: () => t };
}

test("a short step is held to its floor; a long one is not padded", async () => {
  const w = fakeWorld();
  const spec = { type: "web", steps: [
    { caption: "a", narration: "x", action: { slow: 0 } },
    { caption: "b", narration: "y", action: { slow: 5 } },
  ] };
  const timing = { segments: [{ key: "step-01", duration_s: 2 }, { key: "step-02", duration_s: 1 }] };
  const steps = await runSteps({ spec, timing, drivers: { web: w.driver }, vars: {}, clock: w.clock, t0: 100 });
  const on = (s) => +(s.end_s - s.start_s).toFixed(3);
  assert.equal(on(steps[0]), 2.4);
  // I8: 0.3 s lead + 5 s action > 1.4 s floor, then the result stays 1 s (settle) before the next step
  assert.equal(on(steps[1]), 6.3);
});

test("capture stores the regex group and fills later actions", async () => {
  const w = fakeWorld();
  const spec = { type: "web", steps: [
    { caption: "a", narration: "x", action: { goto: "/" }, capture: { item_id: "/Item (\\d+) added/" } },
    { caption: "b", narration: "y", action: { goto: "/items/{item_id}" } },
  ] };
  const timing = { segments: [{ key: "step-01", duration_s: 1 }, { key: "step-02", duration_s: 1 }] };
  const vars = {};
  await runSteps({ spec, timing, drivers: { web: w.driver }, vars, clock: w.clock, t0: 100 });
  assert.equal(vars.item_id, "42");
  assert.deepEqual(w.acted[1], { goto: "/items/42" });
});

test("use: switches the driver for one step", async () => {
  const w = fakeWorld(); const t = fakeWorld();
  const spec = { type: "web", steps: [
    { caption: "a", narration: "x", action: { goto: "/" } },
    { caption: "b", narration: "y", use: "terminal", action: { run: "ls" } },
  ] };
  const timing = { segments: [{ key: "step-01", duration_s: 1 }, { key: "step-02", duration_s: 1 }] };
  await runSteps({ spec, timing, drivers: { web: w.driver, terminal: t.driver }, vars: {}, clock: w.clock, t0: 100 });
  assert.deepEqual(t.acted, [{ run: "ls" }]);
});

test("fill throws on an unknown variable", () => {
  assert.equal(fill("/a/{x}", { x: "1" }), "/a/1");
  assert.throws(() => fill("/a/{missing}", {}), /missing/);
});
