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
 * The Slurm runner (design §5.9; cluster rules 1 and 3). A heavy stage becomes a job: submitted with
 * `sbatch` from its run dir on /share (never from /opt, which is per node), working in node-local
 * `/opt/$USER/demo-studio_$SLURM_JOB_ID` (the Epilog wipes it), writing its outputs into the run dir on /share,
 * and waited for with `slurm-wait-job`, which reads the job-event feed (never a squeue/sacct poll loop).
 */
import { mkdirSync, writeFileSync, readFileSync, existsSync } from "node:fs";
import { join } from "node:path";
import { run as sysRun } from "../sys.mjs";
import { CliError } from "../cli.mjs";

const q = (s) => `'${String(s).replace(/'/g, "'\\''")}'`;

/**
 * `slurm.partition: auto` follows the cluster's routing (the EDA wrappers do the same from `id -Gn`): members
 * of `niobium` use `batch`; contractor groups use the `batch-contr` overlay (raw sbatch is never rerouted).
 */
export function resolvePartition(partition, groups) {
  if (partition !== "auto") return partition;
  return groups.includes("niobium") || !groups.some((g) => g.startsWith("contractor_")) ? "batch" : "batch-contr";
}

/** The user's groups (`id -Gn`). */
export async function userGroups() {
  return (await sysRun("id", ["-Gn"])).stdout.trim().split(/\s+/);
}

/** On the cluster the run dir must be on /share: the job may start on any node. */
export function checkSubmitDir(runDir, cluster) {
  if (cluster && !runDir.startsWith("/share/")) throw new CliError(`run dir ${runDir} is not on /share; a Slurm job could not see it (set runs_dir)`);
}

/** The sbatch script for one stage. */
export function jobScript({ stage, runDir, slurm, node, cli }) {
  const time = slurm.time?.[stage] ?? slurm.time?.render ?? "02:00:00";
  return [
    "#!/bin/bash",
    `#SBATCH --job-name=demo-studio-${stage}`,
    `#SBATCH --partition=${slurm.partition}`,
    `#SBATCH --cpus-per-task=${slurm.cpus}`,
    `#SBATCH --mem=${slurm.mem}`,
    `#SBATCH --time=${time}`,
    `#SBATCH --chdir=${q(runDir)}`,
    `#SBATCH --output=${q(join(runDir, "jobs", `${stage}_%j.log`))}`,
    ...(slurm.extra ?? []).map((x) => `#SBATCH ${x}`),
    "set -euo pipefail",
    'work="/opt/$USER/demo-studio_$SLURM_JOB_ID"',
    'mkdir -p "$work/tmp" && cd "$work"',
    'export DEMO_STUDIO_WORK_DIR="$work" TMPDIR="$work/tmp"',
    `echo "demo-studio ${stage} on $(hostname) in $work"`,
    // The shared copy of the tool runs the stage from what the run dir holds (never the project, which may not
    // be visible on this node); outputs go into the run dir on /share, only temp files stay in $work.
    `${q(node)} ${q(cli)} job ${stage} --run-dir ${q(runDir)}`,
    "",
  ].join("\n");
}

/** Submit a script from `runDir` and wait for it. Resolves when the job COMPLETED; throws otherwise. */
export async function submitAndWait(script, runDir, { log = console.log, label = "job", run = sysRun } = {}) {
  mkdirSync(join(runDir, "jobs"), { recursive: true });
  const file = join(runDir, "jobs", `${label}.sbatch`);
  writeFileSync(file, script, { mode: 0o644 });
  const { stdout } = await run("sbatch", ["--parsable", file], { cwd: runDir });
  const id = stdout.trim().split(";")[0];
  log(`${label}: Slurm job ${id} submitted (log ${join(runDir, "jobs")})`);
  // Ctrl+C or a kill of demo-studio cancels its job; so does a wait that fails (review M7).
  const cancel = () => run("scancel", [id]).catch(() => {});
  const onSignal = async () => { await cancel(); process.exit(130); };
  process.once("SIGINT", onSignal); process.once("SIGTERM", onSignal);
  try {
    await run("bash", ["-lc", `module load slurm-eda >/dev/null 2>&1; slurm-wait-job ${id}`]).catch(async () => {
      await cancel();
      const logFile = join(runDir, "jobs", `${label.split("-")[0]}_${id}.log`);
      const tail = existsSync(logFile) ? readFileSync(logFile, "utf8").slice(-800) : "(no log)";
      throw new CliError(`Slurm job ${id} (${label}) did not complete (cancelled if still queued or running):\n${tail}`);
    });
  } finally { process.removeListener("SIGINT", onSignal); process.removeListener("SIGTERM", onSignal); }
  log(`${label}: job ${id} completed`);
  return id;
}
