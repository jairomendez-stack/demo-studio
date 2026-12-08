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

/** Real Kokoro synthesis: determinism and durations. Skips until `demo-studio setup` has installed the venv. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { join } from "node:path";
import { makeContext } from "../../src/context.mjs";
import { speak } from "../../src/tts/kokoro.mjs";

const PROJ = new URL("../fixtures/proj/", import.meta.url).pathname;
const ctx = makeContext(PROJ);
const ready = existsSync(join(ctx.dirs.installDir, "venv", "bin", "python"));

test("the same line twice gives byte-identical audio", { skip: !ready && "no venv yet: run demo-studio setup" }, async () => {
  const dir = join(ctx.dirs.workDir, "e2e-tts"); mkdirSync(dir, { recursive: true });
  const a = join(dir, "a.wav"), b = join(dir, "b.wav");
  await speak("Demo Studio speaks.", { voice: "af_bella", speed: 0.95 }, a, ctx);
  await speak("Demo Studio speaks.", { voice: "af_bella", speed: 0.95 }, b, ctx);
  const h = (f) => createHash("sha256").update(readFileSync(f)).digest("hex");
  assert.equal(h(a), h(b));
});
