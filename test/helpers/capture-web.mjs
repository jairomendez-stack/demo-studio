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
 * Test harness: record one web spec through the production capture stage (review M12: no parallel wiring),
 * after its narration. Returns `{steps (with each step's text), vars, record}`.
 */
import { readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { capture } from "../../src/capture/index.mjs";
import { synthesize } from "../../src/tts/index.mjs";

export async function captureWeb(spec, ctx, runDir, { log = () => {}, onPty } = {}) {
  await synthesize(spec, runDir, ctx);
  const { vars } = await capture([{ spec, runDir }], ctx, { log, onPty, keepFrames: true });
  const record = JSON.parse(readFileSync(join(runDir, "capture.json"), "utf8"));
  const steps = record.steps.map((s) => ({ ...s, text: existsSync(join(runDir, "text", `${s.key}.txt`)) ? readFileSync(join(runDir, "text", `${s.key}.txt`), "utf8") : "" }));
  return { steps, vars, record };
}
