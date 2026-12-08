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
 * `demo-studio job <stage> --run-dir <dir>`: what a Slurm job runs (design §5.9). It reads only the run dir
 * (job-context.json, tts-request.json, film/), never the project, which a compute node may not see.
 */
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { contextFromRun } from "./context.mjs";
import { runTts } from "./tts/index.mjs";
import { render } from "./render.mjs";
import { doctor } from "./doctor.mjs";
import { CliError } from "./cli.mjs";

export async function runJob(stage, runDir) {
  const ctx = contextFromRun(runDir);
  if (stage === "tts") return runTts(JSON.parse(readFileSync(join(runDir, "tts-request.json"), "utf8")), runDir, ctx);
  if (stage === "render") return render(runDir, ctx);
  if (stage === "doctor") { const r = await doctor(ctx); console.log(JSON.stringify(r)); return r; }
  throw new CliError(`unknown job stage ${stage}`, 2);
}

export function register(program) {
  program.command("job", { hidden: true }).argument("<stage>").requiredOption("--run-dir <dir>")
    .description("run one stage inside a Slurm job (internal)")
    .action(async (stage, opts) => { await runJob(stage, resolve(opts.runDir)); });
}
