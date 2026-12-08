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

/** `doctor` checks and the Python finder used by `setup` (design §5.2). Probes are injected. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { doctor, findPython } from "../../src/doctor.mjs";

const dirs = { installDir: "/share/basingse/scratch/ana/demo-studio/install", workDir: "/opt/ana/demo-studio", tmpDir: "/opt/ana/demo-studio/tmp", runsDir: "/share/x", cluster: true };
const good = {
  chrome: async () => "/usr/bin/google-chrome",
  nodeVersion: () => "v26.12.1",
  pythons: async () => [{ path: "/usr/bin/python3.12", version: [3, 12] }],
  venvKokoro: async () => true,
  model: () => true,
  ffmpegEncoders: async () => "libx264 ... aac ...",
  nodePty: async () => true,
  asset: () => true,
  browser: () => true,
  writable: () => true,
};
const ctx = { dirs, config: {} };
const check = (r, name) => r.checks.find((c) => c.name === name);

test("all good is ok", async () => {
  const r = await doctor(ctx, good);
  assert.equal(r.ok, true, JSON.stringify(r.checks.filter((c) => !c.ok)));
});

test("missing ffmpeg encoders fail with a fix", async () => {
  const r = await doctor(ctx, { ...good, ffmpegEncoders: async () => "" });
  assert.equal(r.ok, false);
  assert.equal(check(r, "ffmpeg").ok, false);
  assert.ok(check(r, "ffmpeg").fix);
});

test("only Python 3.9 fails and the fix names 3.10", async () => {
  const r = await doctor(ctx, { ...good, pythons: async () => [{ path: "/usr/bin/python3", version: [3, 9] }] });
  assert.equal(check(r, "python").ok, false);
  assert.match(check(r, "python").fix, /3\.10/);
});

test("an install dir off /share on the cluster fails", async () => {
  const r = await doctor({ ...ctx, dirs: { ...dirs, installDir: "/opt/ana/x" } }, good);
  assert.equal(check(r, "install dir").ok, false);
});

test("findPython prefers the newest version >= 3.10", async () => {
  const p = await findPython(async () => [{ path: "/usr/bin/python3", version: [3, 9] }, { path: "/usr/bin/python3.11", version: [3, 11] }, { path: "/usr/bin/python3.12", version: [3, 12] }]);
  assert.equal(p, "/usr/bin/python3.12");
  assert.equal(await findPython(async () => [{ path: "/usr/bin/python3", version: [3, 9] }]), null);
});

test("the model check looks in the shared install", async () => {
  let asked;
  await doctor(ctx, { ...good, model: (dir) => { asked = dir; return true; } });
  assert.equal(asked, `${dirs.installDir}/models/kokoro`);
});
