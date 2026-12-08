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

/** `demo-studio clean <spec> [--all]`: remove a spec's run dir; `--all` also the work-dir caches (design §5.2). */
import { rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { makeContext } from "./context.mjs";
import { loadSpec, findProject } from "./spec/load.mjs";
import { runDirFor } from "./run.mjs";

/** Remove the run dir of `spec` and, with `all`, the caches in the work dir (never the install dir). */
export function clean(spec, ctx, { all = false, project = "." } = {}) {
  const removed = [runDirFor(ctx, spec, project)];
  if (all) removed.push(...["cache", "tmp", "home", "hyperframes-config", "hyperframes"].map((d) => join(ctx.dirs.workDir, d)));
  for (const d of removed) rmSync(d, { recursive: true, force: true });
  return removed;
}

export function register(program) {
  program.command("clean").argument("<spec>").option("--all", "also remove caches in the work dir").option("--project <dir>")
    .description("remove a spec's intermediate files").action((p, o) => {
      const project = resolve(o.project ?? findProject(p));
      const ctx = makeContext(project);
      for (const d of clean(loadSpec(p, ctx.config), ctx, { all: o.all, project })) console.log(`removed ${d}`);
    });
}
