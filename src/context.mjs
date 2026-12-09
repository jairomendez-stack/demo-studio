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
 * The context every stage receives: the project config, the resolved directories, and the environment for
 * child processes (design §3). Built once per command.
 */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { loadConfig, DEFAULTS, merge } from "./config.mjs";
import { resolveDirs, childEnv } from "./sys.mjs";

/** @returns {{config: object, dirs: object, env: object, projectDir: string}} projectDir resolves `upload` paths. */
export function makeContext(projectDir) {
  const config = loadConfig(projectDir);
  const dirs = resolveDirs(config);
  for (const d of [dirs.workDir, dirs.tmpDir]) mkdirSync(d, { recursive: true });
  return { config, dirs, env: childEnv(dirs), projectDir: resolve(projectDir) };
}

/** What a Slurm job needs to rebuild its context: shared dirs and the config parts stages read. */
export function writeJobContext(ctx, runDir) {
  const { cpu, narration, brand, web } = ctx.config;
  writeFileSync(join(runDir, "job-context.json"), JSON.stringify({ dirs: { installDir: ctx.dirs.installDir, runsDir: ctx.dirs.runsDir, cluster: ctx.dirs.cluster }, config: { cpu, narration, brand, web } }, null, 2) + "\n");
}

/** A job's context, from `<runDir>/job-context.json` only (the project may not be visible on the node). */
export function contextFromRun(runDir, env = process.env) {
  const job = JSON.parse(readFileSync(join(runDir, "job-context.json"), "utf8"));
  const config = merge(DEFAULTS, job.config);
  const dirs = resolveDirs({ install_dir: job.dirs.installDir, runs_dir: job.dirs.runsDir }, { env });
  for (const d of [dirs.workDir, dirs.tmpDir]) mkdirSync(d, { recursive: true });
  return { config, dirs: { ...dirs, cluster: job.dirs.cluster }, env: childEnv(dirs, env) };
}
