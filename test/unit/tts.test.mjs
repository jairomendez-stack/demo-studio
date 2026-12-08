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

/** Narration: cache keys, the mastering chain, tool paths (design §5.7, spike stage 3). */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { cacheKey } from "../../src/tts/index.mjs";
import { masterChain, DEFAULT_CHAIN } from "../../src/tts/master.mjs";
import { toolPath } from "../../src/sys.mjs";

test("cacheKey is stable and 16 hex characters", () => {
  assert.equal(cacheKey("Hello.", "af_bella", 0.95, "kokoro-v1.0"), cacheKey("Hello.", "af_bella", 0.95, "kokoro-v1.0"));
  assert.match(cacheKey("Hello.", "af_bella", 0.95, "kokoro-v1.0"), /^[0-9a-f]{16}$/);
});

test("cacheKey changes with every input", () => {
  const k = cacheKey("Hello.", "af_bella", 0.95, "kokoro-v1.0");
  for (const other of [["Hello!", "af_bella", 0.95, "kokoro-v1.0"], ["Hello.", "af_heart", 0.95, "kokoro-v1.0"],
    ["Hello.", "af_bella", 1, "kokoro-v1.0"], ["Hello.", "af_bella", 0.95, "kokoro-v1.1"]])
    assert.notEqual(cacheKey(...other), k);
});

test("cache key handles unicode", () => {
  assert.match(cacheKey("naïve – “quotes” 日本", "af_bella", 0.95, "kokoro-v1.0"), /^[0-9a-f]{16}$/);
});

test("the default master chain ends with a true-peak limiter", () => {
  assert.equal(masterChain("default"), DEFAULT_CHAIN);
  assert.match(DEFAULT_CHAIN, /loudnorm=I=-16/);
  assert.match(DEFAULT_CHAIN, /,alimiter=limit=0\.7:level=false$/);
});

test("master null or none means no mastering, a custom chain passes through", () => {
  assert.equal(masterChain(null), null);
  assert.equal(masterChain("none"), null);
  assert.equal(masterChain("volume=2"), "volume=2");
});

test("toolPath finds the bundled ffmpeg, ffprobe and hyperframes", () => {
  for (const t of ["ffmpeg", "ffprobe", "hyperframes"]) assert.ok(existsSync(toolPath(t)), t);
});

test("a TTS request holds everything the job needs, without the project", async () => {
  const { ttsRequest } = await import("../../src/tts/index.mjs");
  const r = ttsRequest({ type: "web", steps: [{ caption: "a", narration: "One." }], outro: { caption: "o", narration: "Bye." }, narration: { voice: "af_bella", speed: 0.95, master: "default" } });
  assert.deepEqual(r.segments.map((s) => [s.key, s.narration]), [["step-01", "One."], ["outro", "Bye."]]);
  assert.equal(r.voice, "af_bella");
  assert.match(r.master, /alimiter/);
});

test("I5: a synthesis that fails half-way leaves nothing in the cache", async () => {
  const { cachedSynth } = await import("../../src/tts/index.mjs");
  const { mkdirSync, writeFileSync, existsSync, rmSync } = await import("node:fs");
  const dir = new URL("../../.superpowers/test-scratch/ttscache/", import.meta.url).pathname; mkdirSync(dir, { recursive: true });
  const target = `${dir}k.wav`;
  rmSync(target, { force: true }); // a previous run's file would make cachedSynth return early
  await assert.rejects(cachedSynth(target, async (out) => { writeFileSync(out, "partial"); throw new Error("killed"); }), /killed/);
  assert.equal(existsSync(target), false);
  await cachedSynth(target, async (out) => { writeFileSync(out, "whole"); });
  assert.equal(existsSync(target), true);
});
