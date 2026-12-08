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
 * Executors (design §5.9): where a heavy stage (tts, render) runs. `local` runs it here, under the CPU limit;
 * `slurm` submits it as a job running the shared copy of the tool (`<installDir>/app`, made by setup) on the
 * run dir alone. `auto` picks slurm when `sbatch` is on PATH.
 */
import { run } from "../sys.mjs";
import { writeJobContext } from "../context.mjs";
import { appCli } from "../setup.mjs";
import { jobScript, submitAndWait, checkSubmitDir, resolvePartition, userGroups } from "./slurm.mjs";

export const HEAVY = new Set(["tts", "render"]);

/** Whether a command exists (slurm-wait-job only after `module load slurm-eda`). */
const realHas = (cmd) => run("bash", ["-lc", `module load slurm-eda >/dev/null 2>&1; command -v ${cmd}`]).then(() => true, () => false);

/** `auto` means Slurm only when both sbatch and slurm-wait-job are available (review M7). */
export async function executorKind(config, { has = realHas } = {}) {
  if (config.executor !== "auto") return config.executor;
  return (await has("sbatch")) && (await has("slurm-wait-job")) ? "slurm" : "local";
}

/** Run a heavy `stage`: `inProcess()` here when local, else a Slurm job on the run dir (prepared by the caller). */
export async function runHeavy(stage, { runDir, ctx, local, log = console.log }, inProcess) {
  const kind = local ? "local" : await executorKind(ctx.config);
  if (kind === "local" || !HEAVY.has(stage)) return inProcess();
  checkSubmitDir(runDir, ctx.dirs.cluster);
  writeJobContext(ctx, runDir);
  const slurm = { ...ctx.config.slurm, partition: resolvePartition(ctx.config.slurm.partition, await userGroups()) };
  await submitAndWait(jobScript({ stage, runDir, slurm, node: process.execPath, cli: appCli(ctx) }), runDir, { log, label: `${stage}-${Date.now()}` });
}
